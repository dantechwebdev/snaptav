# SnaPTAV backend

Express + TypeScript API. Local: `npm run dev:api` (port 8787, Vite proxies `/api`).
Vercel: `api/index.ts` exports the same app; routes are mounted at both `/api/*`
and `/*` so rewrites that preserve or strip the prefix both work.

## Layout
- `app.ts` — `createApp({store, storage, secret, appUrl, mailer})` factory, all routes.
- `logic.ts` — pure logic: block sanitisation, MIME/size validation, lifespan/expiry,
  publicId generation, filename handling.
- `store.ts` — `Store` interface + `MemoryStore` (tests / no-DB fallback).
- `db.ts` — `PgStore` (Neon Postgres via `pg`), auto-migrates `CREATE TABLE IF NOT EXISTS`
  on first use; `npm run migrate` runs it explicitly.
- `storage.ts` — S3-compatible storage (path-style, endpoint from env, presigned
  PUT/GET, HEAD, streaming GET for ZIP, batch delete). If `HTTPS_PROXY`/`https_proxy`
  is set (local VM), requests go through `HttpsProxyAgent` + `NodeHttpHandler`;
  no-op on Vercel.
- `config.ts` — env aliases (`DATABASE_URL`/`DB_URL`, `AWS_*`/`S3_*`,
  `SESSION_SECRET`/`JWT_SECRET`), minimal local `.env` loader.
- `mailer.ts` — optional SMTP password-reset mail; without SMTP config,
  `/auth/forgot` still returns `{ok:true}` and sends nothing.

## Notes / decisions
- Auth: JWT in httpOnly `snaptav_session` cookie (30d, sameSite=lax, secure in
  prod / when APP_URL is https). Auth endpoints rate-limited in memory
  (100/15min/IP/route) — per-instance only, not shared across serverless instances.
- Password reset link format: `${APP_URL}/reset-password?token=...` (frontend route).
  Tokens are SHA-256 hashed at rest, single-use, 1h expiry; consuming one
  invalidates the user's other outstanding tokens.
- Publication status in responses is computed: a published-but-past-expiry
  publication serialises as `status:"expired"` (DB row stays `published`, so
  editing + republishing works). Public endpoints return 410 `expired`/`revoked`,
  404 for missing/deleted/draft.
- PUT is optimistic-concurrency checked in a transaction (row lock + version);
  mismatch → 409 `{error, currentVersion}`. Editing published/expired allowed;
  revoked → 410.
- Delete removes blocks, the publication row, and media rows + S3 objects for
  assets referenced by that publication — except assets still referenced by the
  owner's other publications (shared assets are kept).
- Uploads: presigned PUT (15min) binds ContentType and ContentLength; confirm
  HEADs the object and requires exact size + matching content-type family,
  otherwise the asset is marked `failed`.
- Public block resolution injects presigned inline `viewUrl` (1h; derivative
  preferred for images), relative `downloadUrl`
  (`/api/public/:publicId/media/:assetId/download`, originals only, must be
  referenced), and `posterUrl`/`coverUrl`. Owner responses use
  `/api/media/:assetId/view|download` paths instead.
- OG shell: `GET /api/index?__og=<publicId>` fetches `https://<host>/index.html`,
  injects escaped title/description/OG/Twitter meta (og:image = first image,
  derivative preferred, 24h presign). Non-live publications get generic meta so
  the SPA can show its expired/revoked state.
- `GET /api/health` → `{ok:true, db, storageConfigured}` (no secrets).
