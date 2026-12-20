import { FIVE_LETTER_WORDS, isValidFiveLetterWord } from './five-letter-dictionary.js';
import { FOUR_LETTER_WORDS, isValidDictionaryWord } from './word-dictionary.js';
import { getServiceClient, isServiceRoleConfigured } from './supabase.js';

const wordCache = new Map();

function rememberWord(word) {
  if (word.length === 5 && FIVE_LETTER_WORDS.size < 10000) FIVE_LETTER_WORDS.add(word);
  if (word.length === 4 && FOUR_LETTER_WORDS.size < 10000) FOUR_LETTER_WORDS.add(word);
}

export async function validateWordWithFallback(wordRaw) {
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

  try {
    const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${word.toLowerCase()}`, {
      signal: AbortSignal.timeout(2000)
    });
    const valid = res.ok;
    if (valid) {
      rememberWord(word);
      if (isServiceRoleConfigured()) {
        try {
          const service = getServiceClient();
          await service
            .from('custom_dictionary_words')
            .upsert({ word, word_length: word.length, source: 'dictionaryapi' }, { onConflict: 'word' });
        } catch {
          // Ignore if table not migrated yet
        }
      }
    }
    if (wordCache.size >= 2000) wordCache.clear();
    wordCache.set(word, valid);
    return { valid, source: valid ? 'dictionaryapi' : 'none' };
  } catch {
    return { valid: false, source: 'unavailable' };
  }
}
