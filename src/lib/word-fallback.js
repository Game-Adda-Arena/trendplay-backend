import { FIVE_LETTER_WORDS, isValidFiveLetterWord } from './five-letter-dictionary.js';
import { FOUR_LETTER_WORDS, isValidDictionaryWord } from './word-dictionary.js';
import { getServiceClient, isServiceRoleConfigured } from './supabase.js';

const wordCache = new Map();

function rememberWord(word) {
  if (word.length === 5 && FIVE_LETTER_WORDS.size < 10000) FIVE_LETTER_WORDS.add(word);
  if (word.length === 4 && FOUR_LETTER_WORDS.size < 10000) FOUR_LETTER_WORDS.add(word);
}

function isPronounceableFiveLetter(word) {
  if (!/^[A-Z]{5}$/.test(word)) return false;
  if (!/[AEIOUY]/.test(word)) return false;
  if (/([A-Z])\1\1/.test(word)) return false; // block AAA.., ZZZ..
  if (new Set(word).size < 2) return false;
  return true;
}

export async function getWordDefinition(wordRaw) {
  const word = String(wordRaw || '').trim().toUpperCase();
  if (!/^[A-Z]{3,12}$/.test(word)) return null;
  try {
    const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${word.toLowerCase()}`, {
      signal: AbortSignal.timeout(2500)
    });
    if (!res.ok) return null;
    const json = await res.json();
    const def = json?.[0]?.meanings?.[0]?.definitions?.[0]?.definition;
    return typeof def === 'string' && def.trim() ? def.trim().slice(0, 140) : null;
  } catch {
    return null;
  }
}

export async function validateWordWithFallback(wordRaw, { allowPlayerSubmitted = false } = {}) {
  const word = String(wordRaw || '').trim().toUpperCase();
  if (!/^[A-Z]{3,12}$/.test(word)) {
    return { valid: false, source: 'invalid_format' };
  }

  if (word.length === 5 && isValidFiveLetterWord(word)) {
    return { valid: true, source: 'local' };
  }
  if (word.length === 4 && isValidDictionaryWord(word)) {
    return { valid: true, source: 'local' };
  }

  if (wordCache.has(word)) {
    return { valid: wordCache.get(word), source: 'cache' };
  }

  // Check persistent DB dictionary if migration 009 is applied
  if (isServiceRoleConfigured()) {
    try {
      const service = getServiceClient();
      const { data: existing } = await service
        .from('custom_dictionary_words')
        .select('word')
        .eq('word', word)
        .maybeSingle();
      if (existing?.word) {
        rememberWord(word);
        wordCache.set(word, true);
        return { valid: true, source: 'database' };
      }
    } catch {
      // Table may not exist yet before migration 009 is applied
    }
  }

  let valid = false;
  let source = 'none';
  let networkFailed = false;

  try {
    const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${word.toLowerCase()}`, {
      signal: AbortSignal.timeout(3000)
    });
    if (res.ok) {
      valid = true;
      source = 'dictionaryapi';
    }
  } catch {
    networkFailed = true;
  }

  // Datamuse handles plurals & inflections (e.g. PLAYS, GAMES) where dictionaryapi.dev returns 404
  if (!valid) {
    try {
      const dmRes = await fetch(`https://api.datamuse.com/words?sp=${word.toLowerCase()}&max=1`, {
        signal: AbortSignal.timeout(3000)
      });
      if (dmRes.ok) {
        const list = await dmRes.json();
        if (Array.isArray(list) && list.some((item) => String(item?.word || '').toUpperCase() === word)) {
          valid = true;
          source = 'datamuse';
          networkFailed = false;
        }
      }
    } catch {
      networkFailed = true;
    }
  }

  if (!valid && allowPlayerSubmitted && isPronounceableFiveLetter(word)) {
    valid = true;
    source = 'player_submitted';
    networkFailed = false;
  }

  if (valid) {
    rememberWord(word);
    if (isServiceRoleConfigured()) {
      try {
        const service = getServiceClient();
        await service
          .from('custom_dictionary_words')
          .upsert({ word, word_length: word.length, source }, { onConflict: 'word' });
      } catch {
        // Ignore if table not migrated yet
      }
    }
  }

  if (!networkFailed || valid) {
    if (wordCache.size >= 2000) wordCache.clear();
    wordCache.set(word, valid);
  }
  return { valid, source: valid ? source : networkFailed ? 'unavailable' : 'none' };
}
