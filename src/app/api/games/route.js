import { getAnonClient, isSupabaseConfigured } from '@/lib/supabase';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request) {
  const rl = checkRateLimit(`games:${getClientIp(request)}`, { limit: 120, windowMs: 60000 });
  if (!rl.allowed) return errorResponse(request, 'Rate limit exceeded', 429, 'RATE_LIMITED');

  if (!isSupabaseConfigured()) {
    return errorResponse(request, 'Database not configured', 503, 'DB_UNCONFIGURED');
  }

  const { searchParams } = new URL(request.url);
  const category = searchParams.get('category');

  const client = getAnonClient();
  let query = client
    .from('games')
    .select('id, slug, title, tagline, category, description, instructions, accent_color, thumbnail_url, hero_url, has_daily, supports_multiplayer, max_attempts, sort_order, is_featured')
    .eq('is_active', true)
    .order('sort_order', { ascending: true });

  if (category && ['word', 'logic', 'movies', 'world', 'quick'].includes(category)) {
    query = query.eq('category', category);
  }

  const { data, error } = await query;
  if (error) {
    return errorResponse(request, 'Failed to fetch games', 500, 'DB_ERROR');
  }

  return jsonResponse(request, { games: data || [] }, { cacheControl: 'public, s-maxage=300, stale-while-revalidate=600' });
}
