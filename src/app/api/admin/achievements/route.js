import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { requireAdmin, writeAuditLog } from '@/lib/auth';
import { adminAchievementCreateSchema, adminAchievementPatchSchema, uuidIdSchema } from '@/lib/validation';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request) {
  const auth = await requireAdmin(request);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  const service = getServiceClient();
  const { data, error } = await service
    .from('achievements')
    .select('id, code, title, description, icon_key, points, game_id, is_active, created_at, games(slug, title)')
    .order('points', { ascending: true });

  if (error) return errorResponse(request, 'Failed to fetch achievements', 500, 'DB_ERROR');
  return jsonResponse(request, { achievements: data || [] });
}

export async function POST(request) {
  const auth = await requireAdmin(request, ['super_admin', 'admin']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(request, 'Invalid JSON body', 400);
  }

  const parsed = adminAchievementCreateSchema.safeParse(body);
  if (!parsed.success) return errorResponse(request, parsed.error.issues[0]?.message || 'Invalid achievement payload', 400);

  const service = getServiceClient();
  let gameId = null;
  if (parsed.data.gameSlug) {
    const { data: game } = await service.from('games').select('id').eq('slug', parsed.data.gameSlug).maybeSingle();
    if (!game) return errorResponse(request, 'Referenced game not found', 404, 'NOT_FOUND');
    gameId = game.id;
  }

  const { data, error } = await service
    .from('achievements')
    .insert({
      code: parsed.data.code,
      title: parsed.data.title,
      description: parsed.data.description,
      icon_key: parsed.data.iconKey,
      points: parsed.data.points,
      game_id: gameId,
      is_active: parsed.data.isActive
    })
    .select('id, code, title, description, icon_key, points, is_active, created_at')
    .single();

  if (error) {
    if (error.code === '23505') return errorResponse(request, 'Achievement code already exists', 409, 'DUPLICATE_CODE');
    return errorResponse(request, 'Failed to create achievement', 500, 'DB_ERROR');
  }

  await writeAuditLog({
    adminUserId: auth.user.id,
    action: 'achievement.create',
    entityType: 'achievements',
    entityId: data.id,
    metadata: { code: data.code, points: data.points }
  });

  return jsonResponse(request, { achievement: data }, { status: 201 });
}

export async function PATCH(request) {
  const auth = await requireAdmin(request, ['super_admin', 'admin']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(request, 'Invalid JSON body', 400);
  }

  const parsed = adminAchievementPatchSchema.safeParse(body);
  if (!parsed.success) return errorResponse(request, 'Invalid achievement update payload', 400);

  const { id, ...updates } = parsed.data;
  const service = getServiceClient();
  const { data, error } = await service
    .from('achievements')
    .update(updates)
    .eq('id', id)
    .select('id, code, title, description, icon_key, points, is_active')
    .single();

  if (error) return errorResponse(request, 'Failed to update achievement', 500, 'DB_ERROR');

  await writeAuditLog({
    adminUserId: auth.user.id,
    action: 'achievement.update',
    entityType: 'achievements',
    entityId: id,
    metadata: updates
  });

  return jsonResponse(request, { achievement: data });
}

export async function DELETE(request) {
  const auth = await requireAdmin(request, ['super_admin', 'admin']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  const { searchParams } = new URL(request.url);
  const parsedId = uuidIdSchema.safeParse(searchParams.get('id'));
  if (!parsedId.success) return errorResponse(request, 'Invalid achievement id', 400);

  const service = getServiceClient();
  const { error } = await service.from('achievements').delete().eq('id', parsedId.data);
  if (error) return errorResponse(request, 'Failed to delete achievement', 500, 'DB_ERROR');

  await writeAuditLog({
    adminUserId: auth.user.id,
    action: 'achievement.delete',
    entityType: 'achievements',
    entityId: parsedId.data,
    metadata: {}
  });

  return jsonResponse(request, { deleted: true, id: parsedId.data });
}
