import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { requireUser } from '@/lib/auth';
import { matchmakingEnterSchema } from '@/lib/validation';
import { createRoomWithRetry, buildRoundChallenge } from '@/lib/multiplayer';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';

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

  const service = getServiceClient();

  // Clear expired queue entries best-effort
  await service
    .from('matchmaking_queue')
    .update({ status: 'expired' })
    .eq('status', 'queued')
    .lt('expires_at', new Date().toISOString());

  const { data: game } = await service
    .from('games')
    .select('id, slug, title, supports_multiplayer')
    .eq('slug', parsed.data.gameSlug)
    .eq('is_active', true)
    .maybeSingle();

  if (!game?.supports_multiplayer) {
    return errorResponse(request, 'Game does not support Live Players matchmaking', 400, 'MULTIPLAYER_UNSUPPORTED');
  }

  // Cancel any prior active queue entry for this user before re-queuing
  await service
    .from('matchmaking_queue')
    .update({ status: 'cancelled' })
    .eq('user_id', auth.user.id)
    .eq('status', 'queued');

  // Atomically claim compatible waiting opponents via FOR UPDATE SKIP LOCKED RPC (migration 006)
  const needed = parsed.data.maxPlayers - 1;
  const { data: claimed, error: claimErr } = await service.rpc('claim_matchmaking_opponents', {
    p_user_id: auth.user.id,
    p_game_id: game.id,
    p_max_players: parsed.data.maxPlayers,
    p_total_rounds: parsed.data.totalRounds
  });

  if (claimErr) {
    return errorResponse(request, 'Matchmaking lock RPC unavailable (apply migration 006)', 503, 'DB_ERROR');
  }

  const waiting = (claimed || []).map((row) => ({ id: row.queue_id, user_id: row.opponent_user_id }));

  if (waiting.length >= needed) {
    const matchedIds = waiting.map((w) => w.user_id);
    const allUserIds = [auth.user.id, ...matchedIds];

    const { data: profiles } = await service
      .from('profiles')
      .select('id, display_name')
      .in('id', allUserIds);
    const nameMap = Object.fromEntries((profiles || []).map((p) => [p.id, p.display_name]));

    const { room, error: roomErr } = await createRoomWithRetry(service, {
      game_id: game.id,
      host_user_id: auth.user.id,
      max_players: parsed.data.maxPlayers,
      total_rounds: parsed.data.totalRounds,
      is_private: false,
      status: 'active',
      current_round: 1,
      started_at: new Date().toISOString()
    });

    if (roomErr || !room) {
      // Roll back claimed rows so opponents return to the queue safely
      await service
        .from('matchmaking_queue')
        .update({ status: 'queued', matched_room_id: null })
        .in('id', waiting.map((w) => w.id));
      return errorResponse(request, 'Failed to initialize matched room', 500, 'DB_ERROR');
    }

    await service.from('room_players').insert(
      allUserIds.map((uid, idx) => ({
        room_id: room.id,
        user_id: uid,
        display_name: nameMap[uid] || 'Player',
        is_host: idx === 0,
        is_ready: true
      }))
    );

    const challenge = buildRoundChallenge(game.slug, 1);
    await service.from('game_rounds').insert({
      room_id: room.id,
      round_number: 1,
      prompt_payload: challenge.prompt,
      solution_payload: challenge.solution
    });

    // Attach matched_room_id onto the already-claimed rows
    await service
      .from('matchmaking_queue')
      .update({ matched_room_id: room.id })
      .in('id', waiting.map((w) => w.id));

    await service.from('matchmaking_queue').insert({
      user_id: auth.user.id,
      game_id: game.id,
      max_players: parsed.data.maxPlayers,
      total_rounds: parsed.data.totalRounds,
      status: 'matched',
      matched_room_id: room.id
    });

    return jsonResponse(request, { matched: true, status: 'matched', roomCode: room.room_code, room }, { status: 201 });
  }

  // No compatible opponent yet — place user into queue
  const { data: queued, error: qErr } = await service
    .from('matchmaking_queue')
    .insert({
      user_id: auth.user.id,
      game_id: game.id,
      max_players: parsed.data.maxPlayers,
      total_rounds: parsed.data.totalRounds,
      status: 'queued'
    })
    .select('id, status, expires_at')
    .single();

  if (qErr) return errorResponse(request, 'Could not enter matchmaking queue', 500, 'DB_ERROR');
  return jsonResponse(request, { matched: false, status: 'queued', entry: queued }, { status: 201 });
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
