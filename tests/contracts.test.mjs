import test from 'node:test';
import assert from 'node:assert/strict';
import {
  slugSchema,
  roomCodeSchema,
  profileUpdateSchema,
  dailyAttemptSchema,
  resultSubmitSchema,
  adminPuzzleCreateSchema,
  moveSchema
} from '../src/lib/validation.js';
import { evaluateDailySubmission } from '../src/lib/game-validators.js';
import { getCorsHeaders } from '../src/lib/http.js';

test('slugSchema rejects path traversal and uppercase characters', () => {
  assert.equal(slugSchema.safeParse('shabd-guess').success, true);
  assert.equal(slugSchema.safeParse('../admin').success, false);
  assert.equal(slugSchema.safeParse('SHABD').success, false);
  assert.equal(slugSchema.safeParse('a').success, false);
});

test('roomCodeSchema normalizes valid 6-char codes and rejects invalid input', () => {
  const ok = roomCodeSchema.safeParse('ab12cd');
  assert.equal(ok.success, true);
  assert.equal(ok.data, 'AB12CD');
  assert.equal(roomCodeSchema.safeParse('ABCDE').success, false);
  assert.equal(roomCodeSchema.safeParse('AB-12C').success, false);
});

test('profileUpdateSchema strips unexpected privilege escalation fields', () => {
  const parsed = profileUpdateSchema.safeParse({
    display_name: 'Vikram',
    is_guest: false,
    role: 'super_admin'
  });
  assert.equal(parsed.success, true);
  assert.deepEqual(Object.keys(parsed.data), ['display_name']);
});

test('dailyAttemptSchema and resultSubmitSchema enforce strict bounds', () => {
  assert.equal(dailyAttemptSchema.safeParse({ guess: 'ARENA' }).success, true);
  assert.equal(dailyAttemptSchema.safeParse({ guess: '' }).success, false);
  assert.equal(resultSubmitSchema.safeParse({ gameSlug: 'lock-code', won: true, score: 500000 }).success, false);
  assert.equal(resultSubmitSchema.safeParse({ gameSlug: 'lock-code', won: true, score: 850 }).success, true);
});

test('adminPuzzleCreateSchema and moveSchema validate admin & multiplayer contracts', () => {
  const puzzle = adminPuzzleCreateSchema.safeParse({
    gameSlug: 'shabd-guess',
    puzzleDate: '2026-12-19',
    difficulty: 'standard',
    publicPayload: { hint: 'Classic arena word' },
    solutionPayload: { answer: 'ARENA' },
    isPublished: true
  });
  assert.equal(puzzle.success, true);
  assert.equal(
    adminPuzzleCreateSchema.safeParse({ gameSlug: 'shabd-guess', puzzleDate: '19-12-2026', publicPayload: {}, solutionPayload: {} }).success,
    false
  );
  assert.equal(
    moveSchema.safeParse({ roundNumber: 1, seqNumber: 1, move: { guess: 'ARENA' } }).success,
    true
  );
  assert.equal(
    moveSchema.safeParse({ roundNumber: 0, seqNumber: 1, move: {} }).success,
    false
  );
});

test('evaluateDailySubmission supports alias matching for trivia/movie games', () => {
  const hit = evaluateDailySubmission('emoji-film', '3 idiots', { answer: '3 Idiots', aliases: ['Three Idiots'] });
  assert.equal(hit.isCorrect, true);
  const alias = evaluateDailySubmission('emoji-film', 'three idiots', { answer: '3 Idiots', aliases: ['Three Idiots'] });
  assert.equal(alias.isCorrect, true);
  const miss = evaluateDailySubmission('emoji-film', 'Sholay', { answer: '3 Idiots' });
  assert.equal(miss.isCorrect, false);
});

test('getCorsHeaders only reflects allowlisted origins (never wildcard with credentials)', () => {
  const reqAllowed = { headers: new Headers({ origin: 'http://localhost:3000' }) };
  const h1 = getCorsHeaders(reqAllowed);
  assert.equal(h1['Access-Control-Allow-Origin'], 'http://localhost:3000');
  assert.equal(h1['Access-Control-Allow-Credentials'], 'true');

  const reqBlocked = { headers: new Headers({ origin: 'https://evil.example' }) };
  const h2 = getCorsHeaders(reqBlocked);
  assert.equal(h2['Access-Control-Allow-Origin'], undefined);
});
