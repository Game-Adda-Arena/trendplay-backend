import { randomBytes } from 'crypto';
import { recordVerifiedResultStats } from './stats.js';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode() {
  const bytes = randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i++) code += ALPHABET[bytes[i] % ALPHABET.length];
  return code;
}

const MP_WORD_BANK = ['ARENA', 'CROWN', 'BLAST', 'DRIFT', 'FLAME', 'GHOST', 'KARMA', 'NEXUS', 'PULSE', 'RALLY', 'SABER', 'VALOR'];
const MP_EMOJI_BANK = [
  { emojis: '🦁👑🌅', answer: 'The Lion King', options: ['The Lion King', 'Madagascar', 'Jungle Book', 'Tarzan'] },
  { emojis: '🚢🧊💔', answer: 'Titanic', options: ['Cast Away', 'Titanic', 'Life of Pi', 'Dunkirk'] },
  { emojis: '3️⃣🎓🤪', answer: '3 Idiots', options: ['Chhichhore', '3 Idiots', 'Taare Zameen Par', 'Munna Bhai'] },
  { emojis: '🕷️🧑🏙️', answer: 'Spider-Man', options: ['Batman', 'Spider-Man', 'Ant-Man', 'Iron Man'] }
];
const MP_FLAG_BANK = [
  { stripes: ['#FF9933', '#FFFFFF', '#138808'], dir: 'h', answer: 'India', options: ['India', 'Ireland', 'Italy', 'Hungary'] },
  { stripes: ['#0055A4', '#FFFFFF', '#EF4135'], dir: 'v', answer: 'France', options: ['France', 'Netherlands', 'Belgium', 'Romania'] },
  { stripes: ['#000000', '#DD0000', '#FFCE00'], dir: 'h', answer: 'Germany', options: ['Germany', 'Belgium', 'Spain', 'Austria'] },
  { stripes: ['#169B62', '#FFFFFF', '#FF883E'], dir: 'v', answer: 'Ireland', options: ['Italy', 'Ireland', 'Nigeria', 'Mexico'] }
];

function randomItem(arr) {
  return arr[randomBytes(2).readUInt16BE(0) % arr.length];
}

/**
 * Generates server-authoritative prompt (safe for clients) and solution (server-only)
 * for a multiplayer round.
 */
