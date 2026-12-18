import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { requireUser } from '@/lib/auth';
import { getIstDateString } from '@/lib/ist';
import { slugSchema, dailyAttemptSchema } from '@/lib/validation';
import { evaluateDailySubmission, computeDailyScore } from '@/lib/game-validators';
import { recordVerifiedResultStats } from '@/lib/stats';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';
import { logEvent } from '@/lib/logger';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function POST(request, { params }) {
  const rl = checkRateLimit(`attempt:${getClientIp(request)}`, { limit: 30, windowMs: 60000 });
  if (!rl.allowed) return errorResponse(request, 'Too many attempts', 429, 'RATE_LIMITED');

  const { slug } = await params;
  const parsedSlug = slugSchema.safeParse(slug);
  if (!parsedSlug.success) return errorResponse(request, 'Invalid game slug', 400);

  const auth = await requireUser(request);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'UNAUTHORIZED');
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

  // Look up active game & today's secret puzzle server-side
  const { data: game } = await service
    .from('games')
    .select('id, slug, max_attempts')
    .eq('slug', parsedSlug.data)
    .eq('is_active', true)
    .maybeSingle();

  if (!game) return errorResponse(request, 'Game not found', 404, 'NOT_FOUND');

  const { data: puzzle } = await service
    .from('daily_puzzles')
    .select('id, max_attempts, solution_payload')
    .eq('game_id', game.id)
    .eq('puzzle_date', istDate)
    .eq('is_published', true)
    .maybeSingle();

  if (!puzzle) return errorResponse(request, 'No daily puzzle published for today', 404, 'NO_DAILY_PUZZLE');

  const maxAttempts = puzzle.max_attempts || game.max_attempts || 6;

  // Find or create today's daily session for this user
  let { data: session } = await service
    .from('game_sessions')
    .select('id, attempts_used, is_completed, started_at')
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
        mode: 'daily'
      })
      .select('id, attempts_used, is_completed, started_at')
      .single();

    if (createErr) {
      if (createErr.code === '23505') {
        const { data: retry } = await service
          .from('game_sessions')
          .select('id, attempts_used, is_completed, started_at')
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

  let evaluation;
  try {
    evaluation = evaluateDailySubmission(game.slug, parsedBody.data.guess, puzzle.solution_payload);
  } catch (err) {
    return errorResponse(request, err.message, 400, 'INVALID_GUESS');
  }

  const nextAttempt = session.attempts_used + 1;
  const finished = evaluation.isCorrect || nextAttempt >= maxAttempts;

  const { error: attemptErr } = await service.from('puzzle_attempts').insert({
    session_id: session.id,
    user_id: auth.user.id,
    daily_puzzle_id: puzzle.id,
    attempt_number: nextAttempt,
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
      attempts_used: nextAttempt,
      is_completed: finished,
      completed_at: finished ? new Date().toISOString() : null
    })
    .eq('id', session.id);

  let finalScore = null;
  let revealedAnswer = null;

  if (finished) {
    const durationMs = Math.max(0, Date.now() - new Date(session.started_at).getTime());
    finalScore = computeDailyScore({
      won: evaluation.isCorrect,
      attemptsUsed: nextAttempt,
      maxAttempts,
      durationMs
    });
    revealedAnswer = puzzle.solution_payload.answer;

    const { error: resErr } = await service.from('game_results').insert({
      session_id: session.id,
      user_id: auth.user.id,
      game_id: game.id,
      daily_puzzle_id: puzzle.id,
      mode: 'daily',
      puzzle_date: istDate,
      won: evaluation.isCorrect,
      score: finalScore,
      attempts_used: nextAttempt,
      duration_ms: durationMs,
      verified_server: true
    });

    if (!resErr) {
      await recordVerifiedResultStats(service, {
        userId: auth.user.id,
        gameId: game.id,
        mode: 'daily',
        won: evaluation.isCorrect,
        score: finalScore,
        durationMs
      });
    } else {
      logEvent('warn', 'daily_result_conflict', { userId: auth.user.id, game: game.slug, code: resErr.code });
    }
  }

  return jsonResponse(request, {
    sessionId: session.id,
    attemptNumber: nextAttempt,
    attemptsRemaining: Math.max(0, maxAttempts - nextAttempt),
    evaluation,
    completed: finished,
    won: evaluation.isCorrect,
    score: finalScore,
    answer: revealedAnswer
  });
}
