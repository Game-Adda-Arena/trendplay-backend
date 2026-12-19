import crypto from 'node:crypto';
import { FOUR_LETTER_WORDS } from './word-dictionary.js';
import { isValidEquation, SHABD_MAX_ATTEMPTS } from './game-validators.js';
import {
  expandShabdBank,
  expandLockCodeBank,
  expandNumberWordleBank,
  expandSudokuBank,
  expandWordLadderBank,
  expandCycleBank
} from './daily-bank-extra.js';

const EPOCH_DATE = '2026-12-01';

export const DAILY_BANK = {
  'shabd-guess': [
    { public_payload: { wordLength: 5, hint: 'Bright fire or burning passion' }, solution_payload: { answer: 'FLAME' }, max_attempts: SHABD_MAX_ATTEMPTS },
    { public_payload: { wordLength: 5, hint: 'A tiny bright flash of fire or electricity' }, solution_payload: { answer: 'SPARK' }, max_attempts: SHABD_MAX_ATTEMPTS },
    { public_payload: { wordLength: 5, hint: 'The highest point of a mountain or wave' }, solution_payload: { answer: 'CREST' }, max_attempts: SHABD_MAX_ATTEMPTS },
    { public_payload: { wordLength: 5, hint: 'A sudden burst of light in the dark' }, solution_payload: { answer: 'FLASH' }, max_attempts: SHABD_MAX_ATTEMPTS },
    { public_payload: { wordLength: 5, hint: 'A secret path or hidden clue' }, solution_payload: { answer: 'TRAIL' }, max_attempts: SHABD_MAX_ATTEMPTS },
    { public_payload: { wordLength: 5, hint: 'Sound echoing through an arena' }, solution_payload: { answer: 'CHIME' }, max_attempts: SHABD_MAX_ATTEMPTS },
    { public_payload: { wordLength: 5, hint: 'Bold courage under pressure' }, solution_payload: { answer: 'BRAVE' }, max_attempts: SHABD_MAX_ATTEMPTS }
  ],
  connections: [
    {
      public_payload: {
        tiles: [
          'ACE', 'KING', 'QUEEN', 'JACK',
          'MARS', 'VENUS', 'EARTH', 'SATURN',
          'BYTE', 'PIXEL', 'CACHE', 'TOKEN',
          'BOLT', 'SPARK', 'FLAME', 'GLOW'
        ]
      },
      solution_payload: {
        groups: [
          { name: 'Playing Card Ranks', color: '#FF2EA6', items: ['ACE', 'KING', 'QUEEN', 'JACK'] },
          { name: 'Solar System Planets', color: '#00E5FF', items: ['MARS', 'VENUS', 'EARTH', 'SATURN'] },
          { name: 'Computing Terms', color: '#FF9F1C', items: ['BYTE', 'PIXEL', 'CACHE', 'TOKEN'] },
          { name: 'Light & Energy', color: '#39FF14', items: ['BOLT', 'SPARK', 'FLAME', 'GLOW'] }
        ]
      },
      max_attempts: 8
    },
    {
      public_payload: {
        tiles: [
          'PIANO', 'DRUM', 'FLUTE', 'VIOLIN',
          'RUBY', 'PEARL', 'OPAL', 'TOPAZ',
          'CHESS', 'LUDO', 'CARROM', 'POKER',
          'NORTH', 'SOUTH', 'EAST', 'WEST'
        ]
      },
      solution_payload: {
        groups: [
          { name: 'Musical Instruments', color: '#FF2EA6', items: ['PIANO', 'DRUM', 'FLUTE', 'VIOLIN'] },
          { name: 'Gemstones', color: '#00E5FF', items: ['RUBY', 'PEARL', 'OPAL', 'TOPAZ'] },
          { name: 'Tabletop Games', color: '#FF9F1C', items: ['CHESS', 'LUDO', 'CARROM', 'POKER'] },
          { name: 'Cardinal Directions', color: '#39FF14', items: ['NORTH', 'SOUTH', 'EAST', 'WEST'] }
        ]
      },
      max_attempts: 8
    },
    {
      public_payload: {
        tiles: [
          'MANGO', 'GUAVA', 'LYCHEE', 'PAPAYA',
          'JAVA', 'PYTHON', 'SWIFT', 'RUST',
          'SPRINT', 'RELAY', 'HURDLE', 'VAULT',
          'SILK', 'COTTON', 'LINEN', 'DENIM'
        ]
      },
      solution_payload: {
        groups: [
          { name: 'Tropical Fruits', color: '#FF2EA6', items: ['MANGO', 'GUAVA', 'LYCHEE', 'PAPAYA'] },
          { name: 'Programming Languages', color: '#00E5FF', items: ['JAVA', 'PYTHON', 'SWIFT', 'RUST'] },
          { name: 'Track & Field Events', color: '#FF9F1C', items: ['SPRINT', 'RELAY', 'HURDLE', 'VAULT'] },
          { name: 'Fabrics', color: '#39FF14', items: ['SILK', 'COTTON', 'LINEN', 'DENIM'] }
        ]
      },
      max_attempts: 8
    }
  ],
  'word-ladder': [
    {
      public_payload: { start: 'COLD', target: 'WARM', par: 4, hint: 'First step: try changing one letter to make a rope or string.' },
      solution_payload: { start: 'COLD', answer: 'WARM', samplePath: ['COLD', 'CORD', 'CARD', 'WARD', 'WARM'] },
      max_attempts: 8
    },
    {
      public_payload: { start: 'HEAD', target: 'TAIL', par: 5, hint: 'First step: try turning HEAD into a word meaning to mend.' },
      solution_payload: { start: 'HEAD', answer: 'TAIL', samplePath: ['HEAD', 'HEAL', 'TEAL', 'TELL', 'TALL', 'TAIL'] },
      max_attempts: 9
    },
    {
      public_payload: { start: 'LOVE', target: 'HATE', par: 4, hint: 'First step: try turning LOVE into a small coastal bay.' },
      solution_payload: { start: 'LOVE', answer: 'HATE', samplePath: ['LOVE', 'COVE', 'CAVE', 'HAVE', 'HATE'] },
      max_attempts: 8
    },
    {
      public_payload: { start: 'DARK', target: 'DAWN', par: 2, hint: 'First step: swap one letter near the end to get a mild expletive.' },
      solution_payload: { start: 'DARK', answer: 'DAWN', samplePath: ['DARK', 'DARN', 'DAWN'] },
      max_attempts: 8
    }
  ],
  'lock-code': [
    { public_payload: { digits: 4, hint: 'No repeated digits; sum of digits is 16' }, solution_payload: { answer: '4723' }, max_attempts: 8 },
    { public_payload: { digits: 4, hint: 'Starts with an odd prime; ends with an even digit' }, solution_payload: { answer: '5196' }, max_attempts: 8 },
    { public_payload: { digits: 4, hint: 'All four digits are distinct' }, solution_payload: { answer: '8305' }, max_attempts: 8 },
    { public_payload: { digits: 4, hint: 'Middle two digits are consecutive' }, solution_payload: { answer: '2671' }, max_attempts: 8 },
    { public_payload: { digits: 4, hint: 'All four digits are distinct; ends with an even digit' }, solution_payload: { answer: '9418' }, max_attempts: 8 }
  ],
  'sudoku-mini': [
    {
      public_payload: {
        size: 4,
        given: [
          1, 0, 0, 4,
          0, 4, 0, 2,
          2, 0, 4, 0,
          0, 3, 0, 1
        ]
      },
      solution_payload: {
        solution: [
          1, 2, 3, 4,
          3, 4, 1, 2,
          2, 1, 4, 3,
          4, 3, 2, 1
        ]
      },
      max_attempts: 10
    },
    {
      public_payload: {
        size: 4,
        given: [
          0, 2, 0, 1,
          1, 0, 2, 0,
          0, 3, 0, 2,
          2, 0, 0, 4
        ]
      },
      solution_payload: {
        solution: [
          3, 2, 4, 1,
          1, 4, 2, 3,
          4, 3, 1, 2,
          2, 1, 3, 4
        ]
      },
      max_attempts: 10
    },
    {
      public_payload: {
        size: 4,
        given: [
          2, 0, 4, 0,
          0, 3, 0, 2,
          1, 0, 3, 0,
          0, 4, 0, 1
        ]
      },
      solution_payload: {
        solution: [
          2, 1, 4, 3,
          4, 3, 1, 2,
          1, 2, 3, 4,
          3, 4, 2, 1
        ]
      },
      max_attempts: 10
    }
  ],
  'number-wordle': [
    { public_payload: { length: 8, hint: 'Two-digit addition' }, solution_payload: { answer: '23+49=72' }, max_attempts: 6 },
    { public_payload: { length: 8, hint: 'Two-digit subtraction' }, solution_payload: { answer: '64-27=37' }, max_attempts: 6 },
    { public_payload: { length: 8, hint: 'Multiplication yielding three digits' }, solution_payload: { answer: '15*8=120' }, max_attempts: 6 },
    { public_payload: { length: 8, hint: 'Balanced addition' }, solution_payload: { answer: '18+27=45' }, max_attempts: 6 },
    { public_payload: { length: 8, hint: 'Exact product' }, solution_payload: { answer: '16*7=112' }, max_attempts: 6 }
  ],
  'emoji-film': [
    {
      public_payload: {
        emojis: '🦁👑🌍',
        hint: 'Disney animated classic set in Africa',
        options: ['The Lion King', 'Madagascar', 'Jungle Book', 'Zootopia']
      },
      solution_payload: { answer: 'The Lion King', aliases: ['Lion King'] },
      max_attempts: 3
    },
    {
      public_payload: {
        emojis: '🚢❄️💔',
        hint: '1997 James Cameron epic romance',
        options: ['Titanic', 'Poseidon', 'Frozen', 'Cast Away']
      },
      solution_payload: { answer: 'Titanic', aliases: [] },
      max_attempts: 3
    },
    {
      public_payload: {
        emojis: '🕷️🧑🏻🌆',
        hint: 'Neighborhood web-slinger',
        options: ['Spider-Man', 'Batman', 'Venom', 'Ant-Man']
      },
      solution_payload: { answer: 'Spider-Man', aliases: ['Spiderman', 'Spider Man'] },
      max_attempts: 3
    },
    {
      public_payload: {
        emojis: '🚂⚡🪄',
        hint: 'Boy wizard boards Platform 9¾',
        options: ['Harry Potter', 'Doctor Strange', 'Percy Jackson', 'Narnia']
      },
      solution_payload: { answer: 'Harry Potter', aliases: [] },
      max_attempts: 3
    }
  ],
  'dialogue-guess': [
    {
      public_payload: {
        quote: 'May the Force be with you.',
        clue: '1977 sci-fi space opera',
        options: ['Star Wars', 'Star Trek', 'Dune', 'Interstellar']
      },
      solution_payload: { answer: 'Star Wars', aliases: ['Star Wars: A New Hope'] },
      max_attempts: 3
    },
    {
      public_payload: {
        quote: 'Why so serious?',
        clue: '2008 Gotham crime thriller',
        options: ['The Dark Knight', 'Joker', 'The Batman', 'Inception']
      },
      solution_payload: { answer: 'The Dark Knight', aliases: ['Dark Knight'] },
      max_attempts: 3
    },
    {
      public_payload: {
        quote: 'All izz well.',
        clue: '2009 Indian engineering college drama',
        options: ['3 Idiots', 'Taare Zameen Par', 'Chhichhore', 'PK']
      },
      solution_payload: { answer: '3 Idiots', aliases: ['Three Idiots'] },
      max_attempts: 3
    }
  ],
  'song-guess': [
    {
      public_payload: {
        lines: ['Is this the real life?', 'Is this just fantasy?'],
        clue: '1975 Queen rock anthem',
        options: ['Bohemian Rhapsody', 'We Will Rock You', 'Don\'t Stop Me Now', 'Radio Ga Ga']
      },
      solution_payload: { answer: 'Bohemian Rhapsody', aliases: [] },
      max_attempts: 3
    },
    {
      public_payload: {
        lines: ['Ooh, I\'m blinded by the lights', 'No, I can\'t sleep until I feel your touch'],
        clue: '2019 synth-pop smash by The Weeknd',
        options: ['Blinding Lights', 'Starboy', 'Save Your Tears', 'After Hours']
      },
      solution_payload: { answer: 'Blinding Lights', aliases: [] },
      max_attempts: 3
    },
    {
      public_payload: {
        lines: ['Tum hi ho, ab tum hi ho', 'Zindagi ab tum hi ho'],
        clue: '2013 Arijit Singh romantic ballad',
        options: ['Tum Hi Ho', 'Channa Mereya', 'Kesariya', 'Agar Tum Saath Ho']
      },
      solution_payload: { answer: 'Tum Hi Ho', aliases: [] },
      max_attempts: 3
    }
  ],
  'flag-guess': [
    {
      public_payload: {
        countryCode: 'IN',
        stripes: ['#FF9933', '#FFFFFF', '#138808'],
        dir: 'h',
        options: ['India', 'Ireland', 'Italy', 'Japan']
      },
      solution_payload: { answer: 'India', aliases: ['Republic of India'] },
      max_attempts: 3
    },
    {
      public_payload: {
        countryCode: 'JP',
        stripes: ['#FFFFFF', '#BC002D', '#FFFFFF'],
        dir: 'h',
        options: ['Japan', 'South Korea', 'Switzerland', 'Brazil']
      },
      solution_payload: { answer: 'Japan', aliases: [] },
      max_attempts: 3
    },
    {
      public_payload: {
        countryCode: 'FR',
        stripes: ['#0055A4', '#FFFFFF', '#EF4135'],
        dir: 'v',
        options: ['France', 'Germany', 'Netherlands', 'Canada']
      },
      solution_payload: { answer: 'France', aliases: [] },
      max_attempts: 3
    },
    {
      public_payload: {
        countryCode: 'DE',
        stripes: ['#000000', '#DD0000', '#FFCE00'],
        dir: 'h',
        options: ['Germany', 'Brazil', 'Spain', 'Austria']
      },
      solution_payload: { answer: 'Germany', aliases: [] },
      max_attempts: 3
    }
  ],
  'country-guess': [
    {
      public_payload: {
        clues: [
          'Continent: Asia',
          'Capital: New Delhi',
          'Famous for: The Taj Mahal & Himalayas',
          'Currency: Rupee'
        ]
      },
      solution_payload: { answer: 'India', aliases: ['Bharat', 'Republic of India'] },
      max_attempts: 4
    },
    {
      public_payload: {
        clues: [
          'Continent: Asia',
          'Capital: Tokyo',
          'Famous for: Mount Fuji & Bullet Trains',
          'Currency: Yen'
        ]
      },
      solution_payload: { answer: 'Japan', aliases: [] },
      max_attempts: 4
    },
    {
      public_payload: {
        clues: [
          'Continent: Europe',
          'Capital: Paris',
          'Famous for: Eiffel Tower & Louvre',
          'Currency: Euro'
        ]
      },
      solution_payload: { answer: 'France', aliases: [] },
      max_attempts: 4
    }
  ]
};

