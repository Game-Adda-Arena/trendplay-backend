import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { requireUser } from '@/lib/auth';
import { roomCodeSchema, moveSchema } from '@/lib/validation';
import { evaluateMultiplayerMove } from '@/lib/game-validators';
import { validateWordWithFallback } from '@/lib/word-fallback';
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
    .select('id, active_turn_user_id, prompt_payload, solution_payload, ended_at')
    .eq('room_id', room.id)
    .eq('round_number', parsedMove.data.roundNumber)
    .maybeSingle();

  if (!round || round.ended_at) return errorResponse(request, 'Round is closed', 409, 'ROUND_CLOSED');
  if (round.active_turn_user_id && round.active_turn_user_id !== auth.user.id) {
    return errorResponse(request, 'Not your turn', 403, 'OUT_OF_TURN');
  }

  const prompt = round.prompt_payload || {};
  if (parsedMove.data.move?.action === 'set_secret') {
    if (!prompt.setterId || prompt.setterId !== auth.user.id) {
      return errorResponse(request, 'Only the round setter can set the secret', 403, 'SETTER_ONLY');
    }
    if (prompt.secretReady) {
      return errorResponse(request, 'Secret is already locked for this round', 409, 'SECRET_ALREADY_SET');
    }
    const rawSecret = String(parsedMove.data.move.secret || '').trim().toUpperCase();
    if (room.games.slug === 'shabd-guess') {
      const check = await validateWordWithFallback(rawSecret);
      if (!/^[A-Z]{5}$/.test(rawSecret) || !check.valid) {
        return errorResponse(request, 'Choose a valid 5-letter word from the dictionary', 400, 'INVALID_SECRET');
      }
    } else if (room.games.slug === 'lock-code') {
      if (!/^\d{4}$/.test(rawSecret)) {
        return errorResponse(request, 'Choose a 4-digit PIN (0-9)', 400, 'INVALID_SECRET');
      }
    }
    const expiresAt = new Date(Date.now() + 180000).toISOString();
    const updatedPrompt = { ...prompt, secretReady: true, expiresAt, hint: 'Secret locked! Guesser, make your move (3:00 limit).' };
    await service
      .from('game_rounds')
      .update({ prompt_payload: updatedPrompt, solution_payload: { answer: rawSecret } })
      .eq('id', round.id);
    await service.from('multiplayer_rooms').update({ last_activity_at: new Date().toISOString() }).eq('id', room.id);
    return jsonResponse(request, { secretSet: true, roundPrompt: updatedPrompt }, { status: 200 });
  }

  if (prompt.type === 'board') {
    const turnOrder = Array.isArray(prompt.turnOrder) ? prompt.turnOrder : [];
    const currentTurnIdx = Number(prompt.turnIdx || 0);
    const expectedUid = turnOrder[currentTurnIdx];
    if (expectedUid && expectedUid !== auth.user.id) {
      return errorResponse(request, 'Not your turn', 403, 'OUT_OF_TURN');
    }

    const mv = parsedMove.data.move || {};
    const nextBoardState = { ...(prompt.boardState || {}) };
    let nextSolution = { ...(round.solution_payload || {}) };
    let advanceTurn = true;
    let winnerUid = null;

    if (room.games.slug === 'tic-tac-toe') {
      const board = Array.isArray(nextBoardState.board) ? [...nextBoardState.board] : Array(9).fill(null);
      const cell = Number(mv.cell);
      if (!Number.isInteger(cell) || cell < 0 || cell >= 9 || board[cell]) {
        return errorResponse(request, 'Invalid cell', 400, 'INVALID_MOVE');
      }
      const mark = currentTurnIdx === 0 ? 'X' : 'O';
      board[cell] = mark;
      nextBoardState.board = board;
      const lines = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
      if (lines.some(([a,b,c]) => board[a] && board[a] === board[b] && board[a] === board[c])) {
        winnerUid = auth.user.id;
      } else if (board.every(Boolean)) {
        winnerUid = 'DRAW';
      }
    } else if (room.games.slug === 'dots-and-boxes') {
      const N = 4;
      const hLines = [...(nextBoardState.hLines || Array(12).fill(0))];
      const vLines = [...(nextBoardState.vLines || Array(12).fill(0))];
      const boxes = [...(nextBoardState.boxes || Array(9).fill(0))];
      const actor = currentTurnIdx + 1;
      if (mv.lineType === 'h') {
        if (hLines[mv.idx]) return errorResponse(request, 'Line already drawn', 400, 'INVALID_MOVE');
        hLines[mv.idx] = actor;
      } else if (mv.lineType === 'v') {
        if (vLines[mv.idx]) return errorResponse(request, 'Line already drawn', 400, 'INVALID_MOVE');
        vLines[mv.idx] = actor;
      } else {
        return errorResponse(request, 'Invalid line', 400, 'INVALID_MOVE');
      }
      let captured = 0;
      for (let r = 0; r < N - 1; r++) {
        for (let c = 0; c < N - 1; c++) {
          const bi = r * (N - 1) + c;
          if (!boxes[bi] && hLines[r * (N - 1) + c] && hLines[(r + 1) * (N - 1) + c] && vLines[r * N + c] && vLines[r * N + c + 1]) {
            boxes[bi] = actor;
            captured++;
          }
        }
      }
      nextBoardState.hLines = hLines;
      nextBoardState.vLines = vLines;
      nextBoardState.boxes = boxes;
      if (captured > 0) advanceTurn = false;
      if (boxes.every(Boolean)) {
        const s1 = boxes.filter((b) => b === 1).length;
        const s2 = boxes.filter((b) => b === 2).length;
        winnerUid = s1 === s2 ? 'DRAW' : s1 > s2 ? turnOrder[0] : turnOrder[1];
      }
    } else if (room.games.slug === 'jackaroo') {
      const hands = { ...(nextSolution.hands || {}) };
      const myHand = [...(hands[auth.user.id] || [])];
      const playedIdx = myHand.findIndex((c) => c.id === mv.cardId);
      if (playedIdx === -1) return errorResponse(request, 'Card not in your hand', 400, 'INVALID_MOVE');
      const [playedCard] = myHand.splice(playedIdx, 1);
      hands[auth.user.id] = myHand;
      nextSolution.hands = hands;

      const handCounts = { ...(nextBoardState.handCounts || {}) };
      handCounts[auth.user.id] = myHand.length;
      const discardPile = [...(nextBoardState.discardPile || []), playedCard];
      nextBoardState.handCounts = handCounts;
      nextBoardState.discardPile = discardPile.slice(-6);
      nextBoardState.lastAction = mv.action || `${playedCard.id} played`;
      if (mv.marbles) nextBoardState.marbles = mv.marbles;
    } else {
      nextBoardState.moves = [...(nextBoardState.moves || []), { userId: auth.user.id, move: mv }].slice(-40);
      if (mv.winnerUid) winnerUid = mv.winnerUid;
    }

    const nextTurnIdx = advanceTurn && turnOrder.length ? (currentTurnIdx + 1) % turnOrder.length : currentTurnIdx;
    const updatedPrompt = { ...prompt, turnIdx: nextTurnIdx, boardState: nextBoardState };
    const nextTurnUid = turnOrder[nextTurnIdx] || null;

    await service
      .from('game_rounds')
      .update({
        prompt_payload: updatedPrompt,
        solution_payload: nextSolution,
        active_turn_user_id: nextTurnUid,
        ...(winnerUid ? { ended_at: new Date().toISOString() } : {})
      })
      .eq('id', round.id);

    if (winnerUid) {
      if (winnerUid !== 'DRAW') {
        const { data: wMem } = await service.from('room_players').select('score').eq('room_id', room.id).eq('user_id', winnerUid).maybeSingle();
        await service.from('room_players').update({ score: (wMem?.score || 0) + 500 }).eq('room_id', room.id).eq('user_id', winnerUid);
      }
      await finalizeRoomMatch(service, room.id);
    }

    await service.from('multiplayer_rooms').update({ last_activity_at: new Date().toISOString() }).eq('id', room.id);
    return jsonResponse(request, { ok: true, roundPrompt: updatedPrompt, finished: Boolean(winnerUid) }, { status: 200 });
  }

  if (prompt.setterId) {
    if (!prompt.secretReady) {
      return errorResponse(request, 'Waiting for setter to choose the secret first', 409, 'WAITING_FOR_SECRET');
    }
    if (prompt.setterId === auth.user.id) {
      return errorResponse(request, 'You set the secret this round — opponent is guessing', 403, 'SETTER_CANNOT_GUESS');
    }
  }

  if (room.games.slug === 'shabd-guess' && typeof parsedMove.data.move?.guess === 'string') {
    await validateWordWithFallback(parsedMove.data.move.guess);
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

  const normalizedMarks =
    room.games.slug === 'lock-code' && Array.isArray(outcome.evaluation?.marks)
      ? outcome.evaluation.marks.map((m) => (m === 'correct' ? 'correct' : 'absent'))
      : outcome.evaluation?.marks;

  const storedMovePayload = {
    ...parsedMove.data.move,
    ...(normalizedMarks ? { marks: normalizedMarks } : {}),
    ...(typeof outcome.evaluation?.exact === 'number' ? { exact: outcome.evaluation.exact } : {})
  };

  const { data: inserted, error } = await service
    .from('game_moves')
    .insert({
      room_id: room.id,
      round_id: round.id,
      user_id: auth.user.id,
      seq_number: parsedMove.data.seqNumber,
      move_payload: storedMovePayload,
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
      const { data: orderedPlayers } = await service
        .from('room_players')
        .select('user_id')
        .eq('room_id', room.id)
        .order('joined_at', { ascending: true });
      const challenge = buildRoundChallenge(room.games.slug, nextNum, (orderedPlayers || []).map((p) => p.user_id));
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
