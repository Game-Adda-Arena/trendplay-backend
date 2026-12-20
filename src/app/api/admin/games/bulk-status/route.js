import { getServiceClient } from '@/lib/supabase';
import { requireAdmin, writeAuditLog } from '@/lib/auth';
import { adminBulkGameStatusSchema } from '@/lib/validation';
import { invalidateGameStatusCache } from '@/lib/game-status';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function POST(request) {
  const auth = await requireAdmin(request, ['super_admin', 'admin', 'editor']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');

  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(request, 'Invalid JSON body', 400);
  }

  const parsed = adminBulkGameStatusSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(request, 'Invalid bulk status payload', 400);
  }

  const { slugs, status, message, until } = parsed.data;
  const service = getServiceClient();

  const { data: before } = await service
    .from('games')
    .select('id, slug, status')
    .in('slug', slugs);

  const updates = {
    status,
    is_active: status !== 'hidden',
    maintenance_message: message ?? null,
    maintenance_until: until ?? null
  };

  const { data, error } = await service
    .from('games')
    .update(updates)
    .in('slug', slugs)
    .select('id, slug, title, status, is_active, maintenance_message, maintenance_until');

  if (error) {
    return errorResponse(request, 'Failed to bulk update games', 500, 'DB_ERROR');
  }

  invalidateGameStatusCache();

  await writeAuditLog({
    adminUserId: auth.user.id,
    action: 'game.bulk_status',
    entityType: 'games',
    entityId: slugs.join(','),
    metadata: { before: before || [], after: updates }
  });

  return jsonResponse(request, { games: data || [] });
}