export const DAILY_GAME_SLUGS = Object.keys(DAILY_BANK);

// Expand every daily bank to at least 60 valid entries so daily puzzles do not repeat within days
DAILY_BANK['shabd-guess'] = expandShabdBank(DAILY_BANK['shabd-guess'], 60);
DAILY_BANK['lock-code'] = expandLockCodeBank(DAILY_BANK['lock-code'], 60);
DAILY_BANK['number-wordle'] = expandNumberWordleBank(DAILY_BANK['number-wordle'], 60);
DAILY_BANK['sudoku-mini'] = expandSudokuBank(DAILY_BANK['sudoku-mini'], countSudokuSolutions, 60);
DAILY_BANK['word-ladder'] = expandWordLadderBank(DAILY_BANK['word-ladder'], computeWordLadderBfsPar, 60);
for (const slug of ['connections', 'emoji-film', 'dialogue-guess', 'song-guess', 'flag-guess', 'country-guess']) {
  DAILY_BANK[slug] = expandCycleBank(DAILY_BANK[slug], 60);
}

export function getIstDateOffset(istDateStr, offsetDays = 0) {
  const [y, m, d] = String(istDateStr).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays));
  return dt.toISOString().slice(0, 10);
}

export function computePuzzleNumber(istDateStr) {
  const start = Date.parse(`${EPOCH_DATE}T00:00:00Z`);
  const cur = Date.parse(`${istDateStr}T00:00:00Z`);
  return Math.max(1, Math.floor((cur - start) / 86400000) + 1);
}

