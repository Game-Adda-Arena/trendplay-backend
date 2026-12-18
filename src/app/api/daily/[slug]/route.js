import { getAnonClient, isSupabaseConfigured } from '@/lib/supabase';
import { getIstDateString } from '@/lib/ist';
import { slugSchema } from '@/lib/validation';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';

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
  const puzzle = Array.isArray(data) ? data[0] : data;
  if (!puzzle) {
    return errorResponse(request, 'No published daily puzzle for today (IST)', 404, 'NO_DAILY_PUZZLE');
  }

  return jsonResponse(request, {
    puzzleDate: istDate,
    timezone: 'Asia/Kolkata',
    puzzle
  }, { cacheControl: 'public, s-maxage=60, stale-while-revalidate=120' });
}
