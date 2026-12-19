import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { requireAdmin, writeAuditLog } from '@/lib/auth';
import { adminRoomCancelSchema } from '@/lib/validation';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request) {
  const auth = await requireAdmin(request, ['super_admin', 'admin', 'moderator']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  const service = getServiceClient();
  const [roomsRes, queueRes] = await Promise.all([
    service
      .from('multiplayer_rooms')
      .select('id, room_code, status, is_private, max_players, current_round, total_rounds, started_at, ended_at, expires_at, last_activity_at, created_at, games(slug, title), room_players(user_id, display_name, is_host, score)')
      .order('created_at', { ascending: false })
      .limit(50),
    service
      .from('matchmaking_queue')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'queued')
  ]);

  if (roomsRes.error) return errorResponse(request, 'Failed to fetch multiplayer rooms', 500, 'DB_ERROR');
  return jsonResponse(request, {
    rooms: roomsRes.data || [],
    queuedPlayers: queueRes.count || 0
  });
}

export async function POST(request) {
  const auth = await requireAdmin(request, ['super_admin', 'admin', 'moderator']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  const service = getServiceClient();
  const { data, error } = await service.rpc('expire_abandoned_rooms_and_queue');
  if (error) return errorResponse(request, 'Cleanup RPC failed', 500, 'DB_ERROR');

  const summary = Array.isArray(data) ? data[0] : data;
  await writeAuditLog({
    adminUserId: auth.user.id,
    action: 'multiplayer.cleanup',
    entityType: 'multiplayer_rooms',
    entityId: null,
    metadata: summary || {}
  });

  return jsonResponse(request, { cleaned: summary || { expired_rooms: 0, expired_queue: 0 } });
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

  const parsed = adminRoomCancelSchema.safeParse(body);
  if (!parsed.success) return errorResponse(request, 'Invalid room cancellation payload', 400);

  const service = getServiceClient();
  const { data, error } = await service
    .from('multiplayer_rooms')
    .update({ status: 'cancelled', ended_at: new Date().toISOString() })
    .eq('id', parsed.data.id)
    .in('status', ['waiting', 'active'])
    .select('id, room_code, status, ended_at')
    .maybeSingle();

  if (error) return errorResponse(request, 'Failed to cancel room', 500, 'DB_ERROR');
  if (!data) return errorResponse(request, 'Room not found or already closed', 404, 'NOT_FOUND');

  await writeAuditLog({
    adminUserId: auth.user.id,
    action: 'multiplayer.room_cancel',
    entityType: 'multiplayer_rooms',
    entityId: data.id,
    metadata: { roomCode: data.room_code, reason: parsed.data.reason || 'Admin cancelled' }
  });

  return jsonResponse(request, { room: data });
}