const SUDOKU_BOXES = [
  [0, 1, 4, 5],
  [2, 3, 6, 7],
  [8, 9, 12, 13],
  [10, 11, 14, 15]
];

function isValidSudokuGrid(grid) {
  if (!Array.isArray(grid) || grid.length !== 16) return false;
  if (grid.some((n) => !Number.isInteger(n) || n < 1 || n > 4)) return false;
  for (let r = 0; r < 4; r++) {
    if (new Set(grid.slice(r * 4, r * 4 + 4)).size !== 4) return false;
  }
  for (let c = 0; c < 4; c++) {
    if (new Set([grid[c], grid[c + 4], grid[c + 8], grid[c + 12]]).size !== 4) return false;
  }
  for (const box of SUDOKU_BOXES) {
    if (new Set(box.map((idx) => grid[idx])).size !== 4) return false;
  }
  return true;
}

export function countSudokuSolutions(given) {
  if (!Array.isArray(given) || given.length !== 16) return 0;
  const grid = given.map(Number);
  let count = 0;
  function canPlace(idx, val) {
    const r = Math.floor(idx / 4);
    const c = idx % 4;
    for (let k = 0; k < 4; k++) {
      if (grid[r * 4 + k] === val || grid[k * 4 + c] === val) return false;
    }
    const br = Math.floor(r / 2) * 2;
    const bc = Math.floor(c / 2) * 2;
    for (let dr = 0; dr < 2; dr++) {
      for (let dc = 0; dc < 2; dc++) {
        if (grid[(br + dr) * 4 + (bc + dc)] === val) return false;
      }
    }
    return true;
  }
  function solve(pos) {
    if (count > 1) return;
    while (pos < 16 && grid[pos] !== 0) pos++;
    if (pos === 16) {
      count += 1;
      return;
    }
    for (let v = 1; v <= 4; v++) {
      if (canPlace(pos, v)) {
        grid[pos] = v;
        solve(pos + 1);
        grid[pos] = 0;
      }
    }
  }
  solve(0);
  return count;
}

