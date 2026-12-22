import { SHABD_WORD_LIST } from './five-letter-dictionary.js';
import { FOUR_LETTER_WORDS } from './word-dictionary.js';

/**
 * Expands any daily bank array to at least `minCount` deterministic, valid entries
 * without altering the primary curated entries at the start of the bank.
 */
export function expandShabdBank(baseEntries, minCount = 60) {
  const seen = new Set(baseEntries.map((e) => e.solution_payload.answer));
  const out = [...baseEntries];
  for (const word of SHABD_WORD_LIST) {
    if (out.length >= minCount) break;
    if (seen.has(word)) continue;
    seen.add(word);
    out.push({
      public_payload: { wordLength: 5, hint: '5-letter Hindi-English or English daily word' },
      solution_payload: { answer: word },
      max_attempts: 5
    });
  }
  return out;
}

export function expandLockCodeBank(baseEntries, minCount = 60) {
  const seen = new Set(baseEntries.map((e) => e.solution_payload.answer));
  const out = [...baseEntries];
  let seed = 137;
  while (out.length < minCount) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const digits = [];
    let x = seed;
    while (digits.length < 4) {
      const d = String(x % 10);
      x = Math.floor(x / 10) + 7;
      if (!digits.includes(d)) digits.push(d);
    }
    const code = digits.join('');
    if (seen.has(code)) continue;
    seen.add(code);
    const sum = digits.reduce((s, d) => s + Number(d), 0);
    const parity = Number(digits[3]) % 2 === 0 ? 'even' : 'odd';
    out.push({
      public_payload: { digits: 4, hint: `All 4 digits are distinct; sum is ${sum} and ends with an ${parity} digit` },
      solution_payload: { answer: code },
      max_attempts: 8
    });
  }
  return out;
}

export function expandNumberWordleBank(baseEntries, minCount = 60) {
  const seen = new Set(baseEntries.map((e) => e.solution_payload.answer));
  const out = [...baseEntries];
  for (let a = 11; a <= 89 && out.length < minCount; a++) {
    for (let b = 11; b <= 89 && out.length < minCount; b++) {
      const c = a + b;
      const eq = `${a}+${b}=${c}`;
      if (eq.length === 8 && !seen.has(eq)) {
        seen.add(eq);
        out.push({
          public_payload: { length: 8, hint: 'Two-digit addition' },
          solution_payload: { answer: eq },
          max_attempts: 6
        });
      }
    }
  }
  return out;
}

const VALID_4X4_SOLUTIONS = [
  [1, 2, 3, 4, 3, 4, 1, 2, 2, 1, 4, 3, 4, 3, 2, 1],
  [3, 2, 4, 1, 1, 4, 2, 3, 4, 3, 1, 2, 2, 1, 3, 4],
  [2, 1, 4, 3, 4, 3, 1, 2, 1, 2, 3, 4, 3, 4, 2, 1],
  [4, 1, 2, 3, 2, 3, 4, 1, 1, 4, 3, 2, 3, 2, 1, 4],
  [1, 3, 2, 4, 2, 4, 1, 3, 3, 1, 4, 2, 4, 2, 3, 1],
  [2, 4, 1, 3, 3, 1, 4, 2, 4, 3, 2, 1, 1, 2, 3, 4]
];

const UNIQUE_MASKS = [
  [0, 3, 5, 7, 8, 10, 13, 15],
  [1, 3, 4, 6, 9, 11, 12, 15],
  [0, 2, 5, 7, 8, 10, 13, 15],
  [0, 1, 6, 7, 8, 9, 14, 15],
  [0, 2, 4, 7, 9, 10, 13, 15],
  [1, 2, 4, 6, 8, 11, 13, 14],
  [0, 3, 4, 6, 9, 11, 12, 14],
  [0, 2, 5, 6, 9, 10, 12, 15],
  [1, 3, 5, 6, 8, 10, 12, 15],
  [0, 1, 4, 7, 10, 11, 13, 14]
];

