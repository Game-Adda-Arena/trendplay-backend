import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DAILY_BANK,
  DAILY_GAME_SLUGS,
  computePuzzleNumber,
  getIstDateOffset,
  getRotatingDailyPuzzle,
  validateBankEntry
} from '../src/lib/daily-bank.js';
import { evaluateDailySubmission } from '../src/lib/game-validators.js';
import { renderTrendPlayEmailHtml, sendTransactionalEmail } from '../src/lib/email.js';

test('DAILY_BANK covers all 11 daily-wired games with valid entries and zero answer leakage', () => {
  assert.equal(DAILY_GAME_SLUGS.length, 11);

  for (const slug of DAILY_GAME_SLUGS) {
    const entries = DAILY_BANK[slug];
    assert.ok(Array.isArray(entries) && entries.length >= 3, `${slug} should have >= 3 rotating puzzles`);

    for (const entry of entries) {
      assert.equal(validateBankEntry(slug, entry), true, `${slug} failed validateBankEntry`);
      assert.equal('answer' in entry.public_payload, false, `${slug} leaked answer in public_payload`);
      assert.equal('solution' in entry.public_payload, false, `${slug} leaked solution in public_payload`);

      if (slug === 'connections') {
        assert.equal(entry.public_payload.tiles.length, 16);
        for (const group of entry.solution_payload.groups) {
          const ev = evaluateDailySubmission('connections', group.items, entry.solution_payload);
          assert.equal(ev.isCorrect, true);
        }
      } else if (slug === 'word-ladder') {
        const path = entry.solution_payload.samplePath;
        for (let i = 1; i < path.length; i++) {
          const ev = evaluateDailySubmission('word-ladder', path[i], entry.solution_payload, { prevWord: path[i - 1] });
          assert.equal(ev.word, path[i]);
          if (i === path.length - 1) assert.equal(ev.isCorrect, true);
        }
      } else if (slug === 'sudoku-mini') {
        const ev = evaluateDailySubmission('sudoku-mini', entry.solution_payload.solution, entry.solution_payload);
        assert.equal(ev.isCorrect, true);
      } else {
        const ev = evaluateDailySubmission(slug, entry.solution_payload.answer, entry.solution_payload);
        assert.equal(ev.isCorrect, true, `${slug} failed evaluateDailySubmission`);
      }
    }
  }
});

test('getIstDateOffset and getRotatingDailyPuzzle rotate deterministically in IST', () => {
  assert.equal(getIstDateOffset('2026-12-19', 1), '2026-12-20');
  assert.equal(computePuzzleNumber('2026-12-01'), 1);
  assert.equal(computePuzzleNumber('2026-12-19'), 19);

  const p1 = getRotatingDailyPuzzle('shabd-guess', '2026-12-19');
  const p2 = getRotatingDailyPuzzle('shabd-guess', '2026-12-20');
  assert.ok(p1 && p2);
  assert.notEqual(p1.solution_payload.answer, p2.solution_payload.answer);
  assert.equal(p1.solution_hash.length, 64);
});

test('renderTrendPlayEmailHtml escapes HTML and sendTransactionalEmail fails safely without API key', async () => {
  const html = renderTrendPlayEmailHtml({
    preheader: 'Test',
    heading: 'Hello <script>alert(1)</script>',
    bodyLines: ['Line 1 & more']
  });
  assert.equal(html.includes('<script>'), false);
  assert.equal(html.includes('&lt;script&gt;'), true);
  assert.equal(html.includes('trendplay-logo.png'), true);
  assert.equal(html.includes('alt="TRENDPLAY"'), true);

  const prev = process.env.RESEND_API_KEY;
  delete process.env.RESEND_API_KEY;
  try {
    const res = await sendTransactionalEmail({
      to: 'gamepuzzleadda@gmail.com',
      subject: 'Test',
      html
    });
    assert.equal(res.ok, false);
    assert.equal(res.code, 'EMAIL_UNCONFIGURED');
  } finally {
    if (prev !== undefined) process.env.RESEND_API_KEY = prev;
  }
});
