import { getServiceClient } from '@/lib/supabase';
import { requireAdmin } from '@/lib/auth';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request) {
  const auth = await requireAdmin(request, ['super_admin', 'admin', 'moderator']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');

  const service = getServiceClient();
  const { data, error } = await service
    .from('profiles')
    .select('id, username, display_name, is_guest, country_code, created_at')
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) return errorResponse(request, 'Failed to fetch players', 500, 'DB_ERROR');
  return jsonResponse(request, { players: data || [] });
}