export function buildRoundChallenge(gameSlug, roundNumber = 1, playerIds = []) {
  if (gameSlug === 'shabd-guess') {
    const answer = randomItem(MP_WORD_BANK);
    const setterId = playerIds.length >= 2 ? playerIds[(roundNumber - 1) % playerIds.length] : null;
    return {
      prompt: {
        type: 'word',
        length: 5,
        roundNumber,
        ...(setterId ? { setterId, secretReady: false } : {}),
        hint: setterId ? 'Setter chooses a 5-letter word, then opponent guesses.' : 'Crack the 5-letter word before your rival.'
      },
      solution: { answer }
    };
  }
  if (gameSlug === 'lock-code') {
    const b = randomBytes(4);
    const answer = Array.from(b, (v) => String(v % 10)).join('');
    const setterId = playerIds.length >= 2 ? playerIds[(roundNumber - 1) % playerIds.length] : null;
    return {
      prompt: {
        type: 'lock-code',
        length: 4,
        roundNumber,
        ...(setterId ? { setterId, secretReady: false } : {}),
        hint: setterId ? 'Setter chooses a 4-digit PIN, then opponent cracks it.' : 'First player to crack the 4-digit PIN wins the round.'
      },
      solution: { answer }
    };
  }
  if (gameSlug === 'emoji-film') {
    const pick = randomItem(MP_EMOJI_BANK);
    return {
      prompt: { type: 'choice', emojis: pick.emojis, options: pick.options, roundNumber },
      solution: { answer: pick.answer }
    };
  }
  if (gameSlug === 'flag-guess') {
    const pick = randomItem(MP_FLAG_BANK);
    return {
      prompt: { type: 'flag', stripes: pick.stripes, dir: pick.dir, options: pick.options, roundNumber },
      solution: { answer: pick.answer }
    };
  }
  if (gameSlug === 'reaction-speed') {
    const delayMs = 1400 + (randomBytes(2).readUInt16BE(0) % 2200);
    const flashAtMs = Date.now() + delayMs;
    return {
      prompt: { type: 'reaction', delayMs, roundNumber },
      solution: { minValidMs: 80, delayMs, flashAtMs }
    };
  }
  if (gameSlug === 'tic-tac-toe') {
    return {
      prompt: {
        type: 'board',
        gameSlug,
        roundNumber,
        turnOrder: playerIds,
        turnIdx: 0,
        boardState: { board: Array(9).fill(null), size: 3 }
      },
      solution: { type: 'board', gameSlug }
    };
  }
  if (gameSlug === 'dots-and-boxes') {
    return {
      prompt: {
        type: 'board',
        gameSlug,
        roundNumber,
        turnOrder: playerIds,
        turnIdx: 0,
        boardState: { N: 4, hLines: Array(12).fill(0), vLines: Array(12).fill(0), boxes: Array(9).fill(0) }
      },
      solution: { type: 'board', gameSlug }
    };
  }
  if (gameSlug === 'chess' || gameSlug === 'ludo') {
    return {
      prompt: {
        type: 'board',
        gameSlug,
        roundNumber,
        turnOrder: playerIds,
        turnIdx: 0,
        boardState: { moves: [], lastDice: null }
      },
      solution: { type: 'board', gameSlug }
    };
  }
  if (gameSlug === 'jackaroo') {
    const suits = ['♠', '♥', '♦', '♣'];
    const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
    const deck = [];
    for (const suit of suits) {
      for (const rank of ranks) deck.push({ id: `${rank}${suit}`, rank, suit });
    }
    for (let i = deck.length - 1; i > 0; i--) {
      const j = randomBytes(2).readUInt16BE(0) % (i + 1);
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    const hands = {};
    const handCounts = {};
    let idx = 0;
    for (const uid of playerIds) {
      hands[uid] = deck.slice(idx, idx + 4);
      handCounts[uid] = 4;
      idx += 4;
    }
    const marbles = {};
    for (const uid of playerIds) marbles[uid] = [-1, -1, -1, -1];
    return {
      prompt: {
        type: 'board',
        gameSlug,
        roundNumber,
        turnOrder: playerIds,
        turnIdx: 0,
        boardState: {
          marbles,
          handCounts,
          discardPile: [],
          deckCount: deck.length - idx
        }
      },
      solution: {
        type: 'board',
        gameSlug,
        deck: deck.slice(idx),
        hands
      }
    };
  }
  if (gameSlug === 'film-link') {
    const setterId = playerIds[(roundNumber - 1) % Math.max(1, playerIds.length)] || null;
    return {
      prompt: {
        type: 'film-link',
        gameSlug,
        setterId,
        secretReady: false,
        industry: 'bollywood',
        startMovie: null,
        targetMovie: null,
        path: [],
        phase: 'pick_actor',
        hint: 'Player 1 is choosing Start & Target movies...'
      },
      solution: { type: 'film-link', targetMovieId: null }
    };
  }
  if (gameSlug === 'word-blanks') {
    const setterId = playerIds[(roundNumber - 1) % Math.max(1, playerIds.length)] || null;
    return {
      prompt: {
        type: 'word-blanks',
        gameSlug,
        setterId,
        secretReady: false,
        length: 0,
        blanks: [],
        guessed: [],
        wrong: [],
        lives: 6,
        pendingLetter: null,
        wordHint: '',
        hint: 'Player 1 is setting a secret word for Word Blanks...'
      },
      solution: {
        type: 'word-blanks',
        answer: null
      }
    };
  }
  if (gameSlug === 'name-place-animal-thing') {
    const letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'P', 'R', 'S', 'T', 'V', 'W'];
    const letter = randomItem(letters);
    return {
      prompt: {
        type: 'npat',
        gameSlug,
        letter,
        phase: 'typing',
        expiresAt: new Date(Date.now() + 45000).toISOString(),
        submissions: {},
        rejections: {},
        confirmed: [],
        scores: {},
        playerIds,
        hint: `Shared letter: ${letter}. Fill Name, Place, Animal & Thing in 45s!`
      },
      solution: {
        type: 'npat',
        letter
      }
    };
  }
  if (gameSlug === 'undercover-imposter') {
    const topics = {
      'Food & Chai': [
        { crew: 'Chai', hint: 'Warm Beverage' },
        { crew: 'Samosa', hint: 'Crispy Snack' },
        { crew: 'Biryani', hint: 'Spiced Rice Dish' }
      ],
      Bollywood: [
        { crew: 'Shah Rukh Khan', hint: 'Bollywood Actor' },
        { crew: 'DDLJ', hint: 'Classic Hindi Movie' },
        { crew: 'Sholay', hint: 'Action Film' }
      ],
      Cricket: [
        { crew: 'Virat Kohli', hint: 'Indian Cricketer' },
        { crew: 'IPL', hint: 'T20 League' },
        { crew: 'Yorker', hint: 'Bowling Delivery' }
      ],
      'Travel & Places': [
        { crew: 'Goa', hint: 'Beach Destination' },
        { crew: 'Mumbai Local', hint: 'City Transport' },
        { crew: 'Taj Mahal', hint: 'Famous Monument' }
      ]
    };
    return {
      prompt: {
        type: 'imposter',
        gameSlug,
        phase: 'topic_vote',
        topics: Object.keys(topics),
        topicVotes: {},
        chosenTopic: null,
        hintRound: 1,
        expiresAt: new Date(Date.now() + 20000).toISOString(),
        hints: { 1: {}, 2: {} },
        votes: {},
        playerIds,
        hint: 'Vote on a topic! Majority picks the round theme.'
      },
      solution: {
        type: 'imposter',
        topics,
        chosenPair: null,
        imposterUid: null
      }
    };
  }
  throw new Error(`Unsupported multiplayer game: ${gameSlug}`);
}

