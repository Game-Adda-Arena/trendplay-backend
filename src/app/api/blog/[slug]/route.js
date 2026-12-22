import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request, { params }) {
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Not found', 404);
  const { slug } = await params;
  const service = getServiceClient();
  const { data, error } = await service
    .from('blog_posts')
    .select('slug, title, description, category, cover_slug, read_minutes, related_games, body, published_at')
    .eq('slug', String(slug || '').trim().toLowerCase())
    .eq('published', true)
    .maybeSingle();

  if (error) return errorResponse(request, error.message, 500, 'DB_ERROR');
  if (!data) return errorResponse(request, 'Blog post not found', 404);
  return jsonResponse(request, { post: data }, { cacheControl: 'public, s-maxage=60, stale-while-revalidate=300' });
}