export function computeWordLadderBfsPar(startRaw, targetRaw) {
  const start = String(startRaw || '').toUpperCase();
  const target = String(targetRaw || '').toUpperCase();
  if (start === target) return 0;
  if (!FOUR_LETTER_WORDS.has(start) || !FOUR_LETTER_WORDS.has(target)) return -1;
  const visited = new Set([start]);
  const queue = [[start, 0]];
  while (queue.length > 0) {
    const [word, dist] = queue.shift();
    for (let i = 0; i < 4; i++) {
      for (let c = 65; c <= 90; c++) {
        const ch = String.fromCharCode(c);
        if (ch === word[i]) continue;
        const next = word.slice(0, i) + ch + word.slice(i + 1);
        if (next === target) return dist + 1;
        if (FOUR_LETTER_WORDS.has(next) && !visited.has(next)) {
          visited.add(next);
          queue.push([next, dist + 1]);
        }
      }
    }
  }
  return -1;
}

export function validateBankEntry(slug, entry) {
  if (!entry?.public_payload || !entry?.solution_payload) return false;
  if (slug === 'number-wordle') {
    return isValidEquation(entry.solution_payload.answer, 8);
  }
  if (slug === 'word-ladder') {
    const path = entry.solution_payload.samplePath || [];
    if (path.length < 2 || !path.every((w) => FOUR_LETTER_WORDS.has(w))) return false;
    const bfsPar = computeWordLadderBfsPar(entry.public_payload.start, entry.public_payload.target);
    if (bfsPar <= 0 || entry.public_payload.par !== bfsPar) return false;
    const hint = String(entry.public_payload.hint || '').toUpperCase();
    if (hint.includes('->') || hint.includes(String(entry.public_payload.target).toUpperCase())) return false;
    return true;
  }
  if (slug === 'flag-guess') {
    const opts = entry.public_payload.options || [];
    return new Set(opts).size === opts.length && !opts.includes('Niger');
  }
  if (slug === 'sudoku-mini') {
    const given = entry.public_payload.given;
    const sol = entry.solution_payload.solution;
    if (!Array.isArray(given) || given.length !== 16 || !isValidSudokuGrid(sol)) return false;
    for (let i = 0; i < 16; i++) {
      if (given[i] !== 0 && given[i] !== sol[i]) return false;
    }
    return countSudokuSolutions(given) === 1;
  }
  return true;
}

