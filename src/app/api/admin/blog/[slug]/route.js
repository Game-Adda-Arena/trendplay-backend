import { getServiceClient } from '@/lib/supabase';
import { requireAdmin, writeAuditLog } from '@/lib/auth';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function DELETE(request, { params }) {
  const auth = await requireAdmin(request, ['super_admin', 'admin']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');

  const { slug } = await params;
  const cleanSlug = String(slug || '').trim().toLowerCase();
  const service = getServiceClient();
  const { error } = await service.from('blog_posts').delete().eq('slug', cleanSlug);
  if (error) return errorResponse(request, error.message, 500, 'DB_ERROR');

  await writeAuditLog(service, {
    adminUserId: auth.admin.id,
    action: 'blog_post_deleted',
    targetType: 'blog_posts',
    targetId: cleanSlug,
    details: { slug: cleanSlug }
  });

  return jsonResponse(request, { ok: true, deleted: cleanSlug });
}
