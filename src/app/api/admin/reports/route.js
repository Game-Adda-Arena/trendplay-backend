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

  const url = new URL(request.url);
  const statusFilter = url.searchParams.get('status') || '';
  const sourceFilter = url.searchParams.get('source') || '';
  const q = (url.searchParams.get('q') || '').trim().toLowerCase();

  const service = getServiceClient();
  let query = service
    .from('content_reports')
    .select('id, target_type, target_id, reason, status, resolution_note, admin_note, email, page_url, source, game_slug, created_at, games(slug, title)')
    .order('created_at', { ascending: false })
    .limit(100);

  if (statusFilter) query = query.eq('status', statusFilter);
  if (sourceFilter) query = query.eq('source', sourceFilter);

  const { data, error } = await query;
  if (error) return errorResponse(request, 'Failed to fetch reports', 500, 'DB_ERROR');

  const rows = q
    ? (data || []).filter((r) =>
        `${r.reason || ''} ${r.email || ''} ${r.game_slug || ''} ${r.page_url || ''}`.toLowerCase().includes(q)
      )
    : (data || []);

  return jsonResponse(request, { reports: rows });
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
      admin_note: body.adminNote ?? parsed.data.resolutionNote ?? null,
      reviewed_by: auth.user.id
    })
    .eq('id', parsed.data.id)
    .select('id, status, resolution_note, admin_note')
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
