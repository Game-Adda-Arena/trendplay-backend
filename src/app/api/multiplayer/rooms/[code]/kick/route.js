import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { requireUser } from '@/lib/auth';
import { roomCodeSchema, kickPlayerSchema } from '@/lib/validation';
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
  const parsed = kickPlayerSchema.safeParse(body);
  if (!parsed.success) return errorResponse(request, 'Invalid player ID', 400);

  const service = getServiceClient();
  const { data: room } = await service
    .from('multiplayer_rooms')
    .select('id, host_user_id, status')
    .eq('room_code', parsedCode.data)
    .maybeSingle();

  if (!room) return errorResponse(request, 'Room not found', 404, 'ROOM_NOT_FOUND');
  if (room.host_user_id !== auth.user.id) return errorResponse(request, 'Only the host can remove players', 403, 'HOST_ONLY');
  if (parsed.data.targetUserId === auth.user.id) return errorResponse(request, 'Host cannot kick themselves', 400);
  if (room.status !== 'waiting') return errorResponse(request, 'Cannot kick during active match', 409);

  await service
    .from('room_players')
    .delete()
    .eq('room_id', room.id)
    .eq('user_id', parsed.data.targetUserId);

  return jsonResponse(request, { kicked: true, targetUserId: parsed.data.targetUserId });
}
