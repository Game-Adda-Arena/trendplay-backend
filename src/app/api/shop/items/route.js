import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { filterPublicShopItems } from '@/lib/shop';
import { jsonResponse, optionsResponse } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request) {
  const headers = { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' };
  if (!isServiceRoleConfigured()) {
    return jsonResponse(request, { items: [], fallback: true }, { headers });
  }
  try {
    const service = getServiceClient();
    const { data, error } = await service
      .from('shop_items')
      .select('id, category, name, description, price, sale_price, sale_ends_at, image_path, badge, featured, daily_offer, games, hint_slug, style, global_free_until, status, starts_at, ends_at, sort_order, updated_at')
      .in('status', ['live', 'retired'])
      .order('sort_order', { ascending: true });

    if (error) {
      return jsonResponse(request, { items: [], fallback: true }, { headers });
    }
    return jsonResponse(request, { items: filterPublicShopItems(data), fallback: false }, { headers });
  } catch {
    return jsonResponse(request, { items: [], fallback: true }, { headers });
  }
}
