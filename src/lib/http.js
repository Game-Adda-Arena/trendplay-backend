import { NextResponse } from 'next/server.js';

function getAllowedOrigins() {
  const raw = process.env.ALLOWED_ORIGINS || 'http://localhost:3000,http://localhost:3002';
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function getCorsHeaders(request) {
  const origin = request.headers.get('origin') || '';
  const allowed = getAllowedOrigins();
  const matched = allowed.includes(origin) ? origin : '';
  const headers = {
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Idempotency-Key',
    'Access-Control-Max-Age': '86400'
  };
  if (matched) {
    headers['Access-Control-Allow-Origin'] = matched;
    headers['Access-Control-Allow-Credentials'] = 'true';
  }
  return headers;
}

export function jsonResponse(request, data, { status = 200, cacheControl = 'no-store' } = {}) {
  return NextResponse.json(data, {
    status,
    headers: {
      ...getCorsHeaders(request),
      'Cache-Control': cacheControl
    }
  });
}

export function errorResponse(request, message, status = 400, code = 'BAD_REQUEST') {
  return jsonResponse(request, { error: { code, message } }, { status });
}

export function optionsResponse(request) {
  return new NextResponse(null, { status: 204, headers: getCorsHeaders(request) });
}
