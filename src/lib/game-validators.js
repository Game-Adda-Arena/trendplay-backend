/**
 * Server-side deterministic evaluators for daily & competitive game logic.
 * Clients NEVER receive raw solution strings before completion.
 */

export function evaluateWordGuess(guessRaw, targetRaw) {
  const guess = String(guessRaw || '').trim().toUpperCase();
  const target = String(targetRaw || '').trim().toUpperCase();
  if (guess.length !== target.length || !/^[A-Z]+$/.test(guess)) {
    throw new Error(`Guess must be exactly ${target.length} letters`);
  }

  const len = target.length;
  const marks = new Array(len).fill('absent');
  const remaining = {};

  for (let i = 0; i < len; i++) {
    if (guess[i] === target[i]) {
      marks[i] = 'correct';
    } else {
      remaining[target[i]] = (remaining[target[i]] || 0) + 1;
    }
  }

  for (let i = 0; i < len; i++) {
    if (marks[i] === 'correct') continue;
    const ch = guess[i];
    if (remaining[ch] > 0) {
      marks[i] = 'present';
      remaining[ch] -= 1;
    }
  }

  return {
    marks,
    isCorrect: guess === target
  };
}

export function evaluateLockCode(guessRaw, secretRaw) {
  const guess = String(guessRaw || '').trim();
  const secret = String(secretRaw || '').trim();
  if (!/^\d{4}$/.test(guess)) {
    throw new Error('Lock code must be exactly 4 digits');
  }
  let exact = 0;
  let present = 0;
  const sCounts = {};
  const gCounts = {};

  for (let i = 0; i < 4; i++) {
    if (guess[i] === secret[i]) {
      exact += 1;
    } else {
      sCounts[secret[i]] = (sCounts[secret[i]] || 0) + 1;
      gCounts[guess[i]] = (gCounts[guess[i]] || 0) + 1;
    }
  }
  for (const digit of Object.keys(gCounts)) {
    if (sCounts[digit]) {
      present += Math.min(gCounts[digit], sCounts[digit]);
    }
  }
  return { exact, present, isCorrect: exact === 4 };
}

export function computeDailyScore({ won, attemptsUsed, maxAttempts = 6, durationMs = 60000 }) {
  if (!won) return 0;
  const attemptBonus = Math.max(0, maxAttempts - attemptsUsed) * 150;
  const speedBonus = Math.max(0, 200 - Math.floor(durationMs / 2000));
  return Math.min(2000, 300 + attemptBonus + speedBonus);
}

/**
 * Sanity caps prevent impossible client-claimed scores in practice/non-turn modes.
 * Competitive daily scores are computed server-side from puzzle evaluations.
 */
const MAX_SCORE_BY_GAME = {
  'shabd-guess': 2000,
  connections: 2000,
  'word-ladder': 2000,
  'lock-code': 2000,
  'sudoku-mini': 2000,
  'number-wordle': 2000,
  'emoji-film': 1500,
  'film-link': 1500,
  'dialogue-guess': 1500,
  'song-guess': 1500,
  'flag-guess': 5000,
  'country-guess': 2000,
  'higher-or-lower': 10000,
  'memory-match': 2000,
  'reaction-speed': 1000,
  'would-you-rather': 500
};

export function capScoreForGame(gameSlug, claimedScore) {
  const cap = MAX_SCORE_BY_GAME[gameSlug] ?? 1000;
  return Math.min(Math.max(0, Math.floor(claimedScore)), cap);
}

export function evaluateDailySubmission(gameSlug, guess, solutionPayload) {
  if (gameSlug === 'shabd-guess' || gameSlug === 'number-wordle') {
    return evaluateWordGuess(guess, solutionPayload.answer);
  }
  if (gameSlug === 'lock-code') {
    return evaluateLockCode(guess, solutionPayload.answer);
  }
  const normalizedGuess = String(guess || '').trim().toLowerCase();
  const normalizedAnswer = String(solutionPayload.answer || '').trim().toLowerCase();
  const accepted = Array.isArray(solutionPayload.aliases)
    ? [normalizedAnswer, ...solutionPayload.aliases.map((a) => String(a).toLowerCase())]
    : [normalizedAnswer];
  return {
    isCorrect: accepted.includes(normalizedGuess)
  };
}
