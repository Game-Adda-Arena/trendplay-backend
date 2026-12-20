import { getServiceClient } from '@/lib/supabase';
import { requireAdmin, writeAuditLog } from '@/lib/auth';
import { adminSettingPatchSchema } from '@/lib/validation';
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
    .from('game_settings')
    .select('key, value, description, is_public, updated_at')
    .order('key', { ascending: true });

  if (error) return errorResponse(request, 'Failed to fetch settings', 500, 'DB_ERROR');
  const rows = data || [];
  if (!rows.some((r) => r.key === 'rewarded_ads')) {
    rows.push({
      key: 'rewarded_ads',
      value: { enabled: false, adSlotId: '' },
      description: 'Show Watch Ad = +100 Coins / +1 Hint buttons on TrendPlay when AdSense is approved',
      is_public: true,
      updated_at: null
    });
  }
  return jsonResponse(request, { settings: rows });
}

export async function PATCH(request) {
  const auth = await requireAdmin(request, ['super_admin', 'admin']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');

  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(request, 'Invalid JSON body', 400);
  }

  const parsed = adminSettingPatchSchema.safeParse(body);
  if (!parsed.success) return errorResponse(request, 'Invalid setting payload', 400);

  const service = getServiceClient();
  const { data, error } = await service
    .from('game_settings')
    .upsert(
      {
        key: parsed.data.key,
        value: parsed.data.value,
        is_public: parsed.data.key === 'rewarded_ads' ? true : undefined,
        updated_by: auth.user.id
      },
      { onConflict: 'key' }
    )
    .select('key, value, updated_at')
    .single();

  if (error) return errorResponse(request, 'Failed to update setting', 500, 'DB_ERROR');

  await writeAuditLog({
    adminUserId: auth.user.id,
    action: 'settings.update',
    entityType: 'game_settings',
    entityId: parsed.data.key,
    metadata: { value: parsed.data.value }
  });

  return jsonResponse(request, { setting: data });
}
