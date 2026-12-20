import { getServiceClient } from '@/lib/supabase';
import { requireAdmin, writeAuditLog } from '@/lib/auth';
import { shopGrantPatchSchema } from '@/lib/validation';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function PATCH(request, context) {
  const auth = await requireAdmin(request, ['super_admin', 'admin']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');

  const { id } = await context.params;
  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(request, 'Invalid JSON body', 400);
  }

  const parsed = shopGrantPatchSchema.safeParse(body);
  if (!parsed.success) return errorResponse(request, 'Invalid grant update', 400);

  const service = getServiceClient();
  const { data: before } = await service.from('shop_grants').select('*').eq('id', id).maybeSingle();
  if (!before) return errorResponse(request, 'Grant not found', 404, 'NOT_FOUND');

  let nextExpires = parsed.data.expires_at || before.expires_at;
  if (typeof parsed.data.days === 'number') {
    const baseMs = Math.max(Date.now(), new Date(before.expires_at).getTime());
    const maxMs = new Date(before.starts_at).getTime() + 90 * 86400000;
    const minMs = Date.now() + 60000;
    nextExpires = new Date(Math.max(minMs, Math.min(maxMs, baseMs + parsed.data.days * 86400000))).toISOString();
  }

  const { data, error } = await service
    .from('shop_grants')
    .update({
      expires_at: nextExpires,
      ...(parsed.data.note !== undefined ? { note: parsed.data.note } : {})
    })
    .eq('id', id)
    .select('*')
    .single();

  if (error) return errorResponse(request, error.message || 'Failed to update grant', 400, 'DB_ERROR');

  await writeAuditLog({
    adminUserId: auth.user.id,
    action: 'shop_grant.update',
    entityType: 'shop_grants',
    entityId: id,
    metadata: { before, after: data }
  });

  return jsonResponse(request, { grant: data });
}

export async function DELETE(request, context) {
  const auth = await requireAdmin(request, ['super_admin', 'admin']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');

  const { id } = await context.params;
  const service = getServiceClient();
  const { data: before } = await service.from('shop_grants').select('*').eq('id', id).maybeSingle();
  if (!before) return errorResponse(request, 'Grant not found', 404, 'NOT_FOUND');

  const { error } = await service
    .from('shop_grants')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', id);

  if (error) return errorResponse(request, 'Failed to revoke grant', 500, 'DB_ERROR');

  // Immediately normalize equipped cosmetics
  await service.rpc('grants_expire_sweep');

  await writeAuditLog({
    adminUserId: auth.user.id,
    action: 'shop_grant.revoke',
    entityType: 'shop_grants',
    entityId: id,
    metadata: { before }
  });

  return jsonResponse(request, { revoked: true, id });
}
