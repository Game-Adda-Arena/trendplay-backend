import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { requireAdmin } from '@/lib/auth';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

function isAuthorizedCron(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const authHeader = request.headers.get('authorization') || '';
  return authHeader === `Bearer ${secret}`;
}

async function handleSweep(request) {
  if (!isServiceRoleConfigured()) {
    return errorResponse(request, 'Service role not configured', 503, 'DB_UNCONFIGURED');
  }
  let authorized = isAuthorizedCron(request);
  if (!authorized) {
    const adminAuth = await requireAdmin(request);
    if (!adminAuth.error) authorized = true;
    else return errorResponse(request, 'Unauthorized cron invocation', 401, 'UNAUTHORIZED');
  }

  const service = getServiceClient();
  const { data, error } = await service.rpc('grants_expire_sweep');
  if (error) return errorResponse(request, 'Sweep failed', 500, 'RPC_ERROR');
  return jsonResponse(request, { ok: true, normalizedUsers: data ?? 0 });
}

export async function GET(request) {
  return handleSweep(request);
}

export async function POST(request) {
  return handleSweep(request);
}
