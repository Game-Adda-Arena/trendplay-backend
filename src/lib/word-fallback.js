import { FIVE_LETTER_WORDS, isValidFiveLetterWord } from './five-letter-dictionary.js';
import { FOUR_LETTER_WORDS, isValidDictionaryWord } from './word-dictionary.js';

const wordCache = new Map();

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

  try {
    const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${word.toLowerCase()}`, {
      signal: AbortSignal.timeout(2000)
    });
    const valid = res.ok;
    if (valid) {
      if (word.length === 5 && FIVE_LETTER_WORDS.size < 10000) FIVE_LETTER_WORDS.add(word);
      if (word.length === 4 && FOUR_LETTER_WORDS.size < 10000) FOUR_LETTER_WORDS.add(word);
    }
    if (wordCache.size >= 2000) wordCache.clear();
    wordCache.set(word, valid);
    return { valid, source: valid ? 'dictionaryapi' : 'none' };
  } catch {
    return { valid: false, source: 'unavailable' };
  }
}
