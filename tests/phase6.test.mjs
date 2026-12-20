import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeShopStyle,
  filterPublicShopItems,
  filterPublicShopBanners
} from '../src/lib/shop.js';
import {
  shopItemCreateSchema,
  shopGrantCreateSchema,
  supportReportSchema,
  cosmeticsEquipSchema
} from '../src/lib/validation.js';

test('sanitizeShopStyle strips unsafe CSS/URLs and clamps numbers', () => {
  const marble = sanitizeShopStyle('marble', {
    base: '#FDE047',
    glow: 'url(evil)',
    shine: 5,
    pattern: 'swirl',
    emoji: '🔥'
  });
  assert.deepEqual(marble, { base: '#FDE047', shine: 1, pattern: 'swirl', emoji: '🔥' });

  const board = sanitizeShopStyle('board', {
    surface: '#0D0A18',
    line: 'expression(alert(1))',
    accent: '#00E5FF'
  });
  assert.deepEqual(board, { surface: '#0D0A18', accent: '#00E5FF' });
});

test('filterPublicShopItems and filterPublicShopBanners respect status and time windows', () => {
  const now = Date.parse('2026-12-20T12:00:00Z');
  const rows = [
    { id: 'live-ok', category: 'marble', name: 'Live', price: 100, status: 'live', starts_at: '2026-12-19T00:00:00Z', ends_at: '2026-12-21T00:00:00Z' },
    { id: 'draft-no', category: 'marble', name: 'Draft', price: 100, status: 'draft' },
    { id: 'expired-no', category: 'marble', name: 'Expired', price: 100, status: 'live', ends_at: '2026-12-20T10:00:00Z' },
    { id: 'retired-yes', category: 'board', name: 'Retired', price: 200, status: 'retired' }
  ];
  const visible = filterPublicShopItems(rows, now);
  assert.deepEqual(visible.map((i) => i.id), ['live-ok', 'retired-yes']);
  assert.equal(visible[1].retired, true);

  const banners = filterPublicShopBanners([
    { id: 'b1', title: 'Promo', image_path: 'b1.webp', status: 'live', starts_at: '2026-12-19T00:00:00Z', ends_at: '2026-12-21T00:00:00Z' },
    { id: 'b2', title: 'Future', image_path: 'b2.webp', status: 'live', starts_at: '2026-12-25T00:00:00Z' }
  ], now);
  assert.deepEqual(banners.map((b) => b.id), ['b1']);
});

test('Zod schemas enforce Phase 6 shop, grant, and report limits', () => {
  assert.equal(shopItemCreateSchema.safeParse({
    id: 'diwali-diya',
    category: 'marble',
    name: 'Diwali Diya',
    price: 180,
    games: ['jackaroo']
  }).success, true);

  assert.equal(shopItemCreateSchema.safeParse({
    id: 'BAD ID',
    category: 'marble',
    name: 'X',
    price: -5
  }).success, false);

  assert.equal(shopGrantCreateSchema.safeParse({
    itemId: 'marble-gold',
    days: 7,
    target: { usernames: ['rahul_01'] }
  }).success, true);

  assert.equal(shopGrantCreateSchema.safeParse({
    itemId: 'marble-gold',
    days: 120,
    target: { usernames: ['rahul_01'] }
  }).success, false);

  assert.equal(supportReportSchema.safeParse({
    type: 'bug',
    message: 'Ludo dice freezes on second six in 4P mode',
    source: 'game',
    gameSlug: 'ludo'
  }).success, true);
});

test('cosmeticsEquipSchema rejects short/empty ids and accepts valid slugs', () => {
  assert.equal(cosmeticsEquipSchema.safeParse({ itemId: 'marble-gold' }).success, true);
  assert.equal(cosmeticsEquipSchema.safeParse({ itemId: 'x' }).success, false);
});
