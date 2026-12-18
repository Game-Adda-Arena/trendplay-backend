import { getServiceClient } from '@/lib/supabase';
import { requireAdmin } from '@/lib/auth';
import { getIstDateString } from '@/lib/ist';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request) {
  const auth = await requireAdmin(request);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');

  const service = getServiceClient();
  const istDate = getIstDateString();

  const [gamesRes, profilesRes, openReportsRes, todayResultsRes, puzzlesRes] = await Promise.all([
    service.from('games').select('id', { count: 'exact', head: true }).eq('is_active', true),
    service.from('profiles').select('id', { count: 'exact', head: true }),
    service.from('content_reports').select('id', { count: 'exact', head: true }).eq('status', 'open'),
    service.from('game_results').select('id', { count: 'exact', head: true }).eq('puzzle_date', istDate),
    service.from('daily_puzzles').select('id', { count: 'exact', head: true }).eq('puzzle_date', istDate).eq('is_published', true)
  ]);

  return jsonResponse(request, {
    istDate,
    metrics: {
      activeGames: gamesRes.count || 0,
      totalPlayers: profilesRes.count || 0,
      openReports: openReportsRes.count || 0,
      resultsToday: todayResultsRes.count || 0,
      publishedPuzzlesToday: puzzlesRes.count || 0
    },
    adminRole: auth.admin.role
  });
}
