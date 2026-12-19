import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { requireAdmin } from '@/lib/auth';
import { getIstDateString } from '@/lib/ist';
import { ensureDailyScheduleBatch } from '@/lib/daily-bank';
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

async function handleSchedule(request) {
  if (!isServiceRoleConfigured()) {
    return errorResponse(request, 'Service role is not configured', 503, 'DB_UNCONFIGURED');
  }

  let authorized = isAuthorizedCron(request);
  if (!authorized) {
    const adminAuth = await requireAdmin(request);
    if (!adminAuth.error) {
      authorized = true;
    } else {
      return errorResponse(request, 'Unauthorized cron or admin request', 401, 'UNAUTHORIZED');
    }
  }

  const daysParam = Number(request.nextUrl?.searchParams?.get('days') || '7');
  const daysAhead = Number.isFinite(daysParam) ? Math.min(Math.max(1, Math.floor(daysParam)), 14) : 7;
  const baseIstDate = getIstDateString();
  const service = getServiceClient();

  const results = await ensureDailyScheduleBatch(service, daysAhead, baseIstDate);
  const summary = results.reduce(
    (acc, item) => {
      acc[item.status] = (acc[item.status] || 0) + 1;
      return acc;
    },
    { total: results.length }
  );

  return jsonResponse(request, {
    baseIstDate,
    daysAhead,
    summary,
    results
  });
}

export async function GET(request) {
  return handleSchedule(request);
}

export async function POST(request) {
  return handleSchedule(request);
}
