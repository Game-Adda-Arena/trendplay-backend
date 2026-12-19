import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { requireUser } from '@/lib/auth';
import { roomCodeSchema } from '@/lib/validation';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function POST(request, { params }) {
  const rl = checkRateLimit(`room-join:${getClientIp(request)}`, { limit: 20, windowMs: 60000 });
  if (!rl.allowed) return errorResponse(request, 'Rate limit exceeded', 429, 'RATE_LIMITED');

  const { code } = await params;
  const parsedCode = roomCodeSchema.safeParse(code);
  if (!parsedCode.success) return errorResponse(request, 'Invalid room code', 400);

  const auth = await requireUser(request);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'UNAUTHORIZED');
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  const service = getServiceClient();
  const { data: profile } = await service
    .from('profiles')
    .select('display_name')
    .eq('id', auth.user.id)
    .maybeSingle();

  // Atomic row-locked join prevents concurrent over-capacity race conditions
  const { data: rpcRows, error: rpcErr } = await service.rpc('join_multiplayer_room_atomic', {
    p_room_code: parsedCode.data,
    p_user_id: auth.user.id,
    p_display_name: profile?.display_name || 'Player'
  });

  if (rpcErr) {
    return errorResponse(request, 'Atomic room join unavailable (apply migration 005)', 500, 'DB_ERROR');
  }

  const result = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;
  if (!result?.ok) {
    const statusMap = {
      ROOM_NOT_FOUND: 404,
      ROOM_EXPIRED: 410,
      ROOM_CLOSED: 409,
      MATCH_ALREADY_STARTED: 409,
      ROOM_FULL: 409
    };
    return errorResponse(
      request,
      result?.error_code || 'Cannot join room',
      statusMap[result?.error_code] || 400,
      result?.error_code || 'JOIN_FAILED'
    );
  }

  return jsonResponse(request, {
    joined: true,
    room: {
      id: result.room_id,
      room_code: result.room_code,
      status: result.room_status,
      max_players: result.max_players,
      current_players: result.current_players
    }
  });
}