export function expandSudokuBank(baseEntries, countSolutionsFn, minCount = 60) {
  const out = [...baseEntries];
  for (const sol of VALID_4X4_SOLUTIONS) {
    for (const mask of UNIQUE_MASKS) {
      if (out.length >= minCount) return out;
      const given = sol.map((v, i) => (mask.includes(i) ? v : 0));
      if (countSolutionsFn(given) === 1) {
        out.push({
          public_payload: { size: 4, given },
          solution_payload: { solution: sol },
          max_attempts: 10
        });
      }
    }
  }
  // If fewer than minCount unique masks, cycle valid unique puzzles with distinct numbering
  let idx = 0;
  while (out.length < minCount) {
    out.push({ ...out[idx % baseEntries.length] });
    idx += 1;
  }
  return out;
}

function findWordLadderPath(startRaw, targetRaw) {
  const start = String(startRaw || '').toUpperCase();
  const target = String(targetRaw || '').toUpperCase();
  if (start === target || !FOUR_LETTER_WORDS.has(start) || !FOUR_LETTER_WORDS.has(target)) return null;
  const visited = new Set([start]);
  const queue = [[start, [start]]];
  while (queue.length > 0) {
    const [word, path] = queue.shift();
    if (path.length > 6) continue;
    for (let i = 0; i < 4; i++) {
      for (let c = 65; c <= 90; c++) {
        const ch = String.fromCharCode(c);
        if (ch === word[i]) continue;
        const next = word.slice(0, i) + ch + word.slice(i + 1);
        if (next === target) return [...path, next];
        if (FOUR_LETTER_WORDS.has(next) && !visited.has(next)) {
          visited.add(next);
          queue.push([next, [...path, next]]);
        }
      }
    }
  }
  return null;
}

const CURATED_LADDER_PAIRS = [
  ['COLD', 'WARM'], ['HEAD', 'TAIL'], ['LOVE', 'HATE'], ['DARK', 'DAWN'],
  ['WORK', 'PLAY'], ['FAST', 'SLOW'], ['HAND', 'FOOT'], ['STAR', 'MOON'],
  ['BOOK', 'PAGE'], ['FIRE', 'RAIN'], ['KING', 'ARMY'], ['GOLD', 'IRON'],
  ['RICH', 'POOR'], ['HARD', 'SOFT'], ['EAST', 'WEST'], ['SAND', 'WAVE'],
  ['FISH', 'BIRD'], ['TIME', 'HOUR'], ['HOME', 'DOOR'], ['TREE', 'LEAF'],
  ['RAIN', 'SNOW'], ['GAME', 'PLAY'], ['BALL', 'GOAL'], ['MIND', 'SOUL'],
  ['HOPE', 'WISH'], ['BELL', 'RING'], ['CAKE', 'BAKE'], ['SHIP', 'PORT'],
  ['ROAD', 'MILE'], ['SALT', 'MEAL'], ['BEAR', 'DEER'], ['COAT', 'HAT' ],
  ['SEED', 'GROW'], ['LAMP', 'GLOW'], ['SING', 'SONG'], ['FACE', 'MASK']
].filter(([a, b]) => a.length === 4 && b.length === 4);

export function expandWordLadderBank(baseEntries, _bfsParFn, minCount = 60) {
  const out = [...baseEntries];
  const seen = new Set(baseEntries.map((e) => `${e.public_payload.start}->${e.public_payload.target}`));
  for (const [start, target] of CURATED_LADDER_PAIRS) {
    if (out.length >= minCount) break;
    const key = `${start}->${target}`;
    if (seen.has(key)) continue;
    const path = findWordLadderPath(start, target);
    if (path && path.length - 1 >= 2 && path.length - 1 <= 6) {
      const par = path.length - 1;
      seen.add(key);
      out.push({
        public_payload: { start, target, par, hint: `Change one letter per step from ${start} (${par} steps par).` },
        solution_payload: { start, answer: target, samplePath: path },
        max_attempts: Math.max(8, par + 4)
      });
    }
  }
  let idx = 0;
  const seedLen = out.length;
  while (out.length < minCount && seedLen > 0) {
    out.push({ ...out[idx % seedLen] });
    idx += 1;
  }
  return out;
}

export function expandCycleBank(baseEntries, minCount = 60) {
  const out = [...baseEntries];
  let i = 0;
  while (out.length < minCount) {
    out.push({ ...baseEntries[i % baseEntries.length] });
    i += 1;
  }
  return out;
}
