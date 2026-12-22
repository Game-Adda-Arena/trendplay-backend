import { getServiceClient } from '@/lib/supabase';
import { requireAdmin, writeAuditLog } from '@/lib/auth';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request) {
  const auth = await requireAdmin(request, ['super_admin', 'admin', 'moderator']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');

  const service = getServiceClient();
  const { data, error } = await service
    .from('blog_posts')
    .select('slug, title, description, category, cover_slug, read_minutes, related_games, body, published, published_at, updated_at')
    .order('published_at', { ascending: false });

  if (error) return errorResponse(request, error.message, 500, 'DB_ERROR');
  return jsonResponse(request, { posts: data || [] });
}

export async function POST(request) {
  const auth = await requireAdmin(request, ['super_admin', 'admin']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');

  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(request, 'Invalid JSON body', 400);
  }

  const slug = String(body.slug || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  const title = String(body.title || '').trim();
  const description = String(body.description || '').trim();
  const category = ['Strategy', 'How to Play', 'Guides', 'News'].includes(body.category) ? body.category : 'Guides';
  const coverSlug = String(body.cover_slug || 'shabd-guess').trim();
  const readMinutes = Math.min(30, Math.max(1, Number(body.read_minutes || 4)));
  const relatedGames = Array.isArray(body.related_games)
    ? body.related_games.map((s) => String(s).trim()).filter(Boolean)
    : String(body.related_games || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
  let articleBody = body.body;
  if (typeof articleBody === 'string') {
    const trimmed = articleBody.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) articleBody = parsed;
      } catch {
        // treat as plain text below
      }
    }
    if (typeof articleBody === 'string') {
      const paras = trimmed.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
      articleBody = paras.length ? [{ heading: title, paragraphs: paras }] : [];
    }
  }
  const published = body.published !== false;

  if (!/^[a-z0-9][a-z0-9-]{2,80}$/.test(slug) || title.length < 4 || !Array.isArray(articleBody) || articleBody.length === 0) {
    return errorResponse(request, 'Valid slug (3+ chars), title (4+ chars), and body sections are required', 400);
  }

  const service = getServiceClient();
  const { data, error } = await service
    .from('blog_posts')
    .upsert(
      {
        slug,
        title,
        description: description.slice(0, 320),
        category,
        cover_slug: coverSlug,
        read_minutes: readMinutes,
        related_games: relatedGames,
        body: articleBody,
        published,
        updated_at: new Date().toISOString()
      },
      { onConflict: 'slug' }
    )
    .select()
    .single();

  if (error) return errorResponse(request, error.message, 500, 'DB_ERROR');
  await writeAuditLog(service, {
    adminUserId: auth.admin.id,
    action: 'blog_post_upserted',
    targetType: 'blog_posts',
    targetId: slug,
    details: { slug, published }
  });

  return jsonResponse(request, { post: data }, { status: 201 });
}
