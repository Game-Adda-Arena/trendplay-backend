import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

/**
 * Protected maintenance endpoint to expire abandoned rooms & stale matchmaking entries.
 * Requires Authorization: Bearer <CRON_SECRET>.
 */
export async function POST(request) {
  const expected = process.env.CRON_SECRET;
  const auth = request.headers.get('authorization');
  if (!expected || auth !== `Bearer ${expected}`) {
    return errorResponse(request, 'Unauthorized cleanup trigger', 401, 'UNAUTHORIZED');
  }
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  const service = getServiceClient();
  const { data, error } = await service.rpc('expire_abandoned_rooms_and_queue');
  if (error) return errorResponse(request, 'Cleanup RPC failed', 500, 'DB_ERROR');

  const row = Array.isArray(data) ? data[0] : data;
  return jsonResponse(request, { ok: true, ...(row || {}) });
}
