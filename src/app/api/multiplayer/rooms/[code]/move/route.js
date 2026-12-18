import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { requireUser } from '@/lib/auth';
import { roomCodeSchema, moveSchema } from '@/lib/validation';
import { evaluateMultiplayerMove } from '@/lib/game-validators';
import { buildRoundChallenge, finalizeRoomMatch } from '@/lib/multiplayer';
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
    .select('id, game_id, room_code, status, current_round, total_rounds, games(slug)')
    .eq('room_code', parsedCode.data)
    .maybeSingle();

  if (!room || room.status !== 'active') {
    return errorResponse(request, 'Room is not active', 409, 'ROOM_INACTIVE');
  }

  const { data: membership } = await service
    .from('room_players')
    .select('user_id, score')
    .eq('room_id', room.id)
    .eq('user_id', auth.user.id)
    .maybeSingle();

  if (!membership) {
    return errorResponse(request, 'You are not a member of this room', 403, 'NOT_ROOM_MEMBER');
  }

  if (parsedMove.data.roundNumber !== room.current_round) {
    return errorResponse(request, 'Round has already moved on', 409, 'STALE_ROUND');
  }

  const { data: round } = await service
    .from('game_rounds')
    .select('id, active_turn_user_id, solution_payload, ended_at')
    .eq('room_id', room.id)
    .eq('round_number', parsedMove.data.roundNumber)
    .maybeSingle();

  if (!round || round.ended_at) return errorResponse(request, 'Round is closed', 409, 'ROUND_CLOSED');
  if (round.active_turn_user_id && round.active_turn_user_id !== auth.user.id) {
    return errorResponse(request, 'Not your turn', 403, 'OUT_OF_TURN');
  }

  let outcome;
  try {
    outcome = evaluateMultiplayerMove(room.games.slug, parsedMove.data.move, round.solution_payload, {
      serverNowMs: Date.now(),
      flashAtMs: round.solution_payload?.flashAtMs ?? null
    });
  } catch (err) {
    return errorResponse(request, err.message, 400, 'INVALID_MOVE');
  }

  const { data: inserted, error } = await service
    .from('game_moves')
    .insert({
      room_id: room.id,
      round_id: round.id,
      user_id: auth.user.id,
      seq_number: parsedMove.data.seqNumber,
      move_payload: parsedMove.data.move,
      is_valid: outcome.isValid,
      score_delta: outcome.scoreDelta
    })
    .select('id, seq_number, score_delta, created_at')
    .single();

  if (error) {
    if (error.code === '23505') return errorResponse(request, 'Duplicate or replayed move sequence', 409, 'REPLAY_DETECTED');
    return errorResponse(request, 'Could not record move', 500, 'DB_ERROR');
  }

  // Update player's authoritative score on server
  await service
    .from('room_players')
    .update({
      score: membership.score + outcome.scoreDelta,
      last_seen_at: new Date().toISOString()
    })
    .eq('room_id', room.id)
    .eq('user_id', auth.user.id);

  await service.from('multiplayer_rooms').update({ last_activity_at: new Date().toISOString() }).eq('id', room.id);

  let nextRound = null;
  let matchResult = null;
  let advance = outcome.roundWon;

  // For reaction-speed rounds, advance once every player in the room has submitted a valid tap
  if (!advance && room.games.slug === 'reaction-speed') {
    const [{ count: totalPlayers }, { data: roundMoves }] = await Promise.all([
      service.from('room_players').select('user_id', { count: 'exact', head: true }).eq('room_id', room.id),
      service.from('game_moves').select('user_id').eq('round_id', round.id)
    ]);
    const uniqueSubmitters = new Set((roundMoves || []).map((m) => m.user_id)).size;
    if (uniqueSubmitters >= (totalPlayers || 2)) advance = true;
  }

  if (advance) {
    await service.from('game_rounds').update({ ended_at: new Date().toISOString() }).eq('id', round.id);

    if (room.current_round >= room.total_rounds) {
      matchResult = await finalizeRoomMatch(service, room);
    } else {
      const nextNum = room.current_round + 1;
      const challenge = buildRoundChallenge(room.games.slug, nextNum);
      await service.from('multiplayer_rooms').update({ current_round: nextNum }).eq('id', room.id);
      const { data: nr } = await service
        .from('game_rounds')
        .upsert(
          {
            room_id: room.id,
            round_number: nextNum,
            prompt_payload: challenge.prompt,
            solution_payload: challenge.solution
          },
          { onConflict: 'room_id,round_number' }
        )
        .select('id, round_number, prompt_payload, started_at')
        .single();
      nextRound = nr;
    }
  }

  return jsonResponse(
    request,
    {
      move: inserted,
      evaluation: outcome.evaluation,
      scoreDelta: outcome.scoreDelta,
      roundWon: outcome.roundWon,
      roundAdvanced: advance,
      nextRound,
      matchFinished: Boolean(matchResult),
      matchResult
    },
    { status: 201 }
  );
}
