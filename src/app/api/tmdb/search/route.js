import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

/**
 * SSRF-safe TMDB proxy. Only queries the fixed https://api.themoviedb.org/3/search/movie endpoint.
 * Images are returned as direct TMDB CDN URLs (never proxied through this backend).
 */
export async function GET(request) {
  const rl = checkRateLimit(`tmdb:${getClientIp(request)}`, { limit: 30, windowMs: 60000 });
  if (!rl.allowed) return errorResponse(request, 'Rate limit exceeded', 429, 'RATE_LIMITED');

  const apiKey = process.env.TMDB_API_KEY;
  if (!apiKey) {
    return errorResponse(request, 'TMDB integration is not configured yet (set TMDB_API_KEY)', 503, 'TMDB_UNCONFIGURED');
  }

  const { searchParams } = new URL(request.url);
  const query = (searchParams.get('q') || '').trim().slice(0, 80);
  if (query.length < 2) {
    return errorResponse(request, 'Query must be at least 2 characters', 400);
  }

  const url = new URL('https://api.themoviedb.org/3/search/movie');
  url.searchParams.set('query', query);
  url.searchParams.set('include_adult', 'false');
  url.searchParams.set('page', '1');

  const headers = apiKey.startsWith('eyJ')
    ? { Authorization: `Bearer ${apiKey}` }
    : {};
  if (!apiKey.startsWith('eyJ')) {
    url.searchParams.set('api_key', apiKey);
  }

  try {
    const res = await fetch(url.toString(), { headers, next: { revalidate: 3600 } });
    if (!res.ok) return errorResponse(request, 'TMDB request failed', 502, 'UPSTREAM_ERROR');
    const json = await res.json();
    const results = (json.results || []).slice(0, 10).map((m) => ({
      id: m.id,
      title: m.title,
      releaseYear: m.release_date ? m.release_date.slice(0, 4) : '',
      posterUrl: m.poster_path ? `https://image.tmdb.org/t/p/w342${m.poster_path}` : null
    }));
    return jsonResponse(request, { results }, { cacheControl: 'public, s-maxage=3600, stale-while-revalidate=7200' });
  } catch {
    return errorResponse(request, 'TMDB service unavailable', 502, 'UPSTREAM_ERROR');
  }
}
