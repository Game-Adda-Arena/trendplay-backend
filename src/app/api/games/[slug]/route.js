import { getAnonClient, isSupabaseConfigured } from '@/lib/supabase';
import { slugSchema } from '@/lib/validation';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request, { params }) {
  const { slug } = await params;
  const parsed = slugSchema.safeParse(slug);
  if (!parsed.success) return errorResponse(request, 'Invalid game slug', 400);

  if (!isSupabaseConfigured()) {
    return errorResponse(request, 'Database not configured', 503, 'DB_UNCONFIGURED');
  }

  const client = getAnonClient();
  const { data, error } = await client
    .from('games')
    .select('id, slug, title, tagline, category, description, instructions, accent_color, thumbnail_url, hero_url, has_daily, supports_multiplayer, max_attempts, is_featured')
    .eq('slug', parsed.data)
    .eq('is_active', true)
    .maybeSingle();

  if (error) return errorResponse(request, 'Database error', 500, 'DB_ERROR');
  if (!data) return errorResponse(request, 'Game not found', 404, 'NOT_FOUND');

  return jsonResponse(request, { game: data }, { cacheControl: 'public, s-maxage=300, stale-while-revalidate=600' });
}
