import { getServiceClient } from '@/lib/supabase';
import { requireAdmin, writeAuditLog } from '@/lib/auth';
import { shopBannerCreateSchema } from '@/lib/validation';
import { buildPublicStorageUrl } from '@/lib/shop';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request) {
  const auth = await requireAdmin(request);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');

  const service = getServiceClient();
  const { data, error } = await service
    .from('shop_banners')
    .select('*')
    .order('sort_order', { ascending: true });

  if (error) return errorResponse(request, 'Failed to fetch banners', 500, 'DB_ERROR');
  const banners = (data || []).map((b) => ({
    ...b,
    imageUrl: buildPublicStorageUrl('shop-banners', b.image_path, b.updated_at)
  }));
  return jsonResponse(request, { banners });
}

export async function POST(request) {
  const auth = await requireAdmin(request, ['super_admin', 'admin', 'editor']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');

  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(request, 'Invalid JSON body', 400);
  }

  const parsed = shopBannerCreateSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(request, parsed.error.issues[0]?.message || 'Invalid banner payload', 400);
  }

  const service = getServiceClient();
  const { data, error } = await service.from('shop_banners').insert(parsed.data).select('*').single();
  if (error) return errorResponse(request, error.message || 'Failed to create banner', 400, 'DB_ERROR');

  await writeAuditLog({
    adminUserId: auth.user.id,
    action: 'shop_banner.create',
    entityType: 'shop_banners',
    entityId: data.id,
    metadata: { after: data }
  });

  return jsonResponse(request, { banner: data }, { status: 201 });
}
