import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

/**
 * Server-side verification of a Film Link movie->actor->movie hop chain via TMDB.
 * Body: { path: [{ type: 'movie'|'person', id: number|string, name: string }], targetMovieId?: number }
 */
export async function POST(request) {
  const rl = checkRateLimit(`filmlink:${getClientIp(request)}`, { limit: 30, windowMs: 60000 });
  if (!rl.allowed) return errorResponse(request, 'Rate limit exceeded', 429, 'RATE_LIMITED');

  const token = process.env.TMDB_API_READ_ACCESS_TOKEN || process.env.TMDB_API_KEY;
  if (!token) {
    return jsonResponse(request, { verified: false, fallback: true, reason: 'TMDB unavailable' });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(request, 'Invalid JSON body', 400);
  }

  const path = Array.isArray(body?.path) ? body.path : [];
  if (path.length < 3 || path.length > 21 || path.length % 2 === 0) {
    return errorResponse(request, 'Path must alternate movie -> actor -> movie', 400);
  }

  const headers = token.startsWith('eyJ')
    ? { Authorization: `Bearer ${token}`, Accept: 'application/json' }
    : { Accept: 'application/json' };

  try {
    for (let i = 0; i < path.length - 1; i += 2) {
      const movieA = path[i];
      const actor = path[i + 1];
      const movieB = path[i + 2];
      if (!/^\d{1,10}$/.test(String(movieA?.id)) || !/^\d{1,10}$/.test(String(actor?.id)) || !/^\d{1,10}$/.test(String(movieB?.id))) {
        return errorResponse(request, 'Valid numeric TMDB IDs required', 400);
      }
      const actorId = Number(actor.id);
      const [resA, resB] = await Promise.all([
        fetch(`https://api.themoviedb.org/3/movie/${movieA.id}/credits${token.startsWith('eyJ') ? '' : `?api_key=${token}`}`, { headers }),
        fetch(`https://api.themoviedb.org/3/movie/${movieB.id}/credits${token.startsWith('eyJ') ? '' : `?api_key=${token}`}`, { headers })
      ]);
      if (!resA.ok || !resB.ok) {
        return errorResponse(request, 'Failed to verify credits on TMDB', 502);
      }
      const [jsonA, jsonB] = await Promise.all([resA.json(), resB.json()]);
      const inA = (jsonA.cast || []).some((c) => c.id === actorId) || (jsonA.crew || []).some((c) => c.id === actorId);
      const inB = (jsonB.cast || []).some((c) => c.id === actorId) || (jsonB.crew || []).some((c) => c.id === actorId);
      if (!inA || !inB) {
        return jsonResponse(request, { verified: false, reason: `${actor.name || 'Actor'} does not bridge both films` }, { status: 400 });
      }
    }

    const hops = (path.length - 1) / 2;
    const score = Math.max(300, 1500 - Math.max(0, hops - 2) * 200);
    return jsonResponse(request, { verified: true, hops, score });
  } catch {
    return errorResponse(request, 'Path verification failed', 500);
  }
}