export function getRotatingDailyPuzzle(slug, istDateStr) {
  const bank = DAILY_BANK[slug];
  if (!Array.isArray(bank) || bank.length === 0) return null;
  const puzzleNumber = computePuzzleNumber(istDateStr);
  // Deterministic non-repeating rotation index per game slug & date
  const slugSalt = slug.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const idx = (puzzleNumber - 1 + slugSalt) % bank.length;
  const entry = bank[idx];
  return {
    puzzle_number: puzzleNumber,
    difficulty: 'standard',
    public_payload: entry.public_payload,
    solution_payload: entry.solution_payload,
    solution_hash: crypto.createHash('sha256').update(JSON.stringify(entry.solution_payload)).digest('hex'),
    max_attempts: entry.max_attempts || 6
  };
}

/**
 * Ensures a published daily puzzle exists for (slug, istDateStr).
 * Never overwrites an existing admin-authored or already-published puzzle.
 */
export async function ensureDailyPuzzleForDate(service, slug, istDateStr) {
  const template = getRotatingDailyPuzzle(slug, istDateStr);
  if (!template) return { status: 'unsupported', slug };

  const { data: game, error: gameErr } = await service
    .from('games')
    .select('id, slug')
    .eq('slug', slug)
    .maybeSingle();

  if (gameErr || !game) {
    return { status: 'missing_game', slug, error: gameErr?.message || 'Game not found' };
  }

  // Respect existing daily puzzle (including admin overrides or drafts)
  const { data: existing } = await service
    .from('daily_puzzles')
    .select('id, is_published')
    .eq('game_id', game.id)
    .eq('puzzle_date', istDateStr)
    .maybeSingle();

  if (existing) {
    return { status: 'already_exists', slug, puzzleDate: istDateStr, puzzleId: existing.id };
  }

  const { data: inserted, error: insertErr } = await service
    .from('daily_puzzles')
    .upsert(
      {
        game_id: game.id,
        puzzle_date: istDateStr,
        puzzle_number: template.puzzle_number,
        difficulty: template.difficulty,
        public_payload: template.public_payload,
        solution_payload: template.solution_payload,
        solution_hash: template.solution_hash,
        max_attempts: template.max_attempts,
        is_published: true
      },
      { onConflict: 'game_id,puzzle_date', ignoreDuplicates: true }
    )
    .select('id')
    .maybeSingle();

  if (insertErr) {
    return { status: 'error', slug, puzzleDate: istDateStr, error: insertErr.message };
  }

  const puzzleId = inserted?.id;
  if (puzzleId) {
    await service
      .from('puzzle_schedule')
      .upsert(
        {
          game_id: game.id,
          daily_puzzle_id: puzzleId,
          scheduled_date: istDateStr,
          status: 'published'
        },
        { onConflict: 'game_id,scheduled_date', ignoreDuplicates: true }
      );
  }

  return { status: 'created', slug, puzzleDate: istDateStr, puzzleId };
}

export async function ensureDailyScheduleBatch(service, daysAhead = 3, baseIstDate) {
  const results = [];
  for (let offset = 0; offset < daysAhead; offset++) {
    const targetDate = getIstDateOffset(baseIstDate, offset);
    for (const slug of DAILY_GAME_SLUGS) {
      // eslint-disable-next-line no-await-in-loop
      const res = await ensureDailyPuzzleForDate(service, slug, targetDate);
      results.push(res);
    }
  }
  return results;
}
