import { randomBytes } from 'crypto';
import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { requireUser } from '@/lib/auth';
import { roomCodeSchema, moveSchema } from '@/lib/validation';
import { evaluateMultiplayerMove } from '@/lib/game-validators';
import { validateWordWithFallback } from '@/lib/word-fallback';
import { generateThreeDigitPuzzle } from '@/lib/lock-code-three-digit';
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
  const prompt = round.prompt_payload || {};
  const isTimeoutAction = parsedMove.data.move?.action === 'timeout';
  const isSimultaneous = isTimeoutAction || prompt.type === 'npat' || prompt.type === 'imposter' || prompt.type === 'word-blanks' || prompt.type === 'film-link';
  if (!isSimultaneous && round.active_turn_user_id && round.active_turn_user_id !== auth.user.id) {
    return errorResponse(request, 'Not your turn', 403, 'OUT_OF_TURN');
  }
  if (isTimeoutAction) {
    if (!prompt.expiresAt || Date.now() < new Date(prompt.expiresAt).getTime()) {
      return errorResponse(request, 'Round timer has not expired yet', 409, 'ROUND_NOT_EXPIRED');
    }
    if (prompt.setterId && prompt.secretReady) {
      const { data: sMem } = await service.from('room_players').select('score').eq('room_id', room.id).eq('user_id', prompt.setterId).maybeSingle();
      await service.from('room_players').update({ score: (sMem?.score || 0) + 200 }).eq('room_id', room.id).eq('user_id', prompt.setterId);
    }
    await service.from('game_rounds').update({ ended_at: new Date().toISOString() }).eq('id', round.id);
    await service.from('multiplayer_rooms').update({ last_activity_at: new Date().toISOString() }).eq('id', room.id);

    let nextRound = null;
    let matchResult = null;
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
    return jsonResponse(
      request,
      {
        ok: true,
        timedOut: true,
        roundAdvanced: true,
        roundSummary: {
          roundNumber: room.current_round,
          wonBy: prompt.setterId && prompt.secretReady ? prompt.setterId : null,
          secretAnswer: round.solution_payload?.answer || prompt.targetMovie?.title || null,
          pointsDelta: prompt.setterId && prompt.secretReady ? 200 : 0
        },
        nextRound,
        matchFinished: Boolean(matchResult),
        matchResult
      },
      { status: 200 }
    );
  }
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
      const isThree = parsedMove.data.move?.variant === '3digit';
      if (isThree) {
        if (!/^\d{3}$/.test(rawSecret)) {
          return errorResponse(request, 'Choose a 3-digit PIN (0-9)', 400, 'INVALID_SECRET');
        }
        const puzzle3 = generateThreeDigitPuzzle(rawSecret);
        const expiresAt = new Date(Date.now() + 60000).toISOString();
        const updatedPrompt = {
          ...prompt,
          secretReady: true,
          variant: '3digit',
          length: 3,
          clues: puzzle3.clues,
          expiresAt,
          hint: '3-Digit Reel locked! Crack it in 60s using the 5 clues.'
        };
        await service
          .from('game_rounds')
          .update({ prompt_payload: updatedPrompt, solution_payload: { answer: puzzle3.answer } })
          .eq('id', round.id);
        await service.from('multiplayer_rooms').update({ last_activity_at: new Date().toISOString() }).eq('id', room.id);
        return jsonResponse(request, { secretSet: true, roundPrompt: updatedPrompt }, { status: 200 });
      }
      if (!/^\d{4}$/.test(rawSecret)) {
        return errorResponse(request, 'Choose a 4-digit PIN (0-9)', 400, 'INVALID_SECRET');
      }
    } else if (room.games.slug === 'word-blanks') {
      if (!/^[A-Z]{3,10}$/.test(rawSecret)) {
        return errorResponse(request, 'Choose a 3 to 10 letter word (A-Z)', 400, 'INVALID_SECRET');
      }
    } else if (room.games.slug === 'film-link') {
      const startM = parsedMove.data.move?.startMovie;
      const targetM = parsedMove.data.move?.targetMovie;
      if (!startM?.id || !startM?.title || !targetM?.id || !targetM?.title || Number(startM.id) === Number(targetM.id)) {
        return errorResponse(request, 'Choose two different Start and Target movies', 400, 'INVALID_SECRET');
      }
      const expiresAt = new Date(Date.now() + 180000).toISOString();
      const updatedPrompt = {
        ...prompt,
        secretReady: true,
        expiresAt,
        industry: String(parsedMove.data.move?.industry || 'bollywood'),
        startMovie: { id: Number(startM.id), title: String(startM.title), year: String(startM.year || ''), posterUrl: startM.posterUrl || null },
        targetMovie: { id: Number(targetM.id), title: String(targetM.title), year: String(targetM.year || ''), posterUrl: targetM.posterUrl || null },
        path: [{ type: 'movie', id: Number(startM.id), title: String(startM.title) }],
        phase: 'pick_actor',
        hint: `Movies locked! Link "${startM.title}" to "${targetM.title}"!`
      };
      await service
        .from('game_rounds')
        .update({ prompt_payload: updatedPrompt, solution_payload: { type: 'film-link', targetMovieId: Number(targetM.id) } })
        .eq('id', round.id);
      await service.from('multiplayer_rooms').update({ last_activity_at: new Date().toISOString() }).eq('id', room.id);
      return jsonResponse(request, { secretSet: true, roundPrompt: updatedPrompt }, { status: 200 });
    }
    const expiresAt = new Date(Date.now() + 180000).toISOString();
    const updatedPrompt = {
      ...prompt,
      secretReady: true,
      expiresAt,
      ...(room.games.slug === 'word-blanks'
        ? {
            length: rawSecret.length,
            blanks: Array(rawSecret.length).fill(''),
            wordHint: String(parsedMove.data.move.hint || '').trim().slice(0, 60),
            hint: `Word locked (${rawSecret.length} letters)! Guesser, pick a letter.`
          }
        : { hint: 'Secret locked! Guesser, make your move (3:00 limit).' })
    };
    await service
      .from('game_rounds')
      .update({ prompt_payload: updatedPrompt, solution_payload: { answer: rawSecret } })
      .eq('id', round.id);
    await service.from('multiplayer_rooms').update({ last_activity_at: new Date().toISOString() }).eq('id', room.id);
    return jsonResponse(request, { secretSet: true, roundPrompt: updatedPrompt }, { status: 200 });
  }

  if (prompt.type === 'film-link') {
    if (!prompt.secretReady) {
      return errorResponse(request, 'Waiting for setter to choose the two movies first', 409, 'WAITING_FOR_SECRET');
    }
    if (prompt.setterId === auth.user.id) {
      return errorResponse(request, 'Setter watches live while opponent links the movies', 403, 'SETTER_CANNOT_GUESS');
    }
    const mv = parsedMove.data.move || {};
    let nextPath = Array.isArray(prompt.path) ? [...prompt.path] : [];
    let nextPhase = prompt.phase || 'pick_actor';
    let wonRound = false;

    if (mv.action === 'step_back') {
      if (nextPath.length > 1) {
        nextPath = nextPath.slice(0, -1);
        nextPhase = nextPath[nextPath.length - 1].type === 'movie' ? 'pick_actor' : 'pick_movie';
      }
    } else if (mv.action === 'hop' && mv.node?.id && mv.node?.title && (mv.node.type === 'person' || mv.node.type === 'movie')) {
      nextPath.push({ type: mv.node.type, id: Number(mv.node.id), title: String(mv.node.title).slice(0, 80) });
      nextPhase = mv.node.type === 'person' ? 'pick_movie' : 'pick_actor';
      const targetId = Number(round.solution_payload?.targetMovieId || prompt.targetMovie?.id);
      const targetTitle = String(prompt.targetMovie?.title || '').trim().toLowerCase();
      if (mv.node.type === 'movie' && (Number(mv.node.id) === targetId || String(mv.node.title).trim().toLowerCase() === targetTitle)) {
        wonRound = true;
      }
    } else {
      return errorResponse(request, 'Invalid Film Link move', 400, 'INVALID_MOVE');
    }

    const updatedPrompt = { ...prompt, path: nextPath, phase: nextPhase };
    let nextRound = null;
    let matchResult = null;
    await service
      .from('game_rounds')
      .update({ prompt_payload: updatedPrompt, ...(wonRound ? { ended_at: new Date().toISOString() } : {}) })
      .eq('id', round.id);

    if (wonRound) {
      const hops = Math.floor((nextPath.length - 1) / 2);
      const delta = Math.max(300, 1400 - Math.max(0, hops - 2) * 200);
      const { data: gMem } = await service.from('room_players').select('score').eq('room_id', room.id).eq('user_id', auth.user.id).maybeSingle();
      await service.from('room_players').update({ score: (gMem?.score || 0) + delta }).eq('room_id', room.id).eq('user_id', auth.user.id);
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

    await service.from('multiplayer_rooms').update({ last_activity_at: new Date().toISOString() }).eq('id', room.id);
    return jsonResponse(request, { ok: true, roundPrompt: updatedPrompt, roundWon: wonRound, roundAdvanced: wonRound, nextRound, matchFinished: Boolean(matchResult), matchResult }, { status: 200 });
  }

  if (prompt.type === 'word-blanks') {
    if (!prompt.secretReady) {
      return errorResponse(request, 'Waiting for setter to choose the word first', 409, 'WAITING_FOR_SECRET');
    }
    const mv = parsedMove.data.move || {};
    const answer = String(round.solution_payload?.answer || '').toUpperCase();
    const blanks = Array.isArray(prompt.blanks) ? [...prompt.blanks] : Array(answer.length).fill('');
    const guessed = Array.isArray(prompt.guessed) ? [...prompt.guessed] : [];
    const wrong = Array.isArray(prompt.wrong) ? [...prompt.wrong] : [];
    let lives = Number(prompt.lives ?? 6);
    let pendingLetter = prompt.pendingLetter || null;
    let pendingBy = prompt.pendingBy || null;
    let winnerUid = null;

    if (mv.action === 'guess_letter') {
      if (prompt.setterId === auth.user.id) {
        return errorResponse(request, 'Setter cannot guess their own word', 403, 'SETTER_CANNOT_GUESS');
      }
      if (pendingLetter) {
        return errorResponse(request, 'Waiting for setter to approve or reject current letter', 409, 'PENDING_APPROVAL');
      }
      const ch = String(mv.letter || '').trim().toUpperCase();
      if (!/^[A-Z]$/.test(ch) || guessed.includes(ch)) {
        return errorResponse(request, 'Pick an unused letter A-Z', 400, 'INVALID_LETTER');
      }
      pendingLetter = ch;
      pendingBy = auth.user.id;
    } else if (mv.action === 'resolve_letter') {
      if (prompt.setterId !== auth.user.id) {
        return errorResponse(request, 'Only the word setter can approve or reject', 403, 'SETTER_ONLY');
      }
      if (!pendingLetter) {
        return errorResponse(request, 'No pending letter to resolve', 409, 'NO_PENDING_LETTER');
      }
      const ch = pendingLetter;
      guessed.push(ch);
      if (answer.includes(ch)) {
        for (let i = 0; i < answer.length; i++) {
          if (answer[i] === ch) blanks[i] = ch;
        }
      } else {
        wrong.push(ch);
        lives = Math.max(0, lives - 1);
      }
      const guesserUid = pendingBy;
      pendingLetter = null;
      pendingBy = null;
      if (blanks.every(Boolean)) {
        winnerUid = guesserUid || auth.user.id;
      } else if (lives <= 0) {
        winnerUid = prompt.setterId;
      }
    } else {
      return errorResponse(request, 'Unsupported Word Blanks action', 400, 'INVALID_MOVE');
    }

    const updatedPrompt = {
      ...prompt,
      blanks,
      guessed,
      wrong,
      lives,
      pendingLetter,
      pendingBy,
      ...(winnerUid ? { revealedWord: answer } : {})
    };

    let nextRound = null;
    let matchResult = null;
    const advance = Boolean(winnerUid);

    await service
      .from('game_rounds')
      .update({
        prompt_payload: updatedPrompt,
        ...(advance ? { ended_at: new Date().toISOString() } : {})
      })
      .eq('id', round.id);

    if (winnerUid) {
      const { data: wMem } = await service.from('room_players').select('score').eq('room_id', room.id).eq('user_id', winnerUid).maybeSingle();
      await service.from('room_players').update({ score: (wMem?.score || 0) + 500 }).eq('room_id', room.id).eq('user_id', winnerUid);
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

    await service.from('multiplayer_rooms').update({ last_activity_at: new Date().toISOString() }).eq('id', room.id);
    return jsonResponse(request, { ok: true, roundPrompt: updatedPrompt, roundWon: advance, roundAdvanced: advance, nextRound, matchFinished: Boolean(matchResult), matchResult }, { status: 200 });
  }

  if (prompt.type === 'npat') {
    const mv = parsedMove.data.move || {};
    const playerIds = Array.isArray(prompt.playerIds) && prompt.playerIds.length ? prompt.playerIds : [auth.user.id];
    const letter = String(prompt.letter || 'A').toUpperCase();
    const submissions = { ...(prompt.submissions || {}) };
    const rejections = { ...(prompt.rejections || {}) };
    let confirmed = Array.isArray(prompt.confirmed) ? [...prompt.confirmed] : [];
    let phase = prompt.phase || 'typing';

    const computeNpatScores = (subs, rejs) => {
      const cats = ['name', 'place', 'animal', 'thing'];
      const scores = {};
      for (const uid of playerIds) scores[uid] = 0;
      for (const cat of cats) {
        const validWords = {};
        for (const uid of playerIds) {
          const raw = String(subs[uid]?.[cat] || '').trim();
          const rejList = rejs[uid]?.[cat] || [];
          if (raw.length >= 2 && raw[0].toUpperCase() === letter && rejList.length === 0) {
            const norm = raw.toLowerCase();
            validWords[norm] = (validWords[norm] || 0) + 1;
          }
        }
        for (const uid of playerIds) {
          const raw = String(subs[uid]?.[cat] || '').trim();
          const rejList = rejs[uid]?.[cat] || [];
          if (raw.length >= 2 && raw[0].toUpperCase() === letter && rejList.length === 0) {
            const norm = raw.toLowerCase();
            scores[uid] += validWords[norm] > 1 ? 5 : 10;
          }
        }
      }
      return scores;
    };

    if (mv.action === 'submit_npat') {
      submissions[auth.user.id] = {
        name: String(mv.name || '').trim().slice(0, 32),
        place: String(mv.place || '').trim().slice(0, 32),
        animal: String(mv.animal || '').trim().slice(0, 32),
        thing: String(mv.thing || '').trim().slice(0, 32)
      };
      const expired = prompt.expiresAt && Date.now() >= new Date(prompt.expiresAt).getTime();
      if (playerIds.every((uid) => Boolean(submissions[uid])) || expired) {
        phase = 'verify';
      }
    } else if (mv.action === 'advance_phase' && phase === 'typing') {
      if (prompt.expiresAt && Date.now() >= new Date(prompt.expiresAt).getTime()) {
        phase = 'verify';
      }
    } else if (mv.action === 'toggle_reject' && phase === 'verify') {
      const targetUid = String(mv.targetUid || '');
      const cat = String(mv.category || '');
      if (targetUid && targetUid !== auth.user.id && ['name', 'place', 'animal', 'thing'].includes(cat)) {
        const targetRej = { ...(rejections[targetUid] || {}) };
        const arr = Array.isArray(targetRej[cat]) ? [...targetRej[cat]] : [];
        const idx = arr.indexOf(auth.user.id);
        if (idx >= 0) arr.splice(idx, 1);
        else arr.push(auth.user.id);
        targetRej[cat] = arr;
        rejections[targetUid] = targetRej;
      }
    } else if (mv.action === 'confirm_npat' && phase === 'verify') {
      if (!confirmed.includes(auth.user.id)) confirmed.push(auth.user.id);
      if (playerIds.every((uid) => confirmed.includes(uid)) || mv.forceFinish) {
        phase = 'result';
      }
    }

    const scores = phase === 'typing' ? {} : computeNpatScores(submissions, rejections);
    const updatedPrompt = { ...prompt, phase, submissions, rejections, confirmed, scores };
    const finished = phase === 'result';

    await service
      .from('game_rounds')
      .update({
        prompt_payload: updatedPrompt,
        ...(finished ? { ended_at: new Date().toISOString() } : {})
      })
      .eq('id', round.id);

    if (finished) {
      for (const uid of playerIds) {
        const { data: mem } = await service.from('room_players').select('score').eq('room_id', room.id).eq('user_id', uid).maybeSingle();
        await service.from('room_players').update({ score: (mem?.score || 0) + (scores[uid] || 0) }).eq('room_id', room.id).eq('user_id', uid);
      }
      await finalizeRoomMatch(service, room);
    }

    await service.from('multiplayer_rooms').update({ last_activity_at: new Date().toISOString() }).eq('id', room.id);
    return jsonResponse(request, { ok: true, roundPrompt: updatedPrompt, finished }, { status: 200 });
  }

  if (prompt.type === 'imposter') {
    const mv = parsedMove.data.move || {};
    const playerIds = Array.isArray(prompt.playerIds) && prompt.playerIds.length ? prompt.playerIds : [auth.user.id];
    let phase = prompt.phase || 'topic_vote';
    const topicVotes = { ...(prompt.topicVotes || {}) };
    let chosenTopic = prompt.chosenTopic || null;
    let hintRound = Number(prompt.hintRound || 1);
    let expiresAt = prompt.expiresAt;
    const hints = { 1: { ...(prompt.hints?.[1] || {}) }, 2: { ...(prompt.hints?.[2] || {}) } };
    const votes = { ...(prompt.votes || {}) };
    let nextSolution = { ...(round.solution_payload || {}) };
    let ejectedUid = prompt.ejectedUid || null;
    let winnerSide = prompt.winnerSide || null;

    const startHintsPhase = () => {
      const counts = {};
      for (const t of prompt.topics || []) counts[t] = 0;
      for (const uid of Object.keys(topicVotes)) {
        const t = topicVotes[uid];
        if (counts[t] !== undefined) counts[t] += 1;
      }
      let bestTopic = (prompt.topics || ['Food & Chai'])[0];
      let bestCount = -1;
      for (const [t, c] of Object.entries(counts)) {
        if (c > bestCount) { bestCount = c; bestTopic = t; }
      }
      chosenTopic = bestTopic;
      const pool = nextSolution.topics?.[chosenTopic] || [{ crew: 'Chai', hint: 'Warm Beverage' }];
      const chosenPair = pool[randomBytes(2).readUInt16BE(0) % pool.length];
      const imposterUid = playerIds[randomBytes(2).readUInt16BE(0) % playerIds.length];
      nextSolution = { ...nextSolution, chosenPair, imposterUid };
      phase = 'hints_1';
      hintRound = 1;
      expiresAt = new Date(Date.now() + 30000).toISOString();
    };

    const resolveImposterVote = () => {
      const tally = {};
      for (const uid of playerIds) tally[uid] = 0;
      for (const v of Object.values(votes)) {
        if (tally[v] !== undefined) tally[v] += 1;
      }
      let topUid = null;
      let topCount = -1;
      let tie = false;
      for (const [uid, c] of Object.entries(tally)) {
        if (c > topCount) { topCount = c; topUid = uid; tie = false; }
        else if (c === topCount) { tie = true; }
      }
      ejectedUid = tie || topCount <= 0 ? null : topUid;
      winnerSide = ejectedUid && ejectedUid === nextSolution.imposterUid ? 'crew' : 'imposter';
      phase = 'result';
    };

    const expired = expiresAt && Date.now() >= new Date(expiresAt).getTime();

    if (mv.action === 'vote_topic' && phase === 'topic_vote') {
      if ((prompt.topics || []).includes(mv.topic)) topicVotes[auth.user.id] = mv.topic;
      if (playerIds.every((uid) => Boolean(topicVotes[uid])) || expired) startHintsPhase();
    } else if (mv.action === 'submit_hint' && (phase === 'hints_1' || phase === 'hints_2')) {
      const rKey = phase === 'hints_1' ? 1 : 2;
      hints[rKey][auth.user.id] = String(mv.text || '').trim().slice(0, 60) || '...';
      if (playerIds.every((uid) => Boolean(hints[rKey][uid])) || expired) {
        if (rKey === 1) {
          phase = 'hints_2';
          hintRound = 2;
          expiresAt = new Date(Date.now() + 30000).toISOString();
        } else {
          phase = 'vote';
          expiresAt = new Date(Date.now() + 30000).toISOString();
        }
      }
    } else if (mv.action === 'vote_imposter' && phase === 'vote') {
      if (playerIds.includes(mv.targetUid)) votes[auth.user.id] = mv.targetUid;
      if (playerIds.every((uid) => Boolean(votes[uid])) || expired) resolveImposterVote();
    } else if (mv.action === 'advance_phase' && expired) {
      if (phase === 'topic_vote') startHintsPhase();
      else if (phase === 'hints_1') { phase = 'hints_2'; hintRound = 2; expiresAt = new Date(Date.now() + 30000).toISOString(); }
      else if (phase === 'hints_2') { phase = 'vote'; expiresAt = new Date(Date.now() + 30000).toISOString(); }
      else if (phase === 'vote') resolveImposterVote();
    }

    const updatedPrompt = {
      ...prompt,
      phase,
      topicVotes,
      chosenTopic,
      hintRound,
      expiresAt,
      hints,
      votes,
      ejectedUid,
      winnerSide
    };
    const finished = phase === 'result';

    await service
      .from('game_rounds')
      .update({
        prompt_payload: updatedPrompt,
        solution_payload: nextSolution,
        ...(finished ? { ended_at: new Date().toISOString() } : {})
      })
      .eq('id', round.id);

    if (finished) {
      for (const uid of playerIds) {
        const isImp = uid === nextSolution.imposterUid;
        const delta = winnerSide === 'crew' ? (isImp ? 0 : 300) : (isImp ? 500 : 0);
        if (delta > 0) {
          const { data: mem } = await service.from('room_players').select('score').eq('room_id', room.id).eq('user_id', uid).maybeSingle();
          await service.from('room_players').update({ score: (mem?.score || 0) + delta }).eq('room_id', room.id).eq('user_id', uid);
        }
      }
      await finalizeRoomMatch(service, room);
    }

    await service.from('multiplayer_rooms').update({ last_activity_at: new Date().toISOString() }).eq('id', room.id);
    const clientPrompt = { ...updatedPrompt };
    if (nextSolution.imposterUid && nextSolution.chosenPair) {
      const isImp = nextSolution.imposterUid === auth.user.id;
      clientPrompt.myRole = isImp ? 'imposter' : 'crew';
      clientPrompt.myWord = isImp ? null : nextSolution.chosenPair.crew;
      clientPrompt.topicHint = nextSolution.chosenPair.hint;
      if (finished) {
        clientPrompt.imposterUid = nextSolution.imposterUid;
        clientPrompt.secretWord = nextSolution.chosenPair.crew;
      }
    }
    return jsonResponse(request, { ok: true, roundPrompt: clientPrompt, finished }, { status: 200 });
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

  let allowFallbackWord = false;
  if (room.games.slug === 'shabd-guess' && typeof parsedMove.data.move?.guess === 'string') {
    const wordCheck = await validateWordWithFallback(parsedMove.data.move.guess, { allowPlayerSubmitted: true });
    allowFallbackWord = Boolean(wordCheck?.valid);
  }

  let outcome;
  try {
    outcome = evaluateMultiplayerMove(room.games.slug, parsedMove.data.move, round.solution_payload, {
      serverNowMs: Date.now(),
      flashAtMs: round.solution_payload?.flashAtMs ?? null,
      allowFallbackWord
    });
  } catch (err) {
    return errorResponse(request, err.message, 400, 'INVALID_MOVE');
  }

  const normalizedMarks =
    room.games.slug === 'lock-code' && Array.isArray(outcome.evaluation?.marks)
      ? outcome.evaluation.marks.map((m) => (m === 'correct' ? 'correct' : 'absent'))
      : outcome.evaluation?.marks;

  if (!outcome.roundWon && (room.games.slug === 'shabd-guess' || room.games.slug === 'lock-code') && Array.isArray(normalizedMarks)) {
    const { data: priorMoves } = await service
      .from('game_moves')
      .select('move_payload')
      .eq('round_id', round.id)
      .eq('user_id', auth.user.id);
    const priorGreen = new Set();
    for (const pm of priorMoves || []) {
      const mArr = pm.move_payload?.marks;
      if (Array.isArray(mArr)) {
        mArr.forEach((m, idx) => {
          if (m === 'correct') priorGreen.add(idx);
        });
      }
    }
    const newGreens = normalizedMarks.filter((m, idx) => m === 'correct' && !priorGreen.has(idx)).length;
    outcome.scoreDelta = room.games.slug === 'shabd-guess' ? newGreens * 25 : newGreens * 40;
  }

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

  // For shabd-guess, advance the round after 5 guesses even if not solved
  if (!advance && room.games.slug === 'shabd-guess') {
    const { count: guessCount } = await service
      .from('game_moves')
      .select('id', { count: 'exact', head: true })
      .eq('round_id', round.id);
    if ((guessCount || 0) >= 5) advance = true;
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

  const roundSummary = advance
    ? {
        roundNumber: room.current_round,
        wonBy: outcome.roundWon ? auth.user.id : (prompt.setterId || null),
        secretAnswer: round.solution_payload?.answer || null,
        pointsDelta: outcome.scoreDelta || 0
      }
    : null;

  return jsonResponse(
    request,
    {
      move: inserted,
      evaluation: outcome.evaluation,
      scoreDelta: outcome.scoreDelta,
      roundWon: outcome.roundWon,
      roundAdvanced: advance,
      roundSummary,
      nextRound,
      matchFinished: Boolean(matchResult),
      matchResult
    },
    { status: 201 }
  );
}
