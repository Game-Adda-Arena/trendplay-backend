import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request) {
  if (!isServiceRoleConfigured()) return jsonResponse(request, { posts: [] });
  const service = getServiceClient();
  const { data, error } = await service
    .from('blog_posts')
    .select('slug, title, description, category, cover_slug, read_minutes, related_games, body, published_at')
    .eq('published', true)
    .order('published_at', { ascending: false });

  if (error) return errorResponse(request, error.message, 500, 'DB_ERROR');
  return jsonResponse(
    request,
    { posts: data || [] },
    { cacheControl: 'public, s-maxage=60, stale-while-revalidate=300' }
  );
}
