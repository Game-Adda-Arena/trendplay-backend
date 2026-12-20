import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { requireUser } from '@/lib/auth';
import { getIstDateString } from '@/lib/ist';
import { resultSubmitSchema } from '@/lib/validation';
import { capScoreForGame } from '@/lib/game-validators';
import { recordVerifiedResultStats } from '@/lib/stats';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';
import { assertGameLive } from '@/lib/game-status';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function POST(request) {
  const rl = checkRateLimit(`results:${getClientIp(request)}`, { limit: 30, windowMs: 60000 });
  if (!rl.allowed) return errorResponse(request, 'Rate limit exceeded', 429, 'RATE_LIMITED');

  const auth = await requireUser(request);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'UNAUTHORIZED');
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(request, 'Invalid JSON body', 400);
  }

  const parsed = resultSubmitSchema.safeParse(body);
  if (!parsed.success) return errorResponse(request, parsed.error.issues[0]?.message || 'Invalid result payload', 400);

  // Daily competitive results MUST go through POST /api/daily/[slug]/attempt so answers & scores are verified server-side.
  if (parsed.data.mode === 'daily') {
    return errorResponse(request, 'Daily results must be submitted via /api/daily/[slug]/attempt', 403, 'DAILY_SERVER_ONLY');
  }

  const blocked = await assertGameLive(request, parsed.data.gameSlug);
  if (blocked) return blocked;

  const service = getServiceClient();
  const { data: game } = await service
    .from('games')
    .select('id, slug')
    .eq('slug', parsed.data.gameSlug)
    .eq('is_active', true)
    .maybeSingle();

  if (!game) return errorResponse(request, 'Game not found', 404, 'NOT_FOUND');

  const cappedScore = capScoreForGame(game.slug, parsed.data.score);
  const idempotencyKey =
    parsed.data.idempotencyKey || request.headers.get('x-idempotency-key') || null;

  const { data: inserted, error } = await service
    .from('game_results')
    .insert({
      idempotency_key: idempotencyKey,
      user_id: auth.user.id,
      game_id: game.id,
      mode: parsed.data.mode,
      puzzle_date: getIstDateString(),
      won: parsed.data.won,
      score: cappedScore,
      attempts_used: parsed.data.attemptsUsed,
      duration_ms: parsed.data.durationMs ?? null,
      verified_server: false // practice submissions are marked unverified vs daily/multiplayer
    })
    .select('id, score, won, mode, verified_server, created_at')
    .single();

  if (error) {
    if (error.code === '23505') {
      return errorResponse(request, 'Duplicate result submission ignored', 409, 'DUPLICATE_SUBMISSION');
    }
    return errorResponse(request, 'Failed to store result', 500, 'DB_ERROR');
  }

  await recordVerifiedResultStats(service, {
    userId: auth.user.id,
    gameId: game.id,
    mode: parsed.data.mode,
    won: parsed.data.won,
    score: cappedScore,
    durationMs: parsed.data.durationMs
  });

  return jsonResponse(request, { result: inserted }, { status: 201 });
}
