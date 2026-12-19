import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { requireAdmin, writeAuditLog } from '@/lib/auth';
import { adminContentCreateSchema, adminContentPatchSchema, uuidIdSchema } from '@/lib/validation';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request) {
  const auth = await requireAdmin(request, ['super_admin', 'admin', 'editor']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  const service = getServiceClient();
  const { data, error } = await service
    .from('game_content')
    .select('id, content_type, external_id, title, public_data, is_active, created_at, updated_at, games(slug, title)')
    .order('created_at', { ascending: false })
    .limit(60);

  if (error) return errorResponse(request, 'Failed to fetch game content', 500, 'DB_ERROR');
  return jsonResponse(request, { content: data || [] });
}

export async function POST(request) {
  const auth = await requireAdmin(request, ['super_admin', 'admin', 'editor']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(request, 'Invalid JSON body', 400);
  }

  const parsed = adminContentCreateSchema.safeParse(body);
  if (!parsed.success) return errorResponse(request, parsed.error.issues[0]?.message || 'Invalid content payload', 400);

  const service = getServiceClient();
  const { data: game } = await service.from('games').select('id, slug').eq('slug', parsed.data.gameSlug).maybeSingle();
  if (!game) return errorResponse(request, 'Game not found', 404, 'NOT_FOUND');

  const { data, error } = await service
    .from('game_content')
    .insert({
      game_id: game.id,
      content_type: parsed.data.contentType,
      external_id: parsed.data.externalId || null,
      title: parsed.data.title,
      public_data: parsed.data.publicData,
      secret_data: parsed.data.secretData,
      is_active: parsed.data.isActive
    })
    .select('id, content_type, external_id, title, public_data, is_active, created_at')
    .single();

  if (error) return errorResponse(request, 'Failed to create content', 500, 'DB_ERROR');

  await writeAuditLog({
    adminUserId: auth.user.id,
    action: 'game_content.create',
    entityType: 'game_content',
    entityId: data.id,
    metadata: { gameSlug: game.slug, contentType: data.content_type, title: data.title }
  });

  return jsonResponse(request, { item: data }, { status: 201 });
}

export async function PATCH(request) {
  const auth = await requireAdmin(request, ['super_admin', 'admin', 'editor']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(request, 'Invalid JSON body', 400);
  }

  const parsed = adminContentPatchSchema.safeParse(body);
  if (!parsed.success) return errorResponse(request, 'Invalid content update payload', 400);

  const { id, ...updates } = parsed.data;
  const service = getServiceClient();
  const { data, error } = await service
    .from('game_content')
    .update(updates)
    .eq('id', id)
    .select('id, content_type, title, is_active, updated_at')
    .single();

  if (error) return errorResponse(request, 'Failed to update content', 500, 'DB_ERROR');

  await writeAuditLog({
    adminUserId: auth.user.id,
    action: 'game_content.update',
    entityType: 'game_content',
    entityId: id,
    metadata: Object.keys(updates)
  });

  return jsonResponse(request, { item: data });
}

export async function DELETE(request) {
  const auth = await requireAdmin(request, ['super_admin', 'admin']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  const { searchParams } = new URL(request.url);
  const parsedId = uuidIdSchema.safeParse(searchParams.get('id'));
  if (!parsedId.success) return errorResponse(request, 'Invalid content id', 400);

  const service = getServiceClient();
  const { error } = await service.from('game_content').delete().eq('id', parsedId.data);
  if (error) return errorResponse(request, 'Failed to delete content', 500, 'DB_ERROR');

  await writeAuditLog({
    adminUserId: auth.user.id,
    action: 'game_content.delete',
    entityType: 'game_content',
    entityId: parsedId.data,
    metadata: {}
  });

  return jsonResponse(request, { deleted: true, id: parsedId.data });
}
