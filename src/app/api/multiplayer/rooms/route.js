import { randomBytes } from 'crypto';
import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { requireUser } from '@/lib/auth';
import { createRoomSchema } from '@/lib/validation';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode() {
  const bytes = randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i++) code += ALPHABET[bytes[i] % ALPHABET.length];
  return code;
}

export async function OPTIONS(request) {
  return optionsResponse(request);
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

  const roomCode = generateRoomCode();
  const { data: room, error } = await service
    .from('multiplayer_rooms')
    .insert({
      room_code: roomCode,
      game_id: game.id,
      host_user_id: auth.user.id,
      max_players: parsed.data.maxPlayers,
      total_rounds: parsed.data.totalRounds,
      status: 'waiting'
    })
    .select('id, room_code, status, max_players, total_rounds, created_at')
    .single();

  if (error) return errorResponse(request, 'Failed to create room', 500, 'DB_ERROR');

  await service.from('room_players').insert({
    room_id: room.id,
    user_id: auth.user.id,
    display_name: profile?.display_name || 'Host',
    is_host: true,
    is_ready: true
  });

  return jsonResponse(request, { room, game }, { status: 201 });
}
