# ENMO OS on Hostinger

ENMO OS can run on a Hostinger **Business Web Hosting** plan (or any Hostinger plan with Node.js web apps) instead of Render + Cloudflare Workers. The code is the same; only the packaging and settings differ.

| Piece | Where | Notes |
| --- | --- | --- |
| Web app | Hostinger Node.js web app **app.enmo.marketing** | `enmo-web.zip`: the standalone Next.js server. It also proxies `/v1/*` and `/files/*` to the API (`apps/web/src/server/node-proxy.ts`), as the Worker does on Cloudflare. |
| API + queue workers | Hostinger Node.js web app **api.enmo.marketing** | `enmo-api.zip`: one process with the workers and schedulers inside (`EMBEDDED_WORKER=true`). `start.mjs` runs `prisma migrate deploy` before booting. |
| Postgres | **Supabase** free plan, Frankfurt | Hostinger shared hosting only has MySQL. Supabase's free database stays on; Neon's free tier would run out of compute hours because the publish tick queries every minute. |
| Redis | **Redis Cloud** free plan, Frankfurt | 30 MB, no monthly command cap (idle BullMQ polling uses about a million commands a month). Eviction policy **noeviction**. |
| Files | Hostinger disk, `~/domains/api.enmo.marketing/storage` | `STORAGE_DRIVER=local` on a durable disk, served at `https://api.enmo.marketing/files/…`. Outside `hbuilds/`, which every deploy replaces. |

