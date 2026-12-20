import { getAnonClient, isSupabaseConfigured } from '@/lib/supabase';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';
import { normalizeGameStatusRow } from '@/lib/game-status';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request) {
  const rl = checkRateLimit(`games-status:${getClientIp(request)}`, { limit: 120, windowMs: 60000 });
  if (!rl.allowed) return errorResponse(request, 'Rate limit exceeded', 429, 'RATE_LIMITED');

  if (!isSupabaseConfigured()) {
    return jsonResponse(request, { games: [], serverTime: new Date().toISOString() });
  }

  const client = getAnonClient();
  const { data, error } = await client
    .from('games')
    .select('slug, is_active, status, maintenance_message, maintenance_until')
    .order('sort_order', { ascending: true });

  if (error) {
    return errorResponse(request, 'Failed to fetch game status', 500, 'DB_ERROR');
  }

  const nowMs = Date.now();
  const games = (data || []).map((row) => normalizeGameStatusRow(row, nowMs)).filter(Boolean);

  return jsonResponse(
    request,
    { games, serverTime: new Date(nowMs).toISOString() },
    { cacheControl: 'public, s-maxage=30, stale-while-revalidate=60' }
  );
}
