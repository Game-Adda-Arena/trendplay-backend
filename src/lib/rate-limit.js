// Best-effort in-memory sliding-window rate limiter per serverless instance.
// IMPORTANT: Vercel serverless instances do not share memory across regions/cold starts.
// For strict global enforcement at scale, back this with Upstash Redis or edge WAF rules.

const buckets = new Map();
const MAX_BUCKETS = 5000;

export function getClientIp(request) {
  const xff = request.headers.get('x-forwarded-for');
  if (xff) return xff.split(',')[0].trim();
  return request.headers.get('x-real-ip') || 'unknown';
}

export function checkRateLimit(key, { limit = 60, windowMs = 60000 } = {}) {
  const now = Date.now();
  if (buckets.size > MAX_BUCKETS) {
    for (const [k, v] of buckets) {
      if (now - v.resetAt > 0) buckets.delete(k);
    }
  }

  let entry = buckets.get(key);
  if (!entry || now >= entry.resetAt) {
    entry = { count: 0, resetAt: now + windowMs };
    buckets.set(key, entry);
  }

  entry.count += 1;
  return {
    allowed: entry.count <= limit,
    remaining: Math.max(0, limit - entry.count),
    resetAt: entry.resetAt
  };
}
