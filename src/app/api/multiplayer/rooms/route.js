import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { requireUser } from '@/lib/auth';
import { createRoomSchema } from '@/lib/validation';
import { createRoomWithRetry } from '@/lib/multiplayer';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';
import { assertGameLive } from '@/lib/game-status';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request) {
  const rl = checkRateLimit(`rooms-list:${getClientIp(request)}`, { limit: 60, windowMs: 60000 });
  if (!rl.allowed) return errorResponse(request, 'Rate limit exceeded', 429, 'RATE_LIMITED');
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  const service = getServiceClient();
  const nowIso = new Date().toISOString();
  const { data: rooms, error } = await service
    .from('multiplayer_rooms')
    .select('id, room_code, status, max_players, current_round, total_rounds, expires_at, games(slug, title, accent_color), room_players(count)')
    .eq('is_private', false)
    .in('status', ['waiting', 'active'])
    .gt('expires_at', nowIso)
    .order('last_activity_at', { ascending: false })
    .limit(12);

  if (error) return errorResponse(request, 'Could not list rooms', 500, 'DB_ERROR');
  return jsonResponse(request, { rooms: rooms || [] });
}

export async function POST(request) {
  const rl = checkRateLimit(`room-create:${getClientIp(request)}`, { limit: 10, windowMs: 60000 });
  if (!rl.allowed) return errorResponse(request, 'Too many rooms created. Try again shortly.', 429, 'RATE_LIMITED');

  const auth = await requireUser(request);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'UNAUTHORIZED');
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(request, 'Invalid JSON body', 400);
  }

  const parsed = createRoomSchema.safeParse(body);
  if (!parsed.success) return errorResponse(request, parsed.error.issues[0]?.message || 'Invalid room options', 400);

  const blocked = await assertGameLive(request, parsed.data.gameSlug);
  if (blocked) return blocked;

  const service = getServiceClient();
  const { data: game } = await service
    .from('games')
    .select('id, slug, title, supports_multiplayer')
    .eq('slug', parsed.data.gameSlug)
    .eq('is_active', true)
    .maybeSingle();

  if (!game || !game.supports_multiplayer) {
    return errorResponse(request, 'This game does not support multiplayer rooms', 400, 'MULTIPLAYER_UNSUPPORTED');
  }

  const { data: profile } = await service
    .from('profiles')
    .select('display_name')
    .eq('id', auth.user.id)
    .maybeSingle();

  const { room, error } = await createRoomWithRetry(service, {
    game_id: game.id,
    host_user_id: auth.user.id,
    max_players: parsed.data.maxPlayers,
    total_rounds: parsed.data.totalRounds,
    is_private: parsed.data.isPrivate,
    status: 'waiting'
  });

  if (error || !room) return errorResponse(request, 'Failed to allocate unique room', 500, 'DB_ERROR');

  await service.from('room_players').insert({
    room_id: room.id,
    user_id: auth.user.id,
    display_name: profile?.display_name || 'Host',
    is_host: true,
    is_ready: true
  });

  return jsonResponse(
    request,
    {
      room,
      game,
      invitePath: `/multiplayer?code=${room.room_code}`
    },
    { status: 201 }
  );
}
