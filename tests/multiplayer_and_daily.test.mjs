import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidEquation,
  evaluateEquationGuess,
  evaluateConnectionsGroup,
  evaluateSudokuMiniBoard,
  evaluateWordLadderStep,
  evaluateMultiplayerMove,
  evaluateDailySubmission
} from '../src/lib/game-validators.js';
import { buildRoundChallenge, generateRoomCode } from '../src/lib/multiplayer.js';
import {
  matchmakingEnterSchema,
  readyToggleSchema,
  kickPlayerSchema,
  dailyAttemptSchema
} from '../src/lib/validation.js';

test('Number Wordle safe equation evaluator accepts valid math and rejects invalid/injection', () => {
  assert.equal(isValidEquation('12+34=46'), true);
  assert.equal(isValidEquation('6*7+3=45'), true);
  assert.equal(isValidEquation('12+34=99'), false);
  assert.equal(isValidEquation('alert(1)'), false);
  assert.equal(isValidEquation('1+1=2;x='), false);

  const hit = evaluateEquationGuess('12+34=46', '12+34=46');
  assert.equal(hit.isCorrect, true);
  assert.deepEqual(hit.marks, ['correct', 'correct', 'correct', 'correct', 'correct', 'correct', 'correct', 'correct']);

  const partial = evaluateDailySubmission('number-wordle', '10+36=46', { answer: '12+34=46' });
  assert.equal(partial.isCorrect, false);
  assert.equal(partial.marks[0], 'correct');
  assert.equal(partial.marks[2], 'correct');
  assert.equal(partial.marks[5], 'correct');
  assert.throws(() => evaluateEquationGuess('12+34=99', '12+34=46'));
});

test('Connections group evaluator detects exact match and one-away without leaking names', () => {
  const solution = {
    groups: [
      { name: 'Card Suits', color: '#7CF7C4', items: ['HEART', 'SPADE', 'CLUB', 'DIAMOND'] },
      { name: 'Planets', color: '#60A5FA', items: ['MARS', 'VENUS', 'SATURN', 'JUPITER'] }
    ]
  };
  const win = evaluateConnectionsGroup(['HEART', 'SPADE', 'CLUB', 'DIAMOND'], solution);
  assert.equal(win.isCorrect, true);
  assert.equal(win.groupName, 'Card Suits');

  const miss = evaluateConnectionsGroup(['HEART', 'SPADE', 'CLUB', 'MARS'], solution);
  assert.equal(miss.isCorrect, false);
  assert.equal(miss.oneAway, true);
  assert.equal(miss.groupName, undefined);
});

test('Sudoku Mini and Word Ladder evaluators enforce strict game rules', () => {
  const sol = { solution: [1, 2, 3, 4, 3, 4, 1, 2, 2, 1, 4, 3, 4, 3, 2, 1] };
  assert.equal(evaluateSudokuMiniBoard(sol.solution, sol).isCorrect, true);
  assert.equal(evaluateSudokuMiniBoard([2, 2, 3, 4, 3, 4, 1, 2, 2, 1, 4, 3, 4, 3, 2, 1], sol).mismatches, 1);

  assert.equal(evaluateWordLadderStep('COLD', 'CORD', 'WARM').isCorrect, false);
  assert.equal(evaluateWordLadderStep('WARD', 'WARM', 'WARM').isCorrect, true);
  assert.throws(() => evaluateWordLadderStep('COLD', 'WARM', 'WARM'));
  assert.throws(() => evaluateWordLadderStep('COLD', 'CXLD', 'WARM'));
});

test('Reaction Speed server-anchored timing rejects premature taps and clamps spoofed claims', () => {
  const flashAtMs = 10000;
  // Premature tap 500ms before flash
  assert.throws(() =>
    evaluateMultiplayerMove('reaction-speed', { reactionMs: 200 }, {}, { flashAtMs, serverNowMs: 9500 })
  );
  // Client claims 90ms when server received tap 2000ms after flash -> clamped upward to 1400ms
  const spoof = evaluateMultiplayerMove('reaction-speed', { reactionMs: 90 }, {}, { flashAtMs, serverNowMs: 12000 });
  assert.equal(spoof.evaluation.reactionMs, 1400);
  assert.equal(spoof.evaluation.serverAnchored, true);
  assert.ok(spoof.scoreDelta < 200);
  // Fair tap within latency grace keeps genuine time
  const fair = evaluateMultiplayerMove('reaction-speed', { reactionMs: 220 }, {}, { flashAtMs, serverNowMs: 10350 });
  assert.equal(fair.evaluation.reactionMs, 220);
});

test('evaluateMultiplayerMove validates moves, awards server scores, and blocks spoofed taps', () => {
  const wordHit = evaluateMultiplayerMove('shabd-guess', { guess: 'ARENA' }, { answer: 'ARENA' });
  assert.equal(wordHit.roundWon, true);
  assert.equal(wordHit.scoreDelta, 500);

  const lockHit = evaluateMultiplayerMove('lock-code', { guess: '1234' }, { answer: '1234' });
  assert.equal(lockHit.roundWon, true);
  assert.equal(lockHit.scoreDelta, 500);

  const reactOk = evaluateMultiplayerMove('reaction-speed', { reactionMs: 210 }, {});
  assert.equal(reactOk.isValid, true);
  assert.ok(reactOk.scoreDelta > 300);
  assert.throws(() => evaluateMultiplayerMove('reaction-speed', { reactionMs: 25 }, {}));
  assert.throws(() => evaluateMultiplayerMove('would-you-rather', { guess: 'a' }, {}));
});

test('buildRoundChallenge never leaks solution inside public prompt payload', () => {
  for (const slug of ['shabd-guess', 'lock-code', 'emoji-film', 'flag-guess', 'reaction-speed']) {
    const ch = buildRoundChallenge(slug, 1);
    assert.ok(ch.prompt);
    assert.equal(Object.prototype.hasOwnProperty.call(ch.prompt, 'answer'), false);
  }
  assert.match(generateRoomCode(), /^[A-Z0-9]{6}$/);
});

test('new multiplayer & structured daily Zod schemas enforce safe shapes', () => {
  assert.equal(matchmakingEnterSchema.safeParse({ gameSlug: 'shabd-guess', maxPlayers: 2, totalRounds: 3 }).success, true);
  assert.equal(matchmakingEnterSchema.safeParse({ gameSlug: 'shabd-guess', maxPlayers: 9 }).success, false);
  assert.equal(readyToggleSchema.safeParse({ isReady: true }).success, true);
  assert.equal(kickPlayerSchema.safeParse({ targetUserId: 'not-a-uuid' }).success, false);
  assert.equal(dailyAttemptSchema.safeParse({ guess: ['HEART', 'SPADE', 'CLUB', 'DIAMOND'] }).success, true);
  assert.equal(dailyAttemptSchema.safeParse({ guess: [1, 2, 3, 4] }).success, true);
});
