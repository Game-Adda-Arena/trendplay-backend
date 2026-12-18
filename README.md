# GAMEADDA ARENA — Backend (`gameadda-backend`)

Standalone Next.js App Router API service deployed independently to Vercel (`bom1` Mumbai region).

## Security Architecture

- `SUPABASE_SERVICE_ROLE_KEY` and `TMDB_API_KEY` are strictly server-side — never returned or bundled to clients.
- Every competitive result, daily puzzle evaluation, streak update, multiplayer move, and admin action is verified server-side.
- Daily reset strictly uses `Asia/Kolkata` (IST) server time.
- CORS uses an explicit origin allowlist (`ALLOWED_ORIGINS`).
- In-memory rate limiting protects individual warm serverless instances; note it is **not** globally consistent across concurrent Vercel instances — add Upstash Redis or edge WAF limits before high-traffic launch.

## Local Development

```bash
cp .env.example .env.local
npm install
npm run dev   # runs on http://localhost:3001
```

## Tests

```bash
npm test
```
