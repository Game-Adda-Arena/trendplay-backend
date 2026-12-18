import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { getIstDateString } from '@/lib/ist';
import { slugSchema } from '@/lib/validation';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request, { params }) {
  const rl = checkRateLimit(`lb:${getClientIp(request)}`, { limit: 60, windowMs: 60000 });
  if (!rl.allowed) return errorResponse(request, 'Rate limit exceeded', 429, 'RATE_LIMITED');

  const { slug } = await params;
  const parsedSlug = slugSchema.safeParse(slug);
  if (!parsedSlug.success) return errorResponse(request, 'Invalid game slug', 400);

  if (!isServiceRoleConfigured()) {
    return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');
  }

  const { searchParams } = new URL(request.url);
  const scope = searchParams.get('scope') === 'all' ? 'all' : 'daily';
  const limit = Math.min(Math.max(parseInt(searchParams.get('limit') || '20', 10) || 20, 1), 50);

  const service = getServiceClient();
  const { data: game } = await service
    .from('games')
    .select('id, slug, title')
    .eq('slug', parsedSlug.data)
    .maybeSingle();

  if (!game) return errorResponse(request, 'Game not found', 404, 'NOT_FOUND');

  if (scope === 'daily') {
    const istDate = getIstDateString();
    const { data, error } = await service
      .from('game_results')
      .select('score, attempts_used, duration_ms, created_at, profiles(display_name, avatar_url, country_code)')
      .eq('game_id', game.id)
      .eq('mode', 'daily')
      .eq('puzzle_date', istDate)
      .eq('verified_server', true)
      .order('score', { ascending: false })
      .order('duration_ms', { ascending: true })
      .limit(limit);

    if (error) return errorResponse(request, 'Leaderboard query failed', 500, 'DB_ERROR');
    return jsonResponse(request, {
      game,
      scope: 'daily',
      puzzleDate: istDate,
      entries: (data || []).map((row, idx) => ({
        rank: idx + 1,
        player: row.profiles?.display_name || 'Arena Player',
        avatarUrl: row.profiles?.avatar_url || null,
        score: row.score,
        attemptsUsed: row.attempts_used,
        durationMs: row.duration_ms
      }))
    }, { cacheControl: 'public, s-maxage=30, stale-while-revalidate=60' });
  }

  const { data, error } = await service
    .from('player_stats')
    .select('total_score, best_score, games_played, games_won, profiles(display_name, avatar_url, country_code)')
    .eq('game_id', game.id)
    .order('total_score', { ascending: false })
    .limit(limit);

  if (error) return errorResponse(request, 'Leaderboard query failed', 500, 'DB_ERROR');
  return jsonResponse(request, {
    game,
    scope: 'all',
    entries: (data || []).map((row, idx) => ({
      rank: idx + 1,
      player: row.profiles?.display_name || 'Arena Player',
      avatarUrl: row.profiles?.avatar_url || null,
      totalScore: row.total_score,
      bestScore: row.best_score,
      gamesPlayed: row.games_played,
      gamesWon: row.games_won
    }))
  }, { cacheControl: 'public, s-maxage=60, stale-while-revalidate=120' });
}
