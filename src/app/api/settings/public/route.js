import { getAnonClient, isSupabaseConfigured } from '@/lib/supabase';
import { jsonResponse, optionsResponse } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request) {
  if (!isSupabaseConfigured()) {
    return jsonResponse(request, { rewardedAdsEnabled: false, adSlotId: '' });
  }
  try {
    const client = getAnonClient();
    const { data } = await client
      .from('game_settings')
      .select('value')
      .eq('key', 'rewarded_ads')
      .eq('is_public', true)
      .maybeSingle();

    const val = data?.value || {};
    return jsonResponse(request, {
      rewardedAdsEnabled: Boolean(val.enabled),
      adSlotId: String(val.adSlotId || '')
    });
  } catch {
    return jsonResponse(request, { rewardedAdsEnabled: false, adSlotId: '' });
  }
}
