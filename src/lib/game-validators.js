import { isValidDictionaryWord } from './word-dictionary.js';
import { isValidFiveLetterWord } from './five-letter-dictionary.js';

export const SHABD_MAX_ATTEMPTS = 5;

/**
 * Server-side deterministic evaluators for daily & competitive game logic.
 * Clients NEVER receive raw solution strings before completion.
 * Zero eval() / Function() usage anywhere.
 */

export function evaluateWordGuess(guessRaw, targetRaw, { allowFallback = false } = {}) {
  const guess = String(guessRaw || '').trim().toUpperCase();
  const target = String(targetRaw || '').trim().toUpperCase();
  if (guess.length !== target.length || !/^[A-Z]+$/.test(guess)) {
    throw new Error(`Guess must be exactly ${target.length} letters`);
  }
  if (target.length === 5 && !allowFallback && !isValidFiveLetterWord(guess)) {
    throw new Error('Not in word list');
  }

  return {
    marks: computeTileMarks(guess, target),
    isCorrect: guess === target
  };
}

export function computeTileMarks(guess, target) {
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

  return marks;
}

/**
 * Safe arithmetic expression parser & validator for Number Wordle.
 * Supports non-negative integers with +, -, * and exact '=' comparison.
 */
export function evaluateSafeArithmetic(expr) {
  if (!/^[0-9+\-*]+$/.test(expr)) return null;
  const tokens = expr.match(/(\d+|[+\-*])/g);
  if (!tokens || tokens.length < 3 || tokens.join('') !== expr) return null;
  if (!/^\d+$/.test(tokens[0]) || !/^\d+$/.test(tokens[tokens.length - 1])) return null;

  // First pass: resolve *
  const nums = [Number(tokens[0])];
  const ops = [];
  for (let i = 1; i < tokens.length; i += 2) {
    const op = tokens[i];
    const rhsRaw = tokens[i + 1];
    if (!op || !rhsRaw || !/^\d+$/.test(rhsRaw)) return null;
    const rhs = Number(rhsRaw);
    if (!Number.isSafeInteger(rhs)) return null;
    if (op === '*') {
      const prod = nums[nums.length - 1] * rhs;
      if (!Number.isSafeInteger(prod)) return null;
      nums[nums.length - 1] = prod;
    } else if (op === '+' || op === '-') {
      ops.push(op);
      nums.push(rhs);
    } else {
      return null;
    }
  }

  let acc = nums[0];
  for (let i = 0; i < ops.length; i++) {
    acc = ops[i] === '+' ? acc + nums[i + 1] : acc - nums[i + 1];
    if (!Number.isSafeInteger(acc)) return null;
  }
  return acc;
}

export function isValidEquation(eqRaw, expectedLen = 8) {
  const eq = String(eqRaw || '').replace(/\s+/g, '');
  if (eq.length !== expectedLen || !/^[0-9+\-*=]+$/.test(eq)) return false;
  const parts = eq.split('=');
  if (parts.length !== 2 || !/^\d+$/.test(parts[1])) return false;
  const rhs = Number(parts[1]);
  if (!Number.isSafeInteger(rhs)) return false;
  const lhs = evaluateSafeArithmetic(parts[0]);
  return lhs !== null && lhs === rhs;
}

export function evaluateEquationGuess(guessRaw, targetRaw) {
  const guess = String(guessRaw || '').replace(/\s+/g, '');
  const target = String(targetRaw || '').replace(/\s+/g, '');
  if (!isValidEquation(guess, target.length)) {
    throw new Error(`Guess must be a mathematically valid ${target.length}-character equation`);
  }
  return {
    marks: computeTileMarks(guess, target),
    isCorrect: guess === target
  };
}

