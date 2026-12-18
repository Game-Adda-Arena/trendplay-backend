import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { requireUser } from '@/lib/auth';
import { roomCodeSchema } from '@/lib/validation';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function POST(request, { params }) {
  const rl = checkRateLimit(`room-join:${getClientIp(request)}`, { limit: 20, windowMs: 60000 });
  if (!rl.allowed) return errorResponse(request, 'Rate limit exceeded', 429, 'RATE_LIMITED');

  const { code } = await params;
  const parsedCode = roomCodeSchema.safeParse(code);
  if (!parsedCode.success) return errorResponse(request, 'Invalid room code', 400);

  const auth = await requireUser(request);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'UNAUTHORIZED');
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  const service = getServiceClient();
  const { data: room } = await service
    .from('multiplayer_rooms')
    .select('id, room_code, game_id, status, max_players, expires_at')
    .eq('room_code', parsedCode.data)
    .maybeSingle();

  if (!room) return errorResponse(request, 'Room not found', 404, 'ROOM_NOT_FOUND');
  if (new Date(room.expires_at).getTime() < Date.now()) {
    return errorResponse(request, 'Room expired', 410, 'ROOM_EXPIRED');
  }
  if (room.status !== 'waiting' && room.status !== 'active') {
    return errorResponse(request, 'Room is no longer joinable', 409, 'ROOM_CLOSED');
  }

  const { data: players } = await service
    .from('room_players')
    .select('user_id')
    .eq('room_id', room.id);

  const alreadyMember = (players || []).some((p) => p.user_id === auth.user.id);
  if (!alreadyMember && (players || []).length >= room.max_players) {
    return errorResponse(request, 'Room is full', 409, 'ROOM_FULL');
  }

  const { data: profile } = await service
    .from('profiles')
    .select('display_name')
    .eq('id', auth.user.id)
    .maybeSingle();

  await service.from('room_players').upsert(
    {
      room_id: room.id,
      user_id: auth.user.id,
      display_name: profile?.display_name || 'Player',
      last_seen_at: new Date().toISOString()
    },
    { onConflict: 'room_id,user_id' }
  );

  return jsonResponse(request, { room, joined: true });
}
