import { getServiceClient } from '@/lib/supabase';
import { requireAdmin, writeAuditLog } from '@/lib/auth';
import { adminReportPatchSchema } from '@/lib/validation';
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
    .from('content_reports')
    .select('id, target_type, target_id, reason, status, resolution_note, created_at, games(slug, title)')
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) return errorResponse(request, 'Failed to fetch reports', 500, 'DB_ERROR');
  return jsonResponse(request, { reports: data || [] });
}

export async function PATCH(request) {
  const auth = await requireAdmin(request, ['super_admin', 'admin', 'moderator']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');

  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(request, 'Invalid JSON body', 400);
  }

  const parsed = adminReportPatchSchema.safeParse(body);
  if (!parsed.success) return errorResponse(request, 'Invalid report update', 400);

  const service = getServiceClient();
  const { data, error } = await service
    .from('content_reports')
    .update({
      status: parsed.data.status,
      resolution_note: parsed.data.resolutionNote ?? null,
      reviewed_by: auth.user.id
    })
    .eq('id', parsed.data.id)
    .select('id, status, resolution_note')
    .single();

  if (error) return errorResponse(request, 'Failed to update report', 500, 'DB_ERROR');

  await writeAuditLog({
    adminUserId: auth.user.id,
    action: 'report.update',
    entityType: 'content_reports',
    entityId: data.id,
    metadata: { status: data.status }
  });

  return jsonResponse(request, { report: data });
}
