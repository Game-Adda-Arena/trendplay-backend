import test from 'node:test';
import assert from 'node:assert/strict';
import { getIstDateString, getPreviousDateString } from '../src/lib/ist.js';
import { evaluateWordGuess, evaluateLockCode, computeDailyScore, capScoreForGame } from '../src/lib/game-validators.js';
import { sanitizeMeta } from '../src/lib/logger.js';
import { checkRateLimit } from '../src/lib/rate-limit.js';

test('IST date conversion respects Asia/Kolkata UTC+5:30 boundary', () => {
  // 2026-12-18T19:00:00Z is 2026-12-19 00:30:00 IST
  const lateUtc = new Date('2026-12-18T19:00:00Z');
  assert.equal(getIstDateString(lateUtc), '2026-12-19');
  assert.equal(getPreviousDateString('2026-12-19'), '2026-12-18');
});

test('evaluateWordGuess handles duplicate letters correctly', () => {
  const res = evaluateWordGuess('ALLEY', 'APPLE');
  assert.equal(res.isCorrect, false);
  assert.deepEqual(res.marks, ['correct', 'present', 'absent', 'present', 'absent']);
  const exact = evaluateWordGuess('APPLE', 'APPLE');
  assert.equal(exact.isCorrect, true);
  assert.deepEqual(exact.marks, ['correct', 'correct', 'correct', 'correct', 'correct']);
});

test('evaluateLockCode counts exact and present digits accurately', () => {
  const res = evaluateLockCode('1243', '1234');
  assert.equal(res.exact, 2);
  assert.equal(res.present, 2);
  assert.equal(res.isCorrect, false);
  const win = evaluateLockCode('7059', '7059');
  assert.equal(win.isCorrect, true);
});

test('computeDailyScore and capScoreForGame bound scores safely', () => {
  assert.equal(computeDailyScore({ won: false, attemptsUsed: 6 }), 0);
  const score = computeDailyScore({ won: true, attemptsUsed: 1, maxAttempts: 6, durationMs: 10000 });
  assert.ok(score > 300 && score <= 2000);
  assert.equal(capScoreForGame('shabd-guess', 999999), 2000);
  assert.equal(capScoreForGame('reaction-speed', -50), 0);
});

test('sanitizeMeta redacts secrets and tokens', () => {
  const out = sanitizeMeta({ authorization: 'Bearer secret', userId: 'u1', api_key: 'abc' });
  assert.equal(out.authorization, '[REDACTED]');
  assert.equal(out.api_key, '[REDACTED]');
  assert.equal(out.userId, 'u1');
});

test('checkRateLimit enforces window cap', () => {
  const key = 'test-key-' + Date.now();
  assert.equal(checkRateLimit(key, { limit: 2, windowMs: 5000 }).allowed, true);
  assert.equal(checkRateLimit(key, { limit: 2, windowMs: 5000 }).allowed, true);
  assert.equal(checkRateLimit(key, { limit: 2, windowMs: 5000 }).allowed, false);
});
