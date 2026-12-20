import { getServiceClient } from '@/lib/supabase';
import { requireAdmin, writeAuditLog } from '@/lib/auth';
import { shopItemPatchSchema } from '@/lib/validation';
import { sanitizeShopStyle } from '@/lib/shop';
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

  const parsed = shopItemPatchSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(request, parsed.error.issues[0]?.message || 'Invalid update payload', 400);
  }

  const service = getServiceClient();
  const { data: before } = await service.from('shop_items').select('*').eq('id', id).maybeSingle();
  if (!before) return errorResponse(request, 'Shop item not found', 404, 'NOT_FOUND');

  const updates = { ...parsed.data };
  if (updates.style !== undefined) {
    updates.style = sanitizeShopStyle(updates.category || before.category, updates.style);
  }

  const { data, error } = await service.from('shop_items').update(updates).eq('id', id).select('*').single();
  if (error) return errorResponse(request, error.message || 'Failed to update shop item', 400, 'DB_ERROR');

  await writeAuditLog({
    adminUserId: auth.user.id,
    action: 'shop_item.update',
    entityType: 'shop_items',
    entityId: id,
    metadata: { before, after: data }
  });

  return jsonResponse(request, { item: data });
}

export async function DELETE(request, context) {
  const auth = await requireAdmin(request, ['super_admin', 'admin']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');

  const { id } = await context.params;
  const service = getServiceClient();
  const { data: before } = await service.from('shop_items').select('*').eq('id', id).maybeSingle();
  if (!before) return errorResponse(request, 'Shop item not found', 404, 'NOT_FOUND');

  if (before.status !== 'draft') {
    return errorResponse(request, 'Live, hidden, or retired items cannot be deleted; set status to retired instead.', 409, 'CANNOT_DELETE_LIVE');
  }

  const { error } = await service.from('shop_items').delete().eq('id', id);
  if (error) return errorResponse(request, 'Failed to delete draft item', 500, 'DB_ERROR');

  await writeAuditLog({
    adminUserId: auth.user.id,
    action: 'shop_item.delete',
    entityType: 'shop_items',
    entityId: id,
    metadata: { before }
  });

  return jsonResponse(request, { deleted: true, id });
}