/**
 * Inserts a multiplayer_rooms row with bounded retry on unique room_code collisions (23505).
 */
export async function createRoomWithRetry(service, payload, maxAttempts = 5) {
  for (let i = 0; i < maxAttempts; i++) {
    const roomCode = generateRoomCode();
    const { data, error } = await service
      .from('multiplayer_rooms')
      .insert({ ...payload, room_code: roomCode })
      .select('id, room_code, status, max_players, total_rounds, current_round, is_private, created_at')
      .single();

    if (!error) return { room: data, error: null };
    if (error.code !== '23505') return { room: null, error };
  }
  return { room: null, error: new Error('Unable to allocate unique room code') };
}

/**
 * Marks a room finished, writes authoritative match_results standings, and records player stats.
 */
export async function finalizeRoomMatch(service, room) {
  const { data: players } = await service
    .from('room_players')
    .select('user_id, display_name, score')
    .eq('room_id', room.id)
    .order('score', { ascending: false });

  const standings = (players || []).map((p, idx) => ({
    rank: idx + 1,
    userId: p.user_id,
    displayName: p.display_name,
    score: p.score
  }));
  const winner = standings[0] || null;

  await service
    .from('multiplayer_rooms')
    .update({ status: 'finished', ended_at: new Date().toISOString(), last_activity_at: new Date().toISOString() })
    .eq('id', room.id);

  const { data: matchResult } = await service
    .from('match_results')
    .upsert(
      {
        room_id: room.id,
        game_id: room.game_id,
        winner_user_id: winner?.userId || null,
        standings
      },
      { onConflict: 'room_id' }
    )
    .select('id, winner_user_id, standings, completed_at')
    .single();

  for (const s of standings) {
    await recordVerifiedResultStats(service, {
      userId: s.userId,
      gameId: room.game_id,
      gameSlug: room.games?.slug || null,
      mode: 'multiplayer',
      won: winner ? s.userId === winner.userId && s.score > 0 : false,
      score: s.score,
      durationMs: null,
      verifiedServer: true
    });
  }

  return matchResult;
}
