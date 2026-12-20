import { getAnonClient, isSupabaseConfigured } from '@/lib/supabase';
import { jsonResponse, optionsResponse } from '@/lib/http';

export const dynamic = 'force-dynamic';

const DEFAULT_PUBLIC_ADS = {
  rewardedAdsEnabled: false,
  adClientId: '',
  adSlotId: '',
  rewardCoins: 20,
  dailyLimit: 5,
  cooldownSec: 60
};

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request) {
  if (!isSupabaseConfigured()) {
    return jsonResponse(request, DEFAULT_PUBLIC_ADS);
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
      adClientId: String(val.adClientId || ''),
      adSlotId: String(val.adSlotId || ''),
      rewardCoins: Number.isFinite(Number(val.rewardCoins)) ? Math.max(1, Math.min(100, Number(val.rewardCoins))) : 20,
      dailyLimit: Number.isFinite(Number(val.dailyLimit)) ? Math.max(0, Math.min(20, Number(val.dailyLimit))) : 5,
      cooldownSec: Number.isFinite(Number(val.cooldownSec)) ? Math.max(0, Math.min(3600, Number(val.cooldownSec))) : 60
    });
  } catch {
    return jsonResponse(request, DEFAULT_PUBLIC_ADS);
  }
}
