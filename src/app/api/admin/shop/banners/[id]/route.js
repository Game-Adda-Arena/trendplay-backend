import { getServiceClient } from '@/lib/supabase';
import { requireAdmin, writeAuditLog } from '@/lib/auth';
import { shopBannerPatchSchema } from '@/lib/validation';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function PATCH(request, context) {
  const auth = await requireAdmin(request, ['super_admin', 'admin', 'editor']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');

  const { id } = await context.params;
  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(request, 'Invalid JSON body', 400);
  }

  const parsed = shopBannerPatchSchema.safeParse(body);
  if (!parsed.success) return errorResponse(request, 'Invalid banner update', 400);

  const service = getServiceClient();
  const { data, error } = await service
    .from('shop_banners')
    .update({ ...parsed.data, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('*')
    .single();

  if (error) return errorResponse(request, 'Failed to update banner', 400, 'DB_ERROR');

  await writeAuditLog({
    adminUserId: auth.user.id,
    action: 'shop_banner.update',
    entityType: 'shop_banners',
    entityId: id,
    metadata: { after: data }
  });

  return jsonResponse(request, { banner: data });
}

export async function DELETE(request, context) {
  const auth = await requireAdmin(request, ['super_admin', 'admin']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');

  const { id } = await context.params;
  const service = getServiceClient();
  const { error } = await service.from('shop_banners').delete().eq('id', id);
  if (error) return errorResponse(request, 'Failed to delete banner', 500, 'DB_ERROR');

  await writeAuditLog({
    adminUserId: auth.user.id,
    action: 'shop_banner.delete',
    entityType: 'shop_banners',
    entityId: id
  });

  return jsonResponse(request, { deleted: true, id });
}