Hostinger web apps have no ffmpeg of their own, so the API upload brings one (see [Video](#video-ffmpeg)) and `VIDEO_ASSEMBLER=auto` uses the ffmpeg engine. Remotion's headless Chromium is not available.

## Build the uploads

```bash
node scripts/hostinger-package.mjs
```

It builds the API (`turbo run build --filter=@enmo/api...`) and the web app with `ENMO_WEB_TARGET=node` (standalone output, Next's gzip off so the proxied SSE stream is never held back), then writes `dist-hostinger/enmo-api.zip` and `dist-hostinger/enmo-web.zip`. They hold no `node_modules`: Hostinger runs `npm install` itself, so sharp, argon2 and the API's ffmpeg arrive built for its Linux. The API's also carries `fonts/`, the brand TTFs that sharp sets overlay text in (needs the font lookup from `moe/launch-ready`, which looks beside `dist` when the workspace packages aren't there). Each zip is 1–2 MB. `SKIP_BUILD=1` repackages the existing builds.

## Hostinger settings

hPanel → Websites → Add website → **Deploy Web App** → the domain → **Upload your files**:

| Setting | api.enmo.marketing | app.enmo.marketing |
| --- | --- | --- |
| Upload | `enmo-api.zip` | `enmo-web.zip` |
| Framework preset | Fastify (detected) | **Express**, not the detected Next.js: that preset would run `npm run start` as its build step |
| Node.js | 22.x | 22.x |
| Build and output settings | npm, entry file `start.mjs` | npm, entry file `start.mjs` |
| Environment variables | Import `dist-hostinger/api.public.env`, then your secrets | Import `dist-hostinger/web.public.env`, then `EDGE_PROXY_SECRET` |

Hostinger runs `npm install` and starts the entry file; there is no build step. Each app's dashboard has **Deployments** (upload a new zip there to deploy a new version), **Environment variables** (Import .env or one at a time; save, then **Redeploy**) and **Runtime logs**.

### Environment: api.enmo.marketing

Not secret:

```sh
NODE_ENV=production
LOG_LEVEL=info
API_PUBLIC_URL=https://api.enmo.marketing
APP_ORIGINS=https://app.enmo.marketing
COOKIE_DOMAIN=.enmo.marketing
COOKIE_SECURE=true
TRUST_PROXY=loopback,uniquelocal
EMBEDDED_WORKER=true
MEDIA_CONCURRENCY=1
BULLMQ_PREFIX=enmo
BULLMQ_DRAIN_DELAY_SEC=20
ANTHROPIC_MODEL=claude-sonnet-5
DAILY_TOKEN_CAP=2000000
VISUAL_PROVIDER=mock
PUBLISH_MODE=dry-run
STORAGE_DRIVER=local
ALLOW_LOCAL_STORAGE_IN_PRODUCTION=true
STORAGE_LOCAL_DIR=/home/<user>/domains/api.enmo.marketing/storage
META_GRAPH_VERSION=v26.0
TIKTOK_APP_AUDITED=false
```

Secret (paste them in hPanel yourself; never commit them):

```sh
# Supabase → Connect → Session pooler (IPv4), port 5432, plus ?sslmode=require&schema=enmo
DATABASE_URL=postgresql://postgres.<project-ref>:<password>@aws-0-eu-central-1.pooler.supabase.com:5432/postgres?sslmode=require&schema=enmo
# Redis Cloud → database → Connect: redis://default:<password>@<host>:<port>
REDIS_URL=redis://default:…@….redns.redis-cloud.com:…
# openssl rand -base64 32. Keep a copy in your password manager: losing it orphans every stored token.
TOKEN_ENC_KEY=…
# openssl rand -base64 48. The same value on both apps.
EDGE_PROXY_SECRET=…
# First boot only (remove afterwards). The password needs 12+ characters.
SEED_ADMIN_EMAIL=…
SEED_ADMIN_PASSWORD=…
# Optional: real agents instead of the mock LLM (LLM_PROVIDER then defaults to anthropic).
ANTHROPIC_API_KEY=…
```

Use Supabase's **session** pooler, not the transaction pooler (port 6543): `prisma migrate deploy` and the API's advisory locks need a session. The free plan's direct connection is IPv6-only, which Hostinger can't reach.

### Environment: app.enmo.marketing

```sh
API_ORIGIN=https://api.enmo.marketing
# secret, the same value as the API's
EDGE_PROXY_SECRET=…
```

## Video (ffmpeg)

The API's `package.json` in `enmo-api.zip` has one optional dependency, `ffmpeg-static` 5.2.0. When Hostinger runs `npm install`, that package downloads a static Linux x64 ffmpeg 6.0 (John Van Sickle's build, from the package's GitHub release `b6.0`, about 80 MB) into `node_modules/ffmpeg-static/ffmpeg`. Before the server starts, `start.mjs` restores the binary's execute bit, runs `ffmpeg -version` (5 s limit) and sets `FFMPEG_PATH` to it. The runtime log then has one of these lines:

- `ffmpeg: the bundled ffmpeg 6.0-static (…/node_modules/ffmpeg-static/ffmpeg)`: reels are joined with the overlays burned in, and the Lab can render clips.
- `ffmpeg: none (…), so videos keep their first clip and clips can't be rendered`: the download or the probe failed, and the reason is in the brackets. The API still starts, as it did before it had ffmpeg. Redeploy to try the download again.
- `ffmpeg: FFMPEG_PATH (…); the bundled ffmpeg is not used`: an `FFMPEG_PATH` set in hPanel takes precedence.

Once it works, `GET https://api.enmo.marketing/v1/capabilities` (signed in) reports `"videoAssembly": "ffmpeg"`.

Overlay words don't go through ffmpeg's `drawtext`, which draws some Arabic letters in Tajawal as boxes (ة and ر at the end of a word). sharp sets each line as a PNG with Pango and HarfBuzz, the same way it sets the words on still frames, and ffmpeg lays the PNGs over the video. The Lab's clip captions go through ffmpeg's `libass`, which in this build has HarfBuzz and FriBidi built in, so Arabic captions are shaped correctly too.

Why 5.2.0: it's the build we checked end to end for EnmoOS (Arabic and Latin reel overlays, Arabic clip captions, and the Hostinger install and boot, emulated). The newer 5.3.0 ships ffmpeg 7.0.2 without `drawtext`. EnmoOS no longer needs `drawtext`, and 5.3.0 passes the same real-ffmpeg tests, so moving to it is possible as a separate change with the same checks.

Licence: the binary is GPL-3.0 (it includes x264 and x265). The zip doesn't contain it, because npm downloads it on Hostinger's server, and the API only runs it as a separate program. If you ever put the binary in an upload you hand to someone else, the GPL's source-offer terms apply to that copy.

Memory and processes: Hostinger caps a web app's memory and its processes (threads count too). Left alone, ffmpeg starts threads for every CPU it sees, so every ffmpeg run is held to two threads per decoder and encoder and one per filtergraph. On a 16-CPU machine, a 6-second reel of three 1080×1920 scenes made with the bundled ffmpeg peaked at 173 threads and 1.1 GB before the cap, and at 30 threads and 520 MB after it. `MEDIA_CONCURRENCY=1` (in the environment above, default 4) lets only one render run at a time, so renders don't add up. Still frames for posts then render one at a time too.

What we can't test from here: Hostinger's actual limits. A long recording or a long reel may still hit them. ffmpeg then can't start or is stopped, and that render fails with ffmpeg's error.

## DNS (Cloudflare, the enmo.marketing zone)

`app` and `api` point at the Hostinger server, **DNS only** (grey cloud), so Hostinger can issue their certificates. The marketing site's records and Cloudflare Email Routing stay as they are.

## After the first deploy

1. `curl https://api.enmo.marketing/readyz` → `{"status":"ok","checks":{"database":true,"redis":true}}`. The runtime log should say `ffmpeg: the bundled ffmpeg 6.0-static (…)` (see [Video](#video-ffmpeg)).
2. Sign in at https://app.enmo.marketing with the seed admin, then remove `SEED_ADMIN_*` from the API's environment.
3. In the API's log, check that `remoteAddress` on a request through the app is your own IP (the app vouches for it with `X-Enmo-Client-IP`). If every request shows the same server address, `TRUST_PROXY` needs the hop Hostinger's proxy connects from.
