import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  adminContentCreateSchema,
  adminContentPatchSchema,
  adminAchievementCreateSchema,
  adminAchievementPatchSchema,
  adminLeaderboardPatchSchema,
  adminRoomCancelSchema,
  uuidIdSchema
} from '../src/lib/validation.js';

test('adminContentCreateSchema & adminContentPatchSchema enforce safe content shapes', () => {
  const ok = adminContentCreateSchema.safeParse({
    gameSlug: 'emoji-film',
    contentType: 'movie_clue',
    title: '3 Idiots',
    publicData: { emojis: '3️⃣🤪🎓' },
    secretData: { answer: '3 Idiots' }
  });
  assert.equal(ok.success, true);

  assert.equal(adminContentCreateSchema.safeParse({ gameSlug: '../bad', contentType: 'x', title: '' }).success, false);
  assert.equal(adminContentPatchSchema.safeParse({ id: 'not-a-uuid', is_active: false }).success, false);
});

test('adminAchievementCreateSchema & adminAchievementPatchSchema enforce code regex and point bounds', () => {
  const ok = adminAchievementCreateSchema.safeParse({
    code: 'speed_demon_1',
    title: 'Speed Demon',
    description: 'Clear 5 rounds under 200ms',
    points: 250
  });
  assert.equal(ok.success, true);

  assert.equal(adminAchievementCreateSchema.safeParse({ code: 'INVALID CODE!', title: 'X', description: 'Y' }).success, false);
  assert.equal(adminAchievementPatchSchema.safeParse({ id: '11111111-1111-4111-8111-111111111111', points: -5 }).success, false);
});

test('adminLeaderboardPatchSchema, adminRoomCancelSchema & uuidIdSchema validate moderation inputs', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  assert.equal(adminLeaderboardPatchSchema.safeParse({ id, verified_server: false }).success, true);
  assert.equal(adminRoomCancelSchema.safeParse({ id, reason: 'Stuck room' }).success, true);
  assert.equal(uuidIdSchema.safeParse(id).success, true);
  assert.equal(uuidIdSchema.safeParse('drop-table').success, false);
});

test('all 4 new admin API routes enforce requireAdmin and writeAuditLog', () => {
  for (const seg of ['content', 'achievements', 'leaderboards', 'rooms']) {
    const src = fs.readFileSync(
      path.resolve(`D:\\Businesses\\Game-Adda\\Website\\gameadda-backend\\src\\app\\api\\admin\\${seg}\\route.js`),
      'utf8'
    );
    assert.match(src, /requireAdmin\(/, `${seg} must enforce requireAdmin`);
    assert.match(src, /writeAuditLog\(/, `${seg} must audit-log mutations`);
    assert.match(src, /optionsResponse\(/, `${seg} must handle CORS OPTIONS`);
  }
});
