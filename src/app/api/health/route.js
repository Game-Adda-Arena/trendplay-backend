import { getAnonClient, isSupabaseConfigured } from '@/lib/supabase';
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

  let connected = false;
  if (isSupabaseConfigured()) {
    try {
      const client = getAnonClient();
      const { error } = await client.from('games').select('id').limit(1);
      connected = !error;
      if (error) {
        logEvent('error', 'health_db_error', { code: error.code, message: error.message });
      }
    } catch (err) {
      logEvent('error', 'health_db_exception', { message: err.message });
    }
  }

  return jsonResponse(request, {
    ok: connected || !isSupabaseConfigured(),
    status: connected ? 'All servers up' : 'Degraded',
    service: 'trendplay-api',
    connected
  });
}
