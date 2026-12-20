import { getAnonClient, isSupabaseConfigured } from './supabase.js';
import { jsonResponse } from './http.js';

const CACHE_TTL_MS = 15000;
let cachedMap = null;
let cachedAt = 0;

export function normalizeGameStatusRow(row, nowMs = Date.now()) {
  if (!row) return null;
  let status = row.status || (row.is_active === false ? 'hidden' : 'live');
  let message = row.maintenance_message || null;
  let until = row.maintenance_until || null;

  if (status === 'maintenance' && until) {
    const untilMs = new Date(until).getTime();
    if (Number.isFinite(untilMs) && untilMs <= nowMs) {
      status = 'live';
      message = null;
      until = null;
    }
  }

  return {
    slug: row.slug,
    status,
    message,
    until
  };
}

export function invalidateGameStatusCache() {
  cachedMap = null;
  cachedAt = 0;
}

export async function getCachedGameStatusMap() {
  const now = Date.now();
  if (cachedMap && now - cachedAt < CACHE_TTL_MS) {
    return cachedMap;
  }
  if (!isSupabaseConfigured()) return new Map();

  try {
    const client = getAnonClient();
    const { data, error } = await client
      .from('games')
      .select('slug, is_active, status, maintenance_message, maintenance_until');
    if (error || !data) return cachedMap || new Map();

    const map = new Map();
    for (const row of data) {
      const norm = normalizeGameStatusRow(row, now);
      if (norm) map.set(norm.slug, norm);
    }
    cachedMap = map;
    cachedAt = now;
    return map;
  } catch {
    return cachedMap || new Map();
  }
}

export async function assertGameLive(request, slug) {
  if (!slug || !isSupabaseConfigured()) return null;
  const map = await getCachedGameStatusMap();
  const entry = map.get(slug);
  if (!entry || entry.status === 'live') return null;

  return jsonResponse(
    request,
    {
      code: 'GAME_UNDER_MAINTENANCE',
      message: entry.message || 'This game is currently under maintenance. Please check back soon.',
      until: entry.until,
      status: entry.status,
      error: {
        code: 'GAME_UNDER_MAINTENANCE',
        message: entry.message || 'This game is currently under maintenance. Please check back soon.'
      }
    },
    { status: 503 }
  );
}
