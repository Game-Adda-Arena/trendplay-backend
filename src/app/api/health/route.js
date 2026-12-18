import { getAnonClient, isSupabaseConfigured } from '@/lib/supabase';
import { getIstDateString } from '@/lib/ist';
import { jsonResponse, optionsResponse } from '@/lib/http';
import { logEvent } from '@/lib/logger';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request) {
  const expectedSecret = process.env.CRON_SECRET;
  const providedAuth = request.headers.get('authorization');
  const isAuthorized = Boolean(expectedSecret && providedAuth === `Bearer ${expectedSecret}`);

  if (expectedSecret && providedAuth && !isAuthorized) {
    return jsonResponse(request, { ok: false, error: 'Unauthorized health token' }, { status: 401 });
  }

  let dbStatus = 'unconfigured';
  if (isSupabaseConfigured()) {
    try {
      const client = getAnonClient();
      const { error } = await client.from('games').select('id').limit(1);
      dbStatus = error ? 'degraded' : 'ok';
      if (error) {
        logEvent('error', 'health_db_error', { code: error.code, message: error.message });
      }
    } catch (err) {
      dbStatus = 'error';
      logEvent('error', 'health_db_exception', { message: err.message });
    }
  }

  const basePayload = {
    ok: dbStatus === 'ok' || dbStatus === 'unconfigured',
    service: 'gameadda-backend',
    istDate: getIstDateString()
  };

  // Only include internal db/env detail when CRON_SECRET is unset (dev) or caller is authorized
  if (!expectedSecret || isAuthorized) {
    basePayload.db = dbStatus;
    basePayload.env = process.env.APP_ENV || process.env.NODE_ENV || 'development';
  }

  return jsonResponse(request, basePayload);
}
