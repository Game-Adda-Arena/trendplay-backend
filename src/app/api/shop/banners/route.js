import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { filterPublicShopBanners } from '@/lib/shop';
import { jsonResponse, optionsResponse } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request) {
  const headers = { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' };
  if (!isServiceRoleConfigured()) {
    return jsonResponse(request, { banners: [], fallback: true }, { headers });
  }
  try {
    const service = getServiceClient();
    const { data, error } = await service
      .from('shop_banners')
      .select('id, title, subtitle, image_path, item_id, starts_at, ends_at, sort_order, status, updated_at')
      .eq('status', 'live')
      .order('sort_order', { ascending: true });

    if (error) {
      return jsonResponse(request, { banners: [], fallback: true }, { headers });
    }
    return jsonResponse(request, { banners: filterPublicShopBanners(data), fallback: false }, { headers });
  } catch {
    return jsonResponse(request, { banners: [], fallback: true }, { headers });
  }
}
