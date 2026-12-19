import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

/**
 * SSRF-safe TMDB proxy supporting movie search, person search, and movie credits.
 * Uses TMDB_API_READ_ACCESS_TOKEN (v4 Bearer) or TMDB_API_KEY (v3).
 * Images are returned as direct TMDB CDN URLs (never proxied through this backend).
 */
export async function GET(request) {
  const rl = checkRateLimit(`tmdb:${getClientIp(request)}`, { limit: 30, windowMs: 60000 });
  if (!rl.allowed) return errorResponse(request, 'Rate limit exceeded', 429, 'RATE_LIMITED');

  const token = process.env.TMDB_API_READ_ACCESS_TOKEN || process.env.TMDB_API_KEY;
  if (!token) {
    return errorResponse(request, 'TMDB integration is not configured yet', 503, 'TMDB_UNCONFIGURED');
  }

  const { searchParams } = new URL(request.url);
  const type = searchParams.get('type') || 'movie';
  const query = (searchParams.get('q') || '').trim().slice(0, 80);
  const movieId = (searchParams.get('id') || '').trim();

  let url;
  if (type === 'credits') {
    if (!/^\d{1,10}$/.test(movieId)) {
      return errorResponse(request, 'Numeric movie id is required for credits', 400);
    }
    url = new URL(`https://api.themoviedb.org/3/movie/${movieId}/credits`);
  } else if (type === 'person_credits') {
    if (!/^\d{1,10}$/.test(movieId)) {
      return errorResponse(request, 'Numeric person id is required for person_credits', 400);
    }
    url = new URL(`https://api.themoviedb.org/3/person/${movieId}/movie_credits`);
  } else if (type === 'person') {
    if (query.length < 2) return errorResponse(request, 'Query must be at least 2 characters', 400);
    url = new URL('https://api.themoviedb.org/3/search/person');
    url.searchParams.set('query', query);
    url.searchParams.set('include_adult', 'false');
    url.searchParams.set('page', '1');
  } else {
    if (query.length < 2) return errorResponse(request, 'Query must be at least 2 characters', 400);
    url = new URL('https://api.themoviedb.org/3/search/movie');
    url.searchParams.set('query', query);
    url.searchParams.set('include_adult', 'false');
    url.searchParams.set('page', '1');
  }

  const headers = token.startsWith('eyJ')
    ? { Authorization: `Bearer ${token}`, Accept: 'application/json' }
    : { Accept: 'application/json' };
  if (!token.startsWith('eyJ')) {
    url.searchParams.set('api_key', token);
  }

  try {
    const res = await fetch(url.toString(), { headers, next: { revalidate: 3600 } });
    if (!res.ok) return errorResponse(request, 'TMDB request failed', 502, 'UPSTREAM_ERROR');
    const json = await res.json();

    if (type === 'credits') {
      const cast = (json.cast || []).slice(0, 10).map((c) => ({
        id: c.id,
        name: c.name,
        character: c.character || '',
        profileUrl: c.profile_path ? `https://image.tmdb.org/t/p/w185${c.profile_path}` : null
      }));
      const directors = (json.crew || [])
        .filter((c) => c.job === 'Director')
        .slice(0, 3)
        .map((d) => ({ id: d.id, name: d.name }));
      let movieDetails = null;
      try {
        const detailUrl = `https://api.themoviedb.org/3/movie/${movieId}${token.startsWith('eyJ') ? '' : `?api_key=${token}`}`;
        const dRes = await fetch(detailUrl, { headers, next: { revalidate: 3600 } });
        if (dRes.ok) {
          const dJson = await dRes.json();
          movieDetails = {
            id: dJson.id,
            title: dJson.title,
            year: dJson.release_date ? dJson.release_date.slice(0, 4) : '',
            overview: dJson.overview ? String(dJson.overview).slice(0, 140) : '',
            posterUrl: dJson.poster_path ? `https://image.tmdb.org/t/p/w342${dJson.poster_path}` : null
          };
        }
      } catch {
        // optional details
      }
      return jsonResponse(
        request,
        {
          movieId: Number(movieId),
          movie: movieDetails,
          cast,
          directors,
          attribution: 'This product uses the TMDB API but is not endorsed or certified by TMDB.'
        },
        { cacheControl: 'public, s-maxage=3600, stale-while-revalidate=7200' }
      );
    }

    if (type === 'person_credits') {
      const combined = [
        ...(json.cast || []).map((m) => ({ ...m, role: m.character ? `Actor (${m.character})` : 'Actor' })),
        ...(json.crew || []).filter((m) => m.job === 'Director').map((m) => ({ ...m, role: 'Director' }))
      ];
      const byId = new Map();
      for (const m of combined) {
        if (!m.id || !m.title || !m.release_date) continue;
        if (!byId.has(m.id)) {
          byId.set(m.id, {
            id: m.id,
            title: m.title,
            year: m.release_date.slice(0, 4),
            role: m.role,
            popularity: m.popularity || 0,
            posterUrl: m.poster_path ? `https://image.tmdb.org/t/p/w342${m.poster_path}` : null
          });
        }
      }
      const credits = Array.from(byId.values())
        .sort((a, b) => b.popularity - a.popularity)
        .slice(0, 16)
        .map(({ popularity: _p, ...rest }) => rest);
      return jsonResponse(
        request,
        {
          personId: Number(movieId),
          credits,
          attribution: 'This product uses the TMDB API but is not endorsed or certified by TMDB.'
        },
        { cacheControl: 'public, s-maxage=3600, stale-while-revalidate=7200' }
      );
    }

    if (type === 'person') {
      const results = (json.results || []).slice(0, 8).map((p) => ({
        id: p.id,
        name: p.name,
        department: p.known_for_department || '',
        knownFor: (p.known_for || []).slice(0, 3).map((k) => k.title || k.name).filter(Boolean)
      }));
      return jsonResponse(
        request,
        {
          results,
          attribution: 'This product uses the TMDB API but is not endorsed or certified by TMDB.'
        },
        { cacheControl: 'public, s-maxage=3600, stale-while-revalidate=7200' }
      );
    }

    const results = (json.results || []).slice(0, 8).map((m) => ({
      id: m.id,
      title: m.title,
      releaseYear: m.release_date ? m.release_date.slice(0, 4) : '',
      overview: m.overview ? m.overview.slice(0, 140) : '',
      posterUrl: m.poster_path ? `https://image.tmdb.org/t/p/w342${m.poster_path}` : null,
      backdropUrl: m.backdrop_path ? `https://image.tmdb.org/t/p/w780${m.backdrop_path}` : null
    }));

    return jsonResponse(
      request,
      {
        results,
        attribution: 'This product uses the TMDB API but is not endorsed or certified by TMDB.'
      },
      { cacheControl: 'public, s-maxage=3600, stale-while-revalidate=7200' }
    );
  } catch {
    return errorResponse(request, 'TMDB service unavailable', 502, 'UPSTREAM_ERROR');
  }
}
