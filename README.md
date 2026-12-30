# SnaPTAV

**Create anything. Generate one link. Share everywhere.**

SnaPTAV is a lightweight multimedia publishing platform. A creator builds a page
from exactly four block types — **Text, Image, Audio, Video** — previews it,
publishes it, and gets one clean URL (`/p/<id>`) to share anywhere. Recipients
open the link in any browser: no account, no install. They can read, view
galleries, play audio/video, and **download the original files** (individual
images, a whole gallery as ZIP, audio, video).

## Features

- **Template starts** — optional starter compositions for professional CVs, modern profiles, editorial articles, project showcases and event invitations. Templates seed normal editable per-section text/image blocks (CVs include a profile-photo block and mailto/tel contact links) and save the chosen template ID with the publication; choosing Blank removes styling without touching content, and templates cannot be applied over a live published page. The public renderer, editor preview and editor canvas apply the same presentation, in light and dark themes. Creators can add any of the four content types, reorder, replace or remove sections, and publish through the existing publication pipeline.
- **Recipient print / PDF** — public pages include a print action that opens the browser print dialog; recipients can choose “Save as PDF”. Print styles hide only site chrome and media/download controls — the publication header, profile photo and gallery images print, carousels unwrap, and link URLs are shown.

- **Editor** — title, bordered *+ Add content*, Preview, Appearance
  (System/Light/Dark, persisted locally, never forced on recipients), Publish.
  Every block supports edit, reorder (drag + accessible up/down), duplicate,
  delete. Mobile-first, minimal UI.
- **Text** — rich text (headings, paragraphs, bold/italic/underline, lists,
  alignment, links, blockquotes) stored as a structured, sanitised node model.
  Arbitrary HTML is never rendered.
- **Image** — multi-upload, camera capture, reorder, captions/descriptions,
  grid/carousel/stack layouts, lightbox. A client-generated optimised
  derivative is used for viewing; the **original is always retained** for
  download.
- **Audio** — upload or record in-browser (MediaRecorder: status, duration,
  preview, retake, confirm), title/description/cover, real player
  (play/pause/seek/time/volume/speed/download).
- **Video** — upload or record with the camera, title/description, poster
  frame capture or thumbnail upload, real player
  (play/pause/seek/volume/fullscreen/speed/download).
- **Drafts** — backend-persisted, debounced autosave with saving/saved state,
  refresh recovery, optimistic-concurrency version check (no silent overwrite).
- **Publishing** — secure unpredictable public IDs, `/p/<id>` URLs, copy link +
  Web Share API, Open Graph / Twitter metadata injected server-side for
  crawlers, same renderer for preview and published pages.
- **Lifespan & access** — 1 hour / 24 hours / 3 days / 7 days / 30 days /
  permanent. Expiry and revocation are enforced server-side on the public page,
  media, download and ZIP endpoints. Deletion removes the publication and its
  stored media (originals + derivatives), except assets still referenced by
  another of the owner's publications. Revocation/deletion cannot erase files
  recipients already downloaded or cached.
- **Accounts** — register/sign-in/sign-out, bcrypt password hashing, httpOnly
  cookie session, rate-limited auth, backend ownership enforcement on every
  creator endpoint, enumeration-safe password reset (hashed, single-use,
  expiring tokens; email sent only if SMTP is configured).
- **Downloads** — originals at original quality/format, meaningful filenames,
  `Content-Disposition: attachment` via short-lived presigned URLs issued only
  after publication access checks. Gallery ZIP is a real server-side stream of
  the originals.

## Architecture

One repository, one deployable app:

| Layer | Choice |
|---|---|
| Frontend | React 18 + Vite + TypeScript + Tailwind CSS v4 (`src/`) |
| Backend | Node + Express + TypeScript (`server/`), exposed on Vercel as a serverless function (`api/index.ts`); `server/index.ts` is the local dev entry |
| Database | PostgreSQL (Neon) — `users`, `publications`, `blocks`, `media_assets`, `password_resets`; auto-migrates `CREATE TABLE IF NOT EXISTS` on first use, `npm run migrate` runs it explicitly |
| Media storage | S3-compatible object storage (Neon Object Storage, path-style, private bucket) |

**Uploads bypass the serverless body limit.** The API authorises and validates
(auth, category, MIME allowlist, size caps), then issues a short-lived presigned
PUT URL; the browser uploads directly to storage with progress/retry; a confirm
endpoint HEAD-verifies size/type before the asset is marked stored. Object URLs
are never permanent: viewing uses short-lived presigned GETs, downloads are
issued only after access checks.

