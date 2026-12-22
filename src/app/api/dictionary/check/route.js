import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';
import { validateWordWithFallback, getWordDefinition } from '@/lib/word-fallback';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request) {
  const rl = checkRateLimit(`dict:${getClientIp(request)}`, { limit: 60, windowMs: 60000 });
  if (!rl.allowed) return errorResponse(request, 'Rate limit exceeded', 429, 'RATE_LIMITED');

  const { searchParams } = new URL(request.url);
  const word = String(searchParams.get('word') || '').trim().toUpperCase();
  if (!/^[A-Z]{3,12}$/.test(word)) {
    return errorResponse(request, 'Invalid word parameter', 400);
  }

  const allowPlayerSubmitted = searchParams.get('submit') === '1';
  const wantDefine = searchParams.get('define') === '1';
  const result = await validateWordWithFallback(word, { allowPlayerSubmitted });
  const definition = wantDefine ? await getWordDefinition(word) : undefined;
  return jsonResponse(request, { word, valid: result.valid, source: result.source, ...(definition ? { definition } : {}) });
}
