import { getServiceClient } from '@/lib/supabase';
import { requireAdmin } from '@/lib/auth';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request) {
  const auth = await requireAdmin(request, ['super_admin', 'admin']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');

  const service = getServiceClient();
  const { data, error } = await service
    .from('admin_audit_logs')
    .select('id, admin_user_id, action, entity_type, entity_id, metadata, created_at')
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) return errorResponse(request, 'Failed to fetch audit logs', 500, 'DB_ERROR');
  return jsonResponse(request, { logs: data || [] });
}
