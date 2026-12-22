import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { extractBearerToken, requireUser } from '@/lib/auth';
import { getIstDateString } from '@/lib/ist';
import { slugSchema, dailyAttemptSchema } from '@/lib/validation';
import { evaluateDailySubmission, computeDailyScore } from '@/lib/game-validators';
import { validateWordWithFallback } from '@/lib/word-fallback';
import { recordVerifiedResultStats } from '@/lib/stats';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';
import { logEvent } from '@/lib/logger';
import { assertGameLive } from '@/lib/game-status';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function POST(request, { params }) {
  const rl = checkRateLimit(`attempt:${getClientIp(request)}`, { limit: 30, windowMs: 60000 });
  if (!rl.allowed) return errorResponse(request, 'Too many attempts', 429, 'RATE_LIMITED');

  const { slug } = await params;
  const parsedSlug = slugSchema.safeParse(slug);
  if (!parsedSlug.success) return errorResponse(request, 'Invalid game slug', 400);

  const blocked = await assertGameLive(request, parsedSlug.data);
  if (blocked) return blocked;

  const hasToken = Boolean(extractBearerToken(request));
  let auth = null;
  if (hasToken) {
    auth = await requireUser(request);
    if (auth.error) return errorResponse(request, auth.error, auth.status, 'UNAUTHORIZED');
  }
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(request, 'Invalid JSON body', 400);
  }

  const parsedBody = dailyAttemptSchema.safeParse(body);
  if (!parsedBody.success) {
    return errorResponse(request, parsedBody.error.issues[0]?.message || 'Invalid attempt payload', 400);
  }

  const service = getServiceClient();
  const istDate = getIstDateString();

  const { data: game } = await service
    .from('games')
    .select('id, slug, max_attempts')
    .eq('slug', parsedSlug.data)
    .eq('is_active', true)
    .maybeSingle();

  if (!game) return errorResponse(request, 'Game not found', 404, 'NOT_FOUND');

  const { data: puzzle } = await service
    .from('daily_puzzles')
    .select('id, max_attempts, public_payload, solution_payload')
    .eq('game_id', game.id)
    .eq('puzzle_date', istDate)
    .eq('is_published', true)
    .maybeSingle();

  if (!puzzle) return errorResponse(request, 'No daily puzzle published for today', 404, 'NO_DAILY_PUZZLE');

  const maxAttempts = puzzle.max_attempts || game.max_attempts || 6;

  if ((game.slug === 'shabd-guess' || game.slug === 'word-ladder') && typeof parsedBody.data.guess === 'string') {
    await validateWordWithFallback(parsedBody.data.guess, { allowPlayerSubmitted: game.slug === 'shabd-guess' });
  }

  // Guest-first server evaluation when no cloud session token is present
  if (!auth?.user) {
    let evaluation;
    try {
      evaluation = evaluateDailySubmission(game.slug, parsedBody.data.guess, puzzle.solution_payload, {
        prevWord: parsedBody.data.guestPrevWord || puzzle.public_payload?.start
      });
    } catch (err) {
      return errorResponse(request, err.message, 400, 'INVALID_GUESS');
    }

    const prevAttempts = parsedBody.data.guestAttemptsUsed ?? 0;
    const prevSolvedGroups = parsedBody.data.guestSolvedGroups ?? 0;
    let nextAttemptsUsed = prevAttempts;
    let wonGame = Boolean(evaluation.isCorrect);
    let finished = false;

    if (game.slug === 'connections') {
      if (evaluation.isCorrect) {
        const solvedCount = prevSolvedGroups + 1;
        wonGame = solvedCount >= 4;
        finished = wonGame;
      } else {
        nextAttemptsUsed += 1;
        finished = nextAttemptsUsed >= maxAttempts;
      }
    } else {
      nextAttemptsUsed += 1;
      finished = Boolean(evaluation.isCorrect) || nextAttemptsUsed >= maxAttempts;
    }

    const score = finished
      ? computeDailyScore({ won: wonGame, attemptsUsed: nextAttemptsUsed, maxAttempts })
      : 0;

    return jsonResponse(request, {
      mode: 'guest_daily',
      sessionId: null,
      evaluation,
      attemptNumber: nextAttemptsUsed,
      attemptsUsed: nextAttemptsUsed,
      attemptsRemaining: Math.max(0, maxAttempts - nextAttemptsUsed),
      maxAttempts,
      completed: finished,
      won: wonGame,
      score,
      answer: finished ? (puzzle.solution_payload?.answer || puzzle.solution_payload?.solution || null) : undefined
    });
  }

  // Find or create today's daily session for this user (race-safe via idx_game_sessions_unique_daily)
  let { data: session } = await service
    .from('game_sessions')
    .select('id, attempts_used, is_completed, state_payload, started_at')
    .eq('user_id', auth.user.id)
    .eq('daily_puzzle_id', puzzle.id)
    .eq('mode', 'daily')
    .maybeSingle();

  if (!session) {
    const { data: created, error: createErr } = await service
      .from('game_sessions')
      .insert({
        user_id: auth.user.id,
        game_id: game.id,
        daily_puzzle_id: puzzle.id,
        mode: 'daily',
        state_payload: {}
      })
      .select('id, attempts_used, is_completed, state_payload, started_at')
      .single();

    if (createErr) {
      if (createErr.code === '23505') {
        const { data: retry } = await service
          .from('game_sessions')
          .select('id, attempts_used, is_completed, state_payload, started_at')
          .eq('user_id', auth.user.id)
          .eq('daily_puzzle_id', puzzle.id)
          .eq('mode', 'daily')
          .maybeSingle();
        session = retry;
      }
      if (!session) return errorResponse(request, 'Could not initialize session', 500, 'DB_ERROR');
    } else {
      session = created;
    }
  }

  if (session.is_completed) {
    return errorResponse(request, 'Today’s daily puzzle is already completed', 409, 'ALREADY_COMPLETED');
  }
  if (session.attempts_used >= maxAttempts) {
    return errorResponse(request, 'Maximum attempts reached', 409, 'MAX_ATTEMPTS_REACHED');
  }

  const state = session.state_payload || {};
  let evaluation;
  try {
    evaluation = evaluateDailySubmission(game.slug, parsedBody.data.guess, puzzle.solution_payload, {
      prevWord: state.lastWord || puzzle.public_payload?.start
    });
  } catch (err) {
    return errorResponse(request, err.message, 400, 'INVALID_GUESS');
  }

  // Handle multi-group completion for Connections & step state for Word Ladder
  const nextState = { ...state };
  let nextAttemptsUsed = session.attempts_used;
  let wonGame = evaluation.isCorrect;
  let finished = false;

  if (game.slug === 'connections') {
    const solvedGroups = Array.isArray(state.solvedGroups) ? [...state.solvedGroups] : [];
    if (evaluation.isCorrect) {
      if (solvedGroups.includes(evaluation.groupName)) {
        return errorResponse(request, 'Group already solved', 409, 'DUPLICATE_GROUP');
      }
      solvedGroups.push(evaluation.groupName);
      nextState.solvedGroups = solvedGroups;
      wonGame = solvedGroups.length >= 4;
      finished = wonGame;
    } else {
      nextAttemptsUsed += 1;
      finished = nextAttemptsUsed >= maxAttempts;
    }
  } else if (game.slug === 'word-ladder') {
    nextState.lastWord = evaluation.word;
    nextAttemptsUsed += 1;
    finished = evaluation.isCorrect || nextAttemptsUsed >= maxAttempts;
  } else {
    nextAttemptsUsed += 1;
    finished = evaluation.isCorrect || nextAttemptsUsed >= maxAttempts;
  }

  // Use total attempt rows sequence number for unique constraint safety
  const { count: existingCount } = await service
    .from('puzzle_attempts')
    .select('id', { count: 'exact', head: true })
    .eq('session_id', session.id);

  const attemptNumber = (existingCount || 0) + 1;

  const { error: attemptErr } = await service.from('puzzle_attempts').insert({
    session_id: session.id,
    user_id: auth.user.id,
    daily_puzzle_id: puzzle.id,
    attempt_number: attemptNumber,
    submission_payload: { guess: parsedBody.data.guess },
    evaluation_payload: evaluation,
    is_correct: evaluation.isCorrect
  });

  if (attemptErr) {
    if (attemptErr.code === '23505') {
      return errorResponse(request, 'Concurrent attempt detected. Please retry.', 409, 'ATTEMPT_CONFLICT');
    }
    return errorResponse(request, 'Could not record attempt', 500, 'DB_ERROR');
  }

  await service
    .from('game_sessions')
    .update({
      attempts_used: nextAttemptsUsed,
      state_payload: nextState,
      is_completed: finished,
      completed_at: finished ? new Date().toISOString() : null
    })
    .eq('id', session.id);

  let finalScore = null;
  let revealedAnswer = null;

  if (finished) {
    const durationMs = Math.max(0, Date.now() - new Date(session.started_at).getTime());
    finalScore = computeDailyScore({
      won: wonGame,
      attemptsUsed: nextAttemptsUsed,
      maxAttempts,
      durationMs
    });
    revealedAnswer = puzzle.solution_payload.answer ?? puzzle.solution_payload.groups ?? puzzle.solution_payload.solution ?? null;

    const { error: resErr } = await service.from('game_results').insert({
      session_id: session.id,
      user_id: auth.user.id,
      game_id: game.id,
      daily_puzzle_id: puzzle.id,
      mode: 'daily',
      puzzle_date: istDate,
      won: wonGame,
      score: finalScore,
      attempts_used: Math.max(1, nextAttemptsUsed),
      duration_ms: durationMs,
      verified_server: true
    });

    if (!resErr) {
      await recordVerifiedResultStats(service, {
        userId: auth.user.id,
        gameId: game.id,
        gameSlug: game.slug,
        mode: 'daily',
        won: wonGame,
        score: finalScore,
        durationMs,
        verifiedServer: true
      });
    } else {
      logEvent('warn', 'daily_result_conflict', { userId: auth.user.id, game: game.slug, code: resErr.code });
    }
  }

  return jsonResponse(request, {
    sessionId: session.id,
    attemptNumber,
    attemptsRemaining: Math.max(0, maxAttempts - nextAttemptsUsed),
    evaluation,
    completed: finished,
    won: wonGame,
    score: finalScore,
    answer: revealedAnswer
  });
}
