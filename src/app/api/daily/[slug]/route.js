import { getAnonClient, getServiceClient, isSupabaseConfigured, isServiceRoleConfigured } from '@/lib/supabase';
import { extractBearerToken, requireUser } from '@/lib/auth';
import { getIstDateString } from '@/lib/ist';
import { slugSchema } from '@/lib/validation';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';
import { DAILY_GAME_SLUGS, ensureDailyPuzzleForDate } from '@/lib/daily-bank';
import { assertGameLive } from '@/lib/game-status';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request, { params }) {
  const rl = checkRateLimit(`daily:${getClientIp(request)}`, { limit: 60, windowMs: 60000 });
  if (!rl.allowed) return errorResponse(request, 'Rate limit exceeded', 429, 'RATE_LIMITED');

  const { slug } = await params;
  const parsed = slugSchema.safeParse(slug);
  if (!parsed.success) return errorResponse(request, 'Invalid game slug', 400);

  const blocked = await assertGameLive(request, parsed.data);
  if (blocked) return blocked;

  if (!isSupabaseConfigured()) {
    return errorResponse(request, 'Database not configured', 503, 'DB_UNCONFIGURED');
  }

  // Always derive daily date server-side in Asia/Kolkata (IST)
  const istDate = getIstDateString();
  const client = getAnonClient();
  const { data, error } = await client.rpc('get_public_daily_puzzle', {
    p_game_slug: parsed.data,
    p_puzzle_date: istDate
  });

  if (error) return errorResponse(request, 'Failed to fetch daily puzzle', 500, 'DB_ERROR');
  let puzzle = Array.isArray(data) ? data[0] : data;

  if (!puzzle && isServiceRoleConfigured() && DAILY_GAME_SLUGS.includes(parsed.data)) {
    const ensured = await ensureDailyPuzzleForDate(getServiceClient(), parsed.data, istDate);
    if (ensured.status === 'created' || ensured.status === 'already_exists') {
      const retry = await client.rpc('get_public_daily_puzzle', {
        p_game_slug: parsed.data,
        p_puzzle_date: istDate
      });
      if (!retry.error) {
        puzzle = Array.isArray(retry.data) ? retry.data[0] : retry.data;
      }
    }
  }

  if (!puzzle) {
    return errorResponse(request, 'No published daily puzzle for today (IST)', 404, 'NO_DAILY_PUZZLE');
  }

  // Optional authenticated session resume (NEVER exposes secret answer until completed)
  let sessionState = null;
  const hasAuth = Boolean(extractBearerToken(request));
  if (hasAuth && isServiceRoleConfigured()) {
    const auth = await requireUser(request);
    if (!auth.error) {
      const service = getServiceClient();
      const { data: session } = await service
        .from('game_sessions')
        .select('id, attempts_used, is_completed, state_payload, started_at, completed_at')
        .eq('user_id', auth.user.id)
        .eq('daily_puzzle_id', puzzle.puzzle_id)
        .eq('mode', 'daily')
        .maybeSingle();

      if (session) {
        const [attemptsRes, resultRes, secretRes] = await Promise.all([
          service
            .from('puzzle_attempts')
            .select('attempt_number, submission_payload, evaluation_payload, is_correct, created_at')
            .eq('session_id', session.id)
            .order('attempt_number', { ascending: true }),
          service
            .from('game_results')
            .select('won, score, duration_ms')
            .eq('session_id', session.id)
            .maybeSingle(),
          session.is_completed
            ? service
                .from('daily_puzzles')
                .select('solution_payload')
                .eq('id', puzzle.puzzle_id)
                .maybeSingle()
            : Promise.resolve({ data: null })
        ]);

        sessionState = {
          sessionId: session.id,
          attemptsUsed: session.attempts_used,
          completed: session.is_completed,
          won: resultRes.data?.won ?? false,
          score: resultRes.data?.score ?? null,
          answer: session.is_completed ? secretRes.data?.solution_payload?.answer ?? null : null,
          attempts: attemptsRes.data || []
        };
      }
    }
  }

  return jsonResponse(
    request,
    {
      puzzleDate: istDate,
      timezone: 'Asia/Kolkata',
      puzzle,
      ...(sessionState ? { session: sessionState } : {})
    },
    { cacheControl: hasAuth ? 'no-store' : 'public, s-maxage=60, stale-while-revalidate=120' }
  );
}
