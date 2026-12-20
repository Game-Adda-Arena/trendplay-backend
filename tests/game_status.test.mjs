import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeGameStatusRow } from '../src/lib/game-status.js';
import { adminGamePatchSchema, adminBulkGameStatusSchema } from '../src/lib/validation.js';

test('normalizeGameStatusRow treats expired maintenance_until as live', () => {
  const past = new Date(Date.now() - 60_000).toISOString();
  const res = normalizeGameStatusRow({
    slug: 'ludo',
    status: 'maintenance',
    maintenance_message: 'Upgrading dice',
    maintenance_until: past
  });
  assert.equal(res.status, 'live');
  assert.equal(res.message, null);
  assert.equal(res.until, null);
});

test('normalizeGameStatusRow keeps active maintenance and hidden states', () => {
  const future = new Date(Date.now() + 3600_000).toISOString();
  const maint = normalizeGameStatusRow({
    slug: 'ludo',
    status: 'maintenance',
    maintenance_message: 'Upgrading dice',
    maintenance_until: future
  });
  assert.equal(maint.status, 'maintenance');
  assert.equal(maint.message, 'Upgrading dice');

  const hidden = normalizeGameStatusRow({ slug: 'chess', status: 'hidden', is_active: false });
  assert.equal(hidden.status, 'hidden');
});

test('adminGamePatchSchema and adminBulkGameStatusSchema validate status and strip HTML', () => {
  const ok = adminGamePatchSchema.safeParse({
    id: '11111111-1111-1111-1111-111111111111',
    status: 'maintenance',
    maintenance_message: '<b>Testing</b> now',
    maintenance_until: new Date().toISOString()
  });
  assert.equal(ok.success, true);
  assert.equal(ok.data.maintenance_message, 'Testing now');

  const bad = adminGamePatchSchema.safeParse({
    id: '11111111-1111-1111-1111-111111111111',
    status: 'invalid_state'
  });
  assert.equal(bad.success, false);

  const bulk = adminBulkGameStatusSchema.safeParse({
    slugs: ['ludo', 'chess'],
    status: 'maintenance',
    message: 'Scheduled patch'
  });
  assert.equal(bulk.success, true);
});

import { rewardedAdsValueSchema } from '../src/lib/validation.js';

test('rewardedAdsValueSchema validates publisher ID and numeric bounds', () => {
  const valid = rewardedAdsValueSchema.safeParse({
    enabled: true,
    adClientId: 'ca-pub-1234567890123456',
    adSlotId: '9876543210',
    rewardCoins: 20,
    dailyLimit: 5,
    cooldownSec: 60
  });
  assert.equal(valid.success, true);

  const badClient = rewardedAdsValueSchema.safeParse({
    enabled: true,
    adClientId: 'invalid-pub',
    rewardCoins: 20
  });
  assert.equal(badClient.success, false);

  const badCoins = rewardedAdsValueSchema.safeParse({
    enabled: true,
    adClientId: '',
    rewardCoins: 500
  });
  assert.equal(badCoins.success, false);
});
