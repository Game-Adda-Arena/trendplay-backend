import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { requireUser } from '@/lib/auth';
import { roomCodeSchema, moveSchema } from '@/lib/validation';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function POST(request, { params }) {
  const rl = checkRateLimit(`room-move:${getClientIp(request)}`, { limit: 60, windowMs: 60000 });
  if (!rl.allowed) return errorResponse(request, 'Rate limit exceeded', 429, 'RATE_LIMITED');

  const { code } = await params;
  const parsedCode = roomCodeSchema.safeParse(code);
  if (!parsedCode.success) return errorResponse(request, 'Invalid room code', 400);

  const auth = await requireUser(request);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'UNAUTHORIZED');
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(request, 'Invalid JSON body', 400);
  }

  const parsedMove = moveSchema.safeParse(body);
  if (!parsedMove.success) return errorResponse(request, 'Invalid move payload', 400);

  const service = getServiceClient();
  const { data: room } = await service
    .from('multiplayer_rooms')
    .select('id, status')
    .eq('room_code', parsedCode.data)
    .maybeSingle();

  if (!room || room.status !== 'active') {
    return errorResponse(request, 'Room is not active', 409, 'ROOM_INACTIVE');
  }

  const { data: membership } = await service
    .from('room_players')
    .select('user_id')
    .eq('room_id', room.id)
    .eq('user_id', auth.user.id)
    .maybeSingle();

  if (!membership) {
    return errorResponse(request, 'You are not a member of this room', 403, 'NOT_ROOM_MEMBER');
  }

  const { data: round } = await service
    .from('game_rounds')
    .select('id, active_turn_user_id')
    .eq('room_id', room.id)
    .eq('round_number', parsedMove.data.roundNumber)
    .maybeSingle();

  if (!round) return errorResponse(request, 'Round not found', 404, 'ROUND_NOT_FOUND');
  if (round.active_turn_user_id && round.active_turn_user_id !== auth.user.id) {
    return errorResponse(request, 'Not your turn', 403, 'OUT_OF_TURN');
  }

  const { data: inserted, error } = await service
    .from('game_moves')
    .insert({
      room_id: room.id,
      round_id: round.id,
      user_id: auth.user.id,
      seq_number: parsedMove.data.seqNumber,
      move_payload: parsedMove.data.move,
      is_valid: true,
      score_delta: 0
    })
    .select('id, seq_number, created_at')
    .single();

  if (error) {
    if (error.code === '23505') return errorResponse(request, 'Duplicate or replayed move sequence', 409, 'REPLAY_DETECTED');
    return errorResponse(request, 'Could not record move', 500, 'DB_ERROR');
  }

  return jsonResponse(request, { move: inserted }, { status: 201 });
}
