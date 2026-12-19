import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { requireUser } from '@/lib/auth';
import { roomCodeSchema } from '@/lib/validation';
import { buildRoundChallenge } from '@/lib/multiplayer';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

/**
 * Transitions a multiplayer room from 'waiting' -> 'active' and initializes Round 1
 * with a server-authoritative prompt & hidden solution.
 */
export async function POST(request, { params }) {
  const rl = checkRateLimit(`room-start:${getClientIp(request)}`, { limit: 20, windowMs: 60000 });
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
    .select('id, room_code, host_user_id, status, total_rounds, games(slug)')
    .eq('room_code', parsedCode.data)
    .maybeSingle();

  if (!room) return errorResponse(request, 'Room not found', 404, 'ROOM_NOT_FOUND');
  if (room.host_user_id !== auth.user.id) {
    return errorResponse(request, 'Only the room host can start the match', 403, 'HOST_ONLY');
  }
  if (room.status !== 'waiting') {
    return errorResponse(request, `Room is already ${room.status}`, 409, 'INVALID_TRANSITION');
  }

  const { data: players } = await service
    .from('room_players')
    .select('user_id, is_ready, is_host, joined_at')
    .eq('room_id', room.id)
    .order('joined_at', { ascending: true });

  if ((players || []).length < 2) {
    return errorResponse(request, 'Need at least 2 players to start the match', 409, 'NOT_ENOUGH_PLAYERS');
  }

  const unready = (players || []).filter((p) => !p.is_host && !p.is_ready);
  if (unready.length > 0) {
    return errorResponse(request, 'All players must mark Ready before starting', 409, 'PLAYERS_NOT_READY');
  }

  const orderedIds = (players || []).map((p) => p.user_id);
  const challenge = buildRoundChallenge(room.games.slug, 1, orderedIds);

  const { data: updatedRoom, error: updateErr } = await service
    .from('multiplayer_rooms')
    .update({
      status: 'active',
      current_round: 1,
      started_at: new Date().toISOString(),
      last_activity_at: new Date().toISOString()
    })
    .eq('id', room.id)
    .eq('status', 'waiting')
    .select('id, room_code, status, current_round, total_rounds, started_at')
    .single();

  if (updateErr) return errorResponse(request, 'Failed to start room', 500, 'DB_ERROR');

  const { data: round, error: roundErr } = await service
    .from('game_rounds')
    .upsert(
      {
        room_id: room.id,
        round_number: 1,
        active_turn_user_id: null, // simultaneous race / buzzer round
        prompt_payload: challenge.prompt,
        solution_payload: challenge.solution
      },
      { onConflict: 'room_id,round_number' }
    )
    .select('id, round_number, prompt_payload, started_at')
    .single();

  if (roundErr) return errorResponse(request, 'Failed to initialize round 1', 500, 'DB_ERROR');

  return jsonResponse(request, { room: updatedRoom, round });
}
