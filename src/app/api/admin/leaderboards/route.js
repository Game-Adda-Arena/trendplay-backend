import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { requireAdmin, writeAuditLog } from '@/lib/auth';
import { adminLeaderboardPatchSchema, slugSchema, uuidIdSchema } from '@/lib/validation';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request) {
  const auth = await requireAdmin(request, ['super_admin', 'admin', 'moderator']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  const { searchParams } = new URL(request.url);
  const rawSlug = searchParams.get('gameSlug');
  const rawMode = searchParams.get('mode');

  const service = getServiceClient();
  let query = service
    .from('game_results')
    .select('id, mode, puzzle_date, won, score, attempts_used, duration_ms, verified_server, created_at, profiles(display_name, username), games(slug, title)')
    .order('score', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(60);

  if (rawSlug) {
    const parsedSlug = slugSchema.safeParse(rawSlug);
    if (!parsedSlug.success) return errorResponse(request, 'Invalid gameSlug filter', 400);
    const { data: g } = await service.from('games').select('id').eq('slug', parsedSlug.data).maybeSingle();
    if (!g) return jsonResponse(request, { entries: [] });
    query = query.eq('game_id', g.id);
  }

  if (rawMode && ['daily', 'practice', 'multiplayer'].includes(rawMode)) {
    query = query.eq('mode', rawMode);
  }

  const { data, error } = await query;
  if (error) return errorResponse(request, 'Failed to fetch leaderboard entries', 500, 'DB_ERROR');
  return jsonResponse(request, { entries: data || [] });
}

export async function PATCH(request) {
  const auth = await requireAdmin(request, ['super_admin', 'admin', 'moderator']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(request, 'Invalid JSON body', 400);
  }

  const parsed = adminLeaderboardPatchSchema.safeParse(body);
  if (!parsed.success) return errorResponse(request, 'Invalid leaderboard moderation payload', 400);

  const service = getServiceClient();
  const { data, error } = await service
    .from('game_results')
    .update({ verified_server: parsed.data.verified_server })
    .eq('id', parsed.data.id)
    .select('id, score, verified_server')
    .single();

  if (error) return errorResponse(request, 'Failed to update result verification', 500, 'DB_ERROR');

  await writeAuditLog({
    adminUserId: auth.user.id,
    action: parsed.data.verified_server ? 'leaderboard.verify' : 'leaderboard.invalidate',
    entityType: 'game_results',
    entityId: parsed.data.id,
    metadata: { verified_server: parsed.data.verified_server }
  });

  return jsonResponse(request, { entry: data });
}

export async function DELETE(request) {
  const auth = await requireAdmin(request, ['super_admin', 'admin']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  const { searchParams } = new URL(request.url);
  const parsedId = uuidIdSchema.safeParse(searchParams.get('id'));
  if (!parsedId.success) return errorResponse(request, 'Invalid result id', 400);

  const service = getServiceClient();
  const { error } = await service.from('game_results').delete().eq('id', parsedId.data);
  if (error) return errorResponse(request, 'Failed to remove leaderboard result', 500, 'DB_ERROR');

  await writeAuditLog({
    adminUserId: auth.user.id,
    action: 'leaderboard.delete',
    entityType: 'game_results',
    entityId: parsedId.data,
    metadata: {}
  });

  return jsonResponse(request, { deleted: true, id: parsedId.data });
}
