import test from 'node:test';
import assert from 'node:assert/strict';
import { DAILY_BANK, DAILY_GAME_SLUGS, validateBankEntry } from '../src/lib/daily-bank.js';
import { evaluateWordGuess, SHABD_MAX_ATTEMPTS } from '../src/lib/game-validators.js';

test('Phase 6: all 11 daily banks have >= 60 entries and pass strict validateBankEntry', () => {
  assert.equal(DAILY_GAME_SLUGS.length, 11);
  for (const slug of DAILY_GAME_SLUGS) {
    assert.ok(DAILY_BANK[slug].length >= 60, `${slug} should have >= 60 entries`);
    for (const entry of DAILY_BANK[slug]) {
      assert.equal(validateBankEntry(slug, entry), true, `${slug} entry failed validateBankEntry`);
    }
  }
});

test('Phase 6: validateBankEntry rejects broken sudoku, wrong word-ladder par, spoily hints, and Niger flag option', () => {
  assert.equal(
    validateBankEntry('sudoku-mini', {
      public_payload: { size: 4, given: [1, 0, 0, 4, 0, 4, 1, 0, 0, 1, 4, 0, 4, 0, 0, 1] },
      solution_payload: { solution: [1, 2, 3, 4, 3, 4, 1, 2, 2, 1, 4, 3, 4, 3, 2, 1] }
    }),
    false
  );
  assert.equal(
    validateBankEntry('word-ladder', {
      public_payload: { start: 'DARK', target: 'DAWN', par: 3, hint: 'DARK -> DARN -> DAWN' },
      solution_payload: { start: 'DARK', answer: 'DAWN', samplePath: ['DARK', 'DARN', 'DAWN'] }
    }),
    false
  );
  assert.equal(
    validateBankEntry('flag-guess', {
      public_payload: { options: ['India', 'Ireland', 'Italy', 'Niger'] },
      solution_payload: { answer: 'India' }
    }),
    false
  );
});

test('Phase 6: Shabd Guess rejects non-words and uses SHABD_MAX_ATTEMPTS=5', () => {
  assert.equal(SHABD_MAX_ATTEMPTS, 5);
  assert.throws(() => evaluateWordGuess('ZZZZZ', 'FLAME'), /Not in word list/);
  assert.throws(() => evaluateWordGuess('QQQXX', 'FLAME'), /Not in word list/);
  const ok = evaluateWordGuess('SHABD', 'FLAME');
  assert.equal(ok.marks.length, 5);
});
