import { getServiceClient } from '@/lib/supabase';
import { requireAdmin, writeAuditLog } from '@/lib/auth';
import { shopItemCreateSchema } from '@/lib/validation';
import { sanitizeShopStyle, buildPublicStorageUrl } from '@/lib/shop';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request) {
  const auth = await requireAdmin(request);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');

  const service = getServiceClient();
  const [{ data: items, error }, { data: grants }, { data: cosmetics }] = await Promise.all([
    service.from('shop_items').select('*').order('sort_order', { ascending: true }),
    service.from('shop_grants').select('item_id, revoked_at, expires_at').is('revoked_at', null),
    service.from('user_cosmetics').select('owned')
  ]);

  if (error) return errorResponse(request, 'Failed to fetch shop items', 500, 'DB_ERROR');

  const now = Date.now();
  const grantCounts = {};
  for (const g of grants || []) {
    if (new Date(g.expires_at).getTime() > now) {
      grantCounts[g.item_id] = (grantCounts[g.item_id] || 0) + 1;
    }
  }
  const ownedCounts = {};
  for (const c of cosmetics || []) {
    for (const id of c.owned || []) {
      ownedCounts[id] = (ownedCounts[id] || 0) + 1;
    }
  }

  const enriched = (items || []).map((row) => ({
    ...row,
    imageUrl: buildPublicStorageUrl('shop-art', row.image_path, row.updated_at),
    ownedCount: ownedCounts[row.id] || 0,
    activeGrantsCount: grantCounts[row.id] || 0
  }));

  return jsonResponse(request, { items: enriched });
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

  const parsed = shopItemCreateSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(request, parsed.error.issues[0]?.message || 'Invalid shop item payload', 400);
  }

  const payload = {
    ...parsed.data,
    style: sanitizeShopStyle(parsed.data.category, parsed.data.style),
    hint_slug: parsed.data.category === 'hint' ? parsed.data.hint_slug || null : null
  };

  if (payload.sale_price !== undefined && payload.sale_price !== null && payload.sale_price >= payload.price) {
    return errorResponse(request, 'Sale price must be lower than regular price', 400);
  }

  const service = getServiceClient();
  const { data, error } = await service.from('shop_items').insert(payload).select('*').single();
  if (error) return errorResponse(request, error.message || 'Failed to create shop item', 400, 'DB_ERROR');

  await writeAuditLog({
    adminUserId: auth.user.id,
    action: 'shop_item.create',
    entityType: 'shop_items',
    entityId: data.id,
    metadata: { after: data }
  });

  return jsonResponse(request, { item: data }, { status: 201 });
}
