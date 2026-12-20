const HEX_RE = /^#[0-9a-fA-F]{6}$/;

export function sanitizeShopStyle(category, raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  if (category === 'marble') {
    return {
      ...(HEX_RE.test(raw.base || '') ? { base: raw.base } : {}),
      ...(HEX_RE.test(raw.glow || '') ? { glow: raw.glow } : {}),
      ...(HEX_RE.test(raw.ring || '') ? { ring: raw.ring } : {}),
      ...(typeof raw.shine === 'number' ? { shine: Math.max(0, Math.min(1, raw.shine)) } : {}),
      ...(['none', 'stripes', 'dots', 'swirl'].includes(raw.pattern) ? { pattern: raw.pattern } : {}),
      ...(typeof raw.emoji === 'string' && raw.emoji.length <= 4 ? { emoji: raw.emoji } : {})
    };
  }
  if (category === 'board') {
    const out = {};
    for (const k of ['surface', 'line', 'frame', 'accent', 'squareA', 'squareB']) {
      if (HEX_RE.test(raw[k] || '')) out[k] = raw[k];
    }
    return out;
  }
  return {};
}

export function isWithinWindow(row, nowMs = Date.now()) {
  const start = row?.starts_at ? new Date(row.starts_at).getTime() : null;
  const end = row?.ends_at ? new Date(row.ends_at).getTime() : null;
  if (start && Number.isFinite(start) && nowMs < start) return false;
  if (end && Number.isFinite(end) && nowMs >= end) return false;
  return true;
}

export function filterPublicShopItems(rows, nowMs = Date.now()) {
  return (rows || [])
    .filter((row) => row.status === 'retired' || (row.status === 'live' && isWithinWindow(row, nowMs)))
    .map((row) => ({
      id: row.id,
      category: row.category,
      name: row.name,
      description: row.description || '',
      price: row.price,
      salePrice: row.sale_price ?? null,
      saleEndsAt: row.sale_ends_at ?? null,
      imageUrl: buildPublicStorageUrl('shop-art', row.image_path, row.updated_at),
      badge: row.badge ?? null,
      featured: Boolean(row.featured),
      dailyOffer: Boolean(row.daily_offer),
      games: Array.isArray(row.games) && row.games.length ? row.games : ['all'],
      hintSlug: row.hint_slug ?? null,
      style: sanitizeShopStyle(row.category, row.style),
      startsAt: row.starts_at ?? null,
      endsAt: row.ends_at ?? null,
      freeUntil: row.global_free_until ?? null,
      retired: row.status === 'retired',
      sortOrder: row.sort_order ?? 100
    }));
}

export function filterPublicShopBanners(rows, nowMs = Date.now()) {
  return (rows || [])
    .filter((row) => row.status === 'live' && isWithinWindow(row, nowMs))
    .map((row) => ({
      id: row.id,
      title: row.title,
      subtitle: row.subtitle || '',
      imageUrl: buildPublicStorageUrl('shop-banners', row.image_path, row.updated_at),
      itemId: row.item_id ?? null,
      startsAt: row.starts_at ?? null,
      endsAt: row.ends_at ?? null,
      sortOrder: row.sort_order ?? 100
    }));
}

export function buildPublicStorageUrl(bucket, path, updatedAt) {
  if (!path) return null;
  if (/^https?:\/\//i.test(path)) return path;
  const base = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const clean = String(path).replace(/^\/+/, '');
  if (!base) return `/storage/${bucket}/${clean}`;
  const v = updatedAt ? `?v=${encodeURIComponent(new Date(updatedAt).getTime())}` : '';
  return `${base}/storage/v1/object/public/${bucket}/${clean}${v}`;
}
