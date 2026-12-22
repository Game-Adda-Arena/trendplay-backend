import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { getIstDateString } from '@/lib/ist';
import { slugSchema } from '@/lib/validation';
import { getWordDefinition } from '@/lib/word-fallback';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request, { params }) {
  const rl = checkRateLimit(`daily-hint:${getClientIp(request)}`, { limit: 60, windowMs: 60000 });
  if (!rl.allowed) return errorResponse(request, 'Rate limit exceeded', 429, 'RATE_LIMITED');

  const { slug } = await params;
  const parsedSlug = slugSchema.safeParse(slug);
  if (!parsedSlug.success) return errorResponse(request, 'Invalid game slug', 400);
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  const url = new URL(request.url);
  const step = Math.min(3, Math.max(1, Number(url.searchParams.get('step') || 1)));
  const guessesRaw = String(url.searchParams.get('guesses') || '');
  const guesses = guessesRaw
    .split(',')
    .map((g) => g.trim().toUpperCase())
    .filter(Boolean)
    .slice(0, 10);

  const service = getServiceClient();
  const istDate = getIstDateString();

  const { data: game } = await service
    .from('games')
    .select('id, slug')
    .eq('slug', parsedSlug.data)
    .eq('is_active', true)
    .maybeSingle();

  if (!game) return errorResponse(request, 'Game not found', 404);

  const { data: puzzle } = await service
    .from('daily_puzzles')
    .select('public_payload, solution_payload')
    .eq('game_id', game.id)
    .eq('puzzle_date', istDate)
    .eq('is_published', true)
    .maybeSingle();

  if (!puzzle) return errorResponse(request, 'No daily puzzle published for today', 404);

  const sol = puzzle.solution_payload || {};
  const pub = puzzle.public_payload || {};

  if (game.slug === 'shabd-guess') {
    const answer = String(sol.answer || '').toUpperCase();
    if (!answer) return errorResponse(request, 'Hint unavailable', 404);

    if (step === 1) {
      const def = await getWordDefinition(answer);
      const vowels = answer.split('').filter((c) => 'AEIOU'.includes(c)).length;
      const hasRepeat = new Set(answer.split('')).size < answer.length;
      const clue = def
        ? `${def} (${vowels} vowel${vowels === 1 ? '' : 's'})`
        : `${vowels} vowel${vowels === 1 ? '' : 's'}, ${hasRepeat ? 'has repeated letters' : 'all 5 letters are unique'}`;
      return jsonResponse(request, { step, clue });
    }

    const greenIndices = new Set();
    const foundChars = new Set();
    for (const g of guesses) {
      for (let i = 0; i < answer.length; i++) {
        if (g[i] === answer[i]) {
          greenIndices.add(i);
          foundChars.add(g[i]);
        } else if (g[i] && answer.includes(g[i])) {
          foundChars.add(g[i]);
        }
      }
    }

    if (step === 2) {
      const missingChar = answer.split('').find((ch) => !foundChars.has(ch));
      const clue = missingChar
        ? `Try using letter "${missingChar}" in your next guess`
        : 'You already have all the letters — focus on their positions!';
      return jsonResponse(request, { step, clue });
    }

    const missingIdx = [0, 1, 2, 3, 4].find((i) => !greenIndices.has(i));
    const clue =
      missingIdx !== undefined
        ? `Letter "${answer[missingIdx]}" is in position ${missingIdx + 1}`
        : 'All positions are already unlocked!';
    return jsonResponse(request, { step, clue });
  }

  if (game.slug === 'lock-code') {
    const answer = String(sol.answer || '');
    if (!/^\d{4}$/.test(answer)) return errorResponse(request, 'Hint unavailable', 404);

    if (step === 1) {
      const sum = answer.split('').reduce((a, b) => a + Number(b), 0);
      const hasRepeat = new Set(answer.split('')).size < 4;
      return jsonResponse(request, {
        step,
        clue: `All 4 digits add up to ${sum}${hasRepeat ? ' (contains repeated digit)' : ' (all 4 digits unique)'}`
      });
    }

    const greenIdx = new Set();
    for (const g of guesses) {
      for (let i = 0; i < 4; i++) {
        if (g[i] === answer[i]) greenIdx.add(i);
      }
    }
    const targetIdx = [0, 1, 2, 3].find((i) => !greenIdx.has(i)) ?? 0;

    if (step === 2) {
      return jsonResponse(request, { step, clue: `PIN contains digit ${answer[targetIdx]}` });
    }
    return jsonResponse(request, { step, clue: `Digit ${targetIdx + 1} is ${answer[targetIdx]}` });
  }

  if (game.slug === 'emoji-film' || game.slug === 'dialogue-guess' || game.slug === 'song-guess') {
    const answer = String(sol.answer || '');
    if (step === 1) {
      const yr = pub.year ? `Released in ${pub.year}` : '';
      const ind = pub.industry ? `(${pub.industry})` : '';
      return jsonResponse(request, { step, clue: [yr, ind].filter(Boolean).join(' ') || pub.hint || 'Classic hit title' });
    }
    if (step === 2) {
      return jsonResponse(request, { step, clue: pub.hint || sol.hint || `Title has ${answer.length} characters` });
    }
    return jsonResponse(request, {
      step,
      clue: answer ? `Title starts with "${answer[0].toUpperCase()}" (${answer.length} chars)` : 'Check the main character clue'
    });
  }

  return jsonResponse(request, { step, clue: pub.hint || 'Focus on the core pattern!' });
}
