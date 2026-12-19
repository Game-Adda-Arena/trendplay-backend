import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateEligibleAchievementCodes, unlockEligibleAchievements } from '../src/lib/stats.js';

test('unverified practice mode never unlocks achievements', () => {
  const codes = evaluateEligibleAchievementCodes({
    mode: 'practice',
    won: true,
    verifiedServer: false,
    gameSlug: 'reaction-speed',
    currentStreak: 10,
    reactionAvgMs: 180,
    categoriesPlayedCount: 5
  });
  assert.deepEqual(codes, []);
});

test('verified daily win unlocks first_victory, streak_3, streak_7, and all_rounder appropriately', () => {
  assert.deepEqual(
    evaluateEligibleAchievementCodes({ mode: 'daily', won: true, verifiedServer: true, currentStreak: 1, categoriesPlayedCount: 1 }),
    ['first_victory']
  );
  assert.deepEqual(
    evaluateEligibleAchievementCodes({ mode: 'daily', won: true, verifiedServer: true, currentStreak: 3, categoriesPlayedCount: 3 }),
    ['first_victory', 'streak_3']
  );
  assert.deepEqual(
    evaluateEligibleAchievementCodes({ mode: 'daily', won: true, verifiedServer: true, currentStreak: 7, categoriesPlayedCount: 5 }),
    ['first_victory', 'streak_3', 'streak_7', 'all_rounder']
  );
});

test('verified reaction-speed under 240ms unlocks reflex_elite; >=240ms or <=0ms does not', () => {
  assert.deepEqual(
    evaluateEligibleAchievementCodes({ mode: 'multiplayer', won: true, verifiedServer: true, gameSlug: 'reaction-speed', reactionAvgMs: 215 }),
    ['first_victory', 'reflex_elite', 'multiplayer_win']
  );
  assert.deepEqual(
    evaluateEligibleAchievementCodes({ mode: 'multiplayer', won: true, verifiedServer: true, gameSlug: 'reaction-speed', reactionAvgMs: 240 }),
    ['first_victory', 'multiplayer_win']
  );
  assert.deepEqual(
    evaluateEligibleAchievementCodes({ mode: 'multiplayer', won: false, verifiedServer: true, gameSlug: 'reaction-speed', reactionAvgMs: 190 }),
    []
  );
});

test('unlockEligibleAchievements performs idempotent ignoreDuplicates upsert and handles concurrent/DB errors safely', async () => {
  const upsertCalls = [];
  const mockService = {
    from(table) {
      if (table === 'achievements') {
        return {
          select() { return this; },
          in() { return this; },
          eq: async () => ({
            data: [
              { id: 'ach-1', code: 'first_victory' },
              { id: 'ach-2', code: 'multiplayer_win' }
            ],
            error: null
          })
        };
      }
      if (table === 'player_achievements') {
        return {
          upsert: async (rows, opts) => {
            upsertCalls.push({ rows, opts });
            return { error: null };
          }
        };
      }
      throw new Error(`Unexpected table ${table}`);
    }
  };

  const [r1, r2] = await Promise.all([
    unlockEligibleAchievements(mockService, { userId: 'u-1', codes: ['first_victory', 'multiplayer_win'] }),
    unlockEligibleAchievements(mockService, { userId: 'u-1', codes: ['first_victory', 'multiplayer_win'] })
  ]);

  assert.deepEqual(r1, ['first_victory', 'multiplayer_win']);
  assert.deepEqual(r2, ['first_victory', 'multiplayer_win']);
  assert.equal(upsertCalls.length, 2);
  assert.deepEqual(upsertCalls[0].opts, { onConflict: 'user_id,achievement_id', ignoreDuplicates: true });

  // DB failure returns empty array cleanly without throwing
  const failingService = {
    from() {
      return {
        select() { return this; },
        in() { return this; },
        eq: async () => ({ data: null, error: { message: 'db down' } })
      };
    }
  };
  const rFail = await unlockEligibleAchievements(failingService, { userId: 'u-1', codes: ['first_victory'] });
  assert.deepEqual(rFail, []);
});