Upload caps: image 20 MB, audio 50 MB, video 200 MB,
derivative/thumbnail/poster/cover 5 MB.

### Infrastructure trade-offs (free-tier route)

Chosen because it is genuinely free with no card verification, using accounts
already connected:

- **Vercel (Hobby)** hosts the SPA + API functions. Limits: ~4.5 MB function
  request body (hence presigned direct uploads), function duration cap
  (60 s configured; very large gallery ZIPs stream within that window),
  bandwidth/build quotas, in-memory rate limiting is per-instance.
- **Neon (Free)** provides Postgres and S3-compatible object storage in
  `aws-us-east-2`. Limits: small compute/storage quotas, database may suspend
  when idle (first request cold-starts), storage/bandwidth quotas apply.
  A dedicated `snaptav` database and `snaptav-media` bucket isolate this app
  from other projects on the same Neon project/branch.
- Alternatives considered: Render/Railway for a long-lived Express server
  (Render requires card verification), Cloudflare R2 + Pages (another account
  and storage setup), a VPS (cost/maintenance). The code only needs
  Postgres + any S3-compatible bucket + Node, so moving is a config change:
  set the env vars below on any host and run `npm start` behind a static host
  for `dist/`, or keep the Vercel function layout.

## Environment variables

Names only — values live in the host's environment settings (sensitive where
secret), never in this repo. See `.env.example`.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` (alias `DB_URL`) | Postgres connection URI (pooled for serverless) |
| `SESSION_SECRET` (alias `JWT_SECRET`) | Session/JWT signing secret, long random |
| `APP_URL` | Public base URL, e.g. `https://your-app.vercel.app` |
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` | Object-storage credential (aliases `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY`) |
| `AWS_ENDPOINT_URL_S3` (alias `S3_ENDPOINT`) | S3 endpoint (omit for AWS S3) |
| `AWS_REGION` (alias `S3_REGION`) | Storage region |
| `AWS_BUCKET` (alias `S3_BUCKET`) | Private bucket name; CORS must allow `GET/PUT/HEAD` from the app origin (presigned URLs still gate access) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Optional. Password-reset email. Without SMTP, reset tokens are created but no email is sent. |

## Local development

```bash
npm install
cp .env.example .env   # fill in your own values
npm run migrate        # create tables
npm run dev:api        # API on :8787
npm run dev            # Vite on :5173, proxies /api
```

## Tests

```bash
npm test          # vitest: auth, IDOR, expiry/revoke/delete, upload validation,
                  # text sanitisation, ordering, ZIP contents, OG (in-memory store,
                  # isolated from production DB)
npm run typecheck
npm run build
```

## Deployment (Vercel + Neon)

1. Create the Postgres database and a private S3 bucket (path-style if Neon);
   set bucket CORS for `GET/PUT/HEAD`.
2. Create/link the Vercel project to this repo (framework: Vite; `vercel.json`
   in the repo defines build, function duration and rewrites, including
   `/p/:id` → OG-injecting handler).
3. Set the environment variables above in Vercel (mark secrets sensitive).
   `APP_URL` must be the production URL.
4. Run `npm run migrate` once against the production `DATABASE_URL`
   (the API also auto-migrates on first use).
5. Deploy (push to `main` if Git-connected) and verify `/api/health`,
   registration, publishing, a public `/p/<id>` page and downloads.

## Data retention & deletion

Drafts and publications persist until the owner deletes them. Expiry/revocation
stop all public serving (page, media, downloads, ZIP) immediately. Deletion
removes the publication, its blocks, and its media objects (originals and
derivatives) from storage, except assets still referenced by another of the
owner's publications. Backups/retention of the underlying Neon project are
governed by that provider's plan. Files already downloaded by recipients cannot
be recalled.

## Known limitations

- No SMTP configured by default → password-reset email is not sent until SMTP
  env vars are set (token flow itself is complete).
- Auth rate limiting is in-memory per serverless instance.
- Gallery ZIP streams within the function duration limit; extremely large
  galleries may need a background job on a paid tier.
- Image derivatives/posters are generated client-side (canvas); no server-side
  transcoding, so video playback uses the original file (progressive download).
- Captions/subtitles for video are not supported in this release.
- Free-tier quotas (Vercel bandwidth/functions, Neon compute/storage) bound
  scale; see trade-offs above.
