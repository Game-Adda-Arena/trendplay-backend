import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { requireUser } from '@/lib/auth';
import { roomCodeSchema, readyToggleSchema } from '@/lib/validation';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function POST(request, { params }) {
  const { code } = await params;
  const parsedCode = roomCodeSchema.safeParse(code);
  if (!parsedCode.success) return errorResponse(request, 'Invalid room code', 400);

  const auth = await requireUser(request);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'UNAUTHORIZED');
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(request, 'Invalid JSON body', 400);
  }
  const parsed = readyToggleSchema.safeParse(body);
  if (!parsed.success) return errorResponse(request, 'Invalid ready payload', 400);

  const service = getServiceClient();
  const { data: room } = await service
    .from('multiplayer_rooms')
    .select('id, status')
    .eq('room_code', parsedCode.data)
    .maybeSingle();

  if (!room) return errorResponse(request, 'Room not found', 404, 'ROOM_NOT_FOUND');
  if (room.status !== 'waiting') return errorResponse(request, 'Match already started', 409, 'ROOM_ACTIVE');

  const { data: updated, error } = await service
    .from('room_players')
    .update({ is_ready: parsed.data.isReady, last_seen_at: new Date().toISOString() })
    .eq('room_id', room.id)
    .eq('user_id', auth.user.id)
    .select('user_id, is_ready')
    .maybeSingle();

  if (error || !updated) return errorResponse(request, 'Not a member of this room', 403, 'NOT_ROOM_MEMBER');
  await service.from('multiplayer_rooms').update({ last_activity_at: new Date().toISOString() }).eq('id', room.id);

  return jsonResponse(request, { player: updated });
}
