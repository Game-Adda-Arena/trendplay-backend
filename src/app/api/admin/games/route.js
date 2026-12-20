import { getServiceClient } from '@/lib/supabase';
import { requireAdmin, writeAuditLog } from '@/lib/auth';
import { adminGamePatchSchema } from '@/lib/validation';
import { invalidateGameStatusCache } from '@/lib/game-status';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request) {
  const auth = await requireAdmin(request);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');

  const service = getServiceClient();
  const { data, error } = await service
    .from('games')
    .select('id, slug, title, tagline, category, has_daily, supports_multiplayer, is_active, status, maintenance_message, maintenance_until, status_updated_at, is_featured, sort_order, updated_at')
    .order('sort_order', { ascending: true });

  if (error) return errorResponse(request, 'Failed to fetch games', 500, 'DB_ERROR');
  return jsonResponse(request, { games: data || [] });
}

export async function PATCH(request) {
  const auth = await requireAdmin(request, ['super_admin', 'admin', 'editor']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');

  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(request, 'Invalid JSON body', 400);
  }

  const parsed = adminGamePatchSchema.safeParse(body);
  if (!parsed.success) return errorResponse(request, 'Invalid game update payload', 400);

  const { id, ...updates } = parsed.data;
  if (updates.status !== undefined) {
    updates.is_active = updates.status !== 'hidden';
  }
  const service = getServiceClient();
  const { data: before } = await service
    .from('games')
    .select('id, slug, status, is_active, maintenance_message, maintenance_until')
    .eq('id', id)
    .maybeSingle();

  const { data, error } = await service
    .from('games')
    .update(updates)
    .eq('id', id)
    .select('id, slug, title, is_active, status, maintenance_message, maintenance_until, status_updated_at, is_featured, tagline, sort_order')
    .single();

  if (error) return errorResponse(request, 'Failed to update game', 500, 'DB_ERROR');

  invalidateGameStatusCache();

  await writeAuditLog({
    adminUserId: auth.user.id,
    action: 'game.update',
    entityType: 'games',
    entityId: id,
    metadata: { before: before || null, after: updates }
  });

  return jsonResponse(request, { game: data });
}
