import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { requireUser } from '@/lib/auth';
import { matchmakingEnterSchema } from '@/lib/validation';
import { buildRoundChallenge } from '@/lib/multiplayer';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';
import { assertGameLive } from '@/lib/game-status';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

/**
 * Check current player's matchmaking status (and matched room code once paired).
 */
export async function GET(request) {
  const auth = await requireUser(request);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'UNAUTHORIZED');
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  const service = getServiceClient();
  const { data: entry } = await service
    .from('matchmaking_queue')
    .select('id, status, game_id, max_players, total_rounds, matched_room_id, expires_at, multiplayer_rooms(room_code, status)')
    .eq('user_id', auth.user.id)
    .in('status', ['queued', 'matched'])
    .order('joined_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!entry) return jsonResponse(request, { status: 'idle', entry: null });
  return jsonResponse(request, {
    status: entry.status,
    entry,
    roomCode: entry.multiplayer_rooms?.room_code || null
  });
}

/**
 * Enter the Live Players matchmaking queue. Automatically pairs with compatible
 * waiting player(s) and initializes an active room + Round 1.
 */
export async function POST(request) {
  const rl = checkRateLimit(`mm-enter:${getClientIp(request)}`, { limit: 15, windowMs: 60000 });
  if (!rl.allowed) return errorResponse(request, 'Rate limit exceeded', 429, 'RATE_LIMITED');

  const auth = await requireUser(request);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'UNAUTHORIZED');
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(request, 'Invalid JSON body', 400);
  }
  const parsed = matchmakingEnterSchema.safeParse(body);
  if (!parsed.success) return errorResponse(request, 'Invalid matchmaking options', 400);

  const blocked = await assertGameLive(request, parsed.data.gameSlug);
  if (blocked) return blocked;

  const service = getServiceClient();

  const { data: game } = await service
    .from('games')
    .select('id, slug, title, supports_multiplayer')
    .eq('slug', parsed.data.gameSlug)
    .eq('is_active', true)
    .maybeSingle();

  if (!game?.supports_multiplayer) {
    return errorResponse(request, 'Game does not support Live Players matchmaking', 400, 'MULTIPLAYER_UNSUPPORTED');
  }

  // Generate Round 1 challenge server-side; enter_matchmaking_atomic creates the room,
  // inserts players, creates Round 1, and updates matched_room_id in one ACID transaction.
  const challenge = buildRoundChallenge(game.slug, 1);

  const { data: rpcRows, error: mmErr } = await service.rpc('enter_matchmaking_atomic', {
    p_user_id: auth.user.id,
    p_game_id: game.id,
    p_max_players: parsed.data.maxPlayers,
    p_total_rounds: parsed.data.totalRounds,
    p_prompt_payload: challenge.prompt,
    p_solution_payload: challenge.solution
  });

  if (mmErr) {
    return errorResponse(request, 'Atomic matchmaking unavailable (apply migration 007)', 503, 'DB_ERROR');
  }

  const mmResult = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;
  if (!mmResult) {
    return errorResponse(request, 'Could not enter matchmaking queue', 500, 'DB_ERROR');
  }

  if (mmResult.matched) {
    const { data: room } = await service
      .from('multiplayer_rooms')
      .select('id, room_code, game_id, host_user_id, status, max_players, current_round, total_rounds, is_private, started_at')
      .eq('id', mmResult.room_id)
      .maybeSingle();

    return jsonResponse(
      request,
      {
        matched: true,
        status: 'matched',
        roomCode: mmResult.room_code,
        room: room || { id: mmResult.room_id, room_code: mmResult.room_code, status: 'active' }
      },
      { status: 201 }
    );
  }

  return jsonResponse(
    request,
    {
      matched: false,
      status: 'queued',
      entry: {
        id: mmResult.queue_id,
        status: mmResult.queue_status || 'queued',
        expires_at: mmResult.expires_at
      }
    },
    { status: 201 }
  );
}

export async function DELETE(request) {
  const auth = await requireUser(request);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'UNAUTHORIZED');
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  const service = getServiceClient();
  await service
    .from('matchmaking_queue')
    .update({ status: 'cancelled' })
    .eq('user_id', auth.user.id)
    .eq('status', 'queued');

  return jsonResponse(request, { cancelled: true, status: 'idle' });
}
