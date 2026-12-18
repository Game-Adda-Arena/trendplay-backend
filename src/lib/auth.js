import { getAnonClient, getServiceClient, isServiceRoleConfigured } from './supabase.js';

export function extractBearerToken(request) {
  const header = request.headers.get('authorization') || '';
  if (!header.toLowerCase().startsWith('bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length > 10 ? token : null;
}

export async function requireUser(request) {
  const token = extractBearerToken(request);
  if (!token) {
    return { error: 'Missing bearer access token', status: 401 };
  }
  const client = getAnonClient(token);
  const { data, error } = await client.auth.getUser(token);
  if (error || !data?.user) {
    return { error: 'Invalid or expired session token', status: 401 };
  }
  return { user: data.user, token };
}

export async function requireAdmin(request, allowedRoles = ['super_admin', 'admin', 'editor', 'moderator']) {
  const authResult = await requireUser(request);
  if (authResult.error) return authResult;

  if (!isServiceRoleConfigured()) {
    return { error: 'Admin verification service not configured', status: 503 };
  }

  const service = getServiceClient();
  const { data: adminRow, error } = await service
    .from('admin_users')
    .select('user_id, role, is_active')
    .eq('user_id', authResult.user.id)
    .eq('is_active', true)
    .maybeSingle();

  if (error || !adminRow) {
    return { error: 'Admin privileges required', status: 403 };
  }

  if (!allowedRoles.includes(adminRow.role)) {
    return { error: 'Insufficient admin role for this action', status: 403 };
  }

  return { user: authResult.user, admin: adminRow, token: authResult.token };
}

export async function writeAuditLog({ adminUserId, action, entityType, entityId = null, metadata = {} }) {
  if (!isServiceRoleConfigured()) return;
  const service = getServiceClient();
  await service.from('admin_audit_logs').insert({
    admin_user_id: adminUserId,
    action,
    entity_type: entityType,
    entity_id: entityId ? String(entityId) : null,
    metadata
  });
}
