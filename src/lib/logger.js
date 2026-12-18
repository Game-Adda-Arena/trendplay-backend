const REDACTED_KEYS = new Set([
  'authorization',
  'cookie',
  'password',
  'token',
  'access_token',
  'refresh_token',
  'service_role_key',
  'apikey',
  'api_key',
  'secret'
]);

export function sanitizeMeta(meta = {}) {
  const safe = {};
  for (const [key, value] of Object.entries(meta)) {
    if (REDACTED_KEYS.has(key.toLowerCase())) {
      safe[key] = '[REDACTED]';
    } else if (typeof value === 'string' && value.length > 300) {
      safe[key] = value.slice(0, 300) + '…';
    } else {
      safe[key] = value;
    }
  }
  return safe;
}

export function logEvent(level, event, meta = {}) {
  const entry = {
    ts: new Date().toISOString(),
    level,
    event,
    env: process.env.APP_ENV || process.env.NODE_ENV || 'development',
    ...sanitizeMeta(meta)
  };
  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else {
    console.log(line);
  }
}