export function evaluateLockCode(guessRaw, secretRaw) {
  const guess = String(guessRaw || '').trim();
  const secret = String(secretRaw || '').trim();
  const len = secret.length === 3 ? 3 : 4;
  if (!new RegExp(`^\\d{${len}}$`).test(guess)) {
    throw new Error(`Lock code must be exactly ${len} digits`);
  }
  let exact = 0;
  let present = 0;
  const sCounts = {};
  const gCounts = {};

  for (let i = 0; i < len; i++) {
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
  return { exact, present, marks: computeTileMarks(guess, secret), isCorrect: exact === 4 };
}

export function evaluateConnectionsGroup(guessRaw, solutionPayload) {
  const items = Array.isArray(guessRaw)
    ? guessRaw.map((x) => String(x).trim().toUpperCase())
    : String(guessRaw || '').split(',').map((x) => x.trim().toUpperCase()).filter(Boolean);

  if (items.length !== 4 || new Set(items).size !== 4) {
    throw new Error('Connections submission must contain 4 distinct tiles');
  }

  const groups = Array.isArray(solutionPayload?.groups) ? solutionPayload.groups : [];
  for (const group of groups) {
    const normalized = (group.items || []).map((x) => String(x).trim().toUpperCase());
    if (items.every((w) => normalized.includes(w))) {
      return {
        isCorrect: true,
        groupName: group.name,
        color: group.color || '#FF2EA6',
        items: normalized
      };
    }
  }

  // Helpful "one away" feedback without leaking group name or answer
  const oneAway = groups.some((group) => {
    const normalized = (group.items || []).map((x) => String(x).trim().toUpperCase());
    return items.filter((w) => normalized.includes(w)).length === 3;
  });

  return { isCorrect: false, oneAway };
}

export function evaluateSudokuMiniBoard(guessRaw, solutionPayload) {
  const board = Array.isArray(guessRaw)
    ? guessRaw.map((n) => Number(n))
    : String(guessRaw || '').replace(/\s+/g, '').split('').map((n) => Number(n));

  const target = Array.isArray(solutionPayload?.solution)
    ? solutionPayload.solution.map((n) => Number(n))
    : [];

  if (board.length !== 16 || target.length !== 16 || board.some((n) => !(n >= 1 && n <= 4))) {
    throw new Error('Sudoku Mini submission must be 16 digits between 1 and 4');
  }

  let mismatches = 0;
  for (let i = 0; i < 16; i++) {
    if (board[i] !== target[i]) mismatches += 1;
  }

  return {
    isCorrect: mismatches === 0,
    mismatches
  };
}

export function evaluateWordLadderStep(prevWordRaw, nextWordRaw, targetWordRaw) {
  const prev = String(prevWordRaw || '').trim().toUpperCase();
  const next = String(nextWordRaw || '').trim().toUpperCase();
  const target = String(targetWordRaw || '').trim().toUpperCase();

  if (next.length !== target.length || !/^[A-Z]+$/.test(next)) {
    throw new Error(`Word must be exactly ${target.length} letters`);
  }
  if (target.length === 4 && !isValidDictionaryWord(next)) {
    throw new Error(`${next} is not a recognized dictionary word`);
  }
  let diff = 0;
  for (let i = 0; i < target.length; i++) {
    if (prev[i] !== next[i]) diff += 1;
  }
  if (diff !== 1) {
    throw new Error(`Change exactly one letter from ${prev}`);
  }
  return {
    word: next,
    isCorrect: next === target
  };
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

export function evaluateDailySubmission(gameSlug, guess, solutionPayload, context = {}) {
  if (gameSlug === 'shabd-guess') {
    return evaluateWordGuess(guess, solutionPayload.answer);
  }
  if (gameSlug === 'number-wordle') {
    return evaluateEquationGuess(guess, solutionPayload.answer);
  }
  if (gameSlug === 'lock-code') {
    return evaluateLockCode(guess, solutionPayload.answer);
  }
  if (gameSlug === 'connections') {
    return evaluateConnectionsGroup(guess, solutionPayload);
  }
  if (gameSlug === 'sudoku-mini') {
    return evaluateSudokuMiniBoard(guess, solutionPayload);
  }
  if (gameSlug === 'word-ladder') {
    const prev = context.prevWord || solutionPayload.start;
    return evaluateWordLadderStep(prev, guess, solutionPayload.answer);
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

/**
 * Games genuinely suited for authoritative real-time multiplayer matches.
 * Evaluates a player's submitted move against the server-side round secret.
 */
export const MULTIPLAYER_SUPPORTED_SLUGS = new Set([
  'shabd-guess',
  'lock-code',
  'word-blanks',
  'emoji-film',
  'flag-guess',
  'reaction-speed'
]);

export function evaluateMultiplayerMove(gameSlug, movePayload, roundSolution, context = {}) {
  if (!MULTIPLAYER_SUPPORTED_SLUGS.has(gameSlug)) {
    throw new Error(`Game ${gameSlug} does not support live multiplayer`);
  }

  if (gameSlug === 'shabd-guess') {
    const ev = evaluateWordGuess(movePayload.guess, roundSolution.answer, { allowFallback: Boolean(context.allowFallbackWord) });
    return {
      isValid: true,
      evaluation: ev,
      scoreDelta: ev.isCorrect ? 500 : ev.marks.filter((m) => m === 'correct').length * 25,
      roundWon: ev.isCorrect
    };
  }

  if (gameSlug === 'lock-code') {
    const ev = evaluateLockCode(movePayload.guess, roundSolution.answer);
    return {
      isValid: true,
      evaluation: ev,
      scoreDelta: ev.isCorrect ? 500 : ev.exact * 40 + ev.present * 15,
      roundWon: ev.isCorrect
    };
  }

  if (gameSlug === 'reaction-speed') {
    const claimedMs = Number(movePayload.reactionMs);
    if (!Number.isFinite(claimedMs) || claimedMs < 80 || claimedMs > 5000) {
      throw new Error('Reaction time must be between 80 ms and 5000 ms');
    }

    // Server-anchored timing check prevents premature taps & fabricated fast scores.
    // Browser RTT adds ~20–250 ms; we allow reasonable network grace while blocking blatant spoofing.
    const serverNow = context.serverNowMs ?? Date.now();
    const flashAtMs = context.flashAtMs ?? null;
    let verifiedMs = Math.round(claimedMs);

    if (flashAtMs !== null) {
      const serverElapsed = serverNow - flashAtMs;
      if (serverElapsed < -150) {
        throw new Error('Premature tap detected before Game Lime flash');
      }
      // If a client reports a time vastly lower than server arrival elapsed time, clamp upward
      const floorMs = Math.max(80, Math.round(serverElapsed - 600));
      if (verifiedMs < floorMs) {
        verifiedMs = Math.min(5000, floorMs);
      }
    }

    const scoreDelta = Math.max(50, Math.round(500 - Math.max(0, verifiedMs - 150) * 0.8));
    return {
      isValid: true,
      evaluation: { reactionMs: verifiedMs, serverAnchored: flashAtMs !== null },
      scoreDelta,
      roundWon: false
    };
  }

  // Trivia / Flag / Emoji Film buzzer style
  const ev = evaluateDailySubmission(gameSlug, movePayload.guess, roundSolution);
  return {
    isValid: true,
    evaluation: ev,
    scoreDelta: ev.isCorrect ? 300 : 0,
    roundWon: ev.isCorrect
  };
}
