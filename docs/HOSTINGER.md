# ENMO OS on Hostinger web apps (retired)

> Retired on 30 Nov 2026: production moved to the Hostinger VPS ([VPS.md](VPS.md)). This page describes the old Node.js web app setup, kept for reference until those apps are deleted.

ENMO OS can run on a Hostinger **Business Web Hosting** plan (or any Hostinger plan with Node.js web apps) instead of Render + Cloudflare Workers. The code is the same; only the packaging and settings differ.

| Piece | Where | Notes |
| --- | --- | --- |
| Web app | Hostinger Node.js web app **app.enmo.marketing** | `enmo-web.zip`: the standalone Next.js server. It also proxies `/v1/*` and `/files/*` to the API (`apps/web/src/server/node-proxy.ts`), as the Worker does on Cloudflare. |
| API + queue workers | Hostinger Node.js web app **api.enmo.marketing** | `enmo-api.zip`: one process with the workers and schedulers inside (`EMBEDDED_WORKER=true`). `start.mjs` runs `prisma migrate deploy` before booting. |
| Postgres | **Supabase** free plan, Frankfurt | Hostinger shared hosting only has MySQL. Supabase's free database stays on; Neon's free tier would run out of compute hours because the publish tick queries every minute. |
| Redis | **Redis Cloud** free plan, Frankfurt | 30 MB, no monthly command cap (idle BullMQ polling uses about a million commands a month). Eviction policy **noeviction**. |
| Files | Hostinger disk, `~/domains/api.enmo.marketing/storage` | `STORAGE_DRIVER=local` on a durable disk, served at `https://api.enmo.marketing/files/…`. Outside `hbuilds/`, which every deploy replaces. |

Each upload carries `build.json`: the commit it was packaged from and when. Developer → Health shows it, and every server event is marked with it, so what is live can be read from inside the app. `start.mjs` also leaves `boot-report.json` beside itself: the result of this start's migrations and ffmpeg check, and every earlier start that stopped before the API came up. The API records them once it is running (Developer → Health → Recent events) and clears the failed ones from the file.

Not available on Hostinger web apps: a system ffmpeg and Remotion's headless Chromium. `enmo-api.zip` therefore installs a static ffmpeg (`@ffmpeg-installer/linux-x64`, about 70 MB on disk), and `start.mjs` checks that it can do a tiny real assembly with the options the real one uses, then sets `FFMPEG_PATH`: a video comes out as an MP4 of all its scenes, stills pushing slowly and the words burned in, one at a time on two threads. If the binary won't run, the API stays on the no-op assembler. If the host kills a render, a video whose first scene is real video stays that first clip, labelled as that, with an alert; a video made of stills goes to people, since a still can't stand in for it. `VIDEO_ASSEMBLER=noop` turns it off. For real renders the `media` queue runs on a separate **render worker** with Remotion and Higgsfield, and the API keeps `agents,ops`: see [`RENDER_WORKER.md`](RENDER_WORKER.md), which lists every setting to change here.

## Automatic deploys

Every merge to the repository's default branch goes live by itself once CI has passed on it: `.github/workflows/deploy-hostinger.yml` runs `scripts/hostinger-package.mjs`, then `scripts/hostinger-deploy.mjs`, which uploads and builds the API, checks `/readyz`, then does the same for the web app. A failed CI run deploys nothing, and a failed build leaves the running version in place and fails the workflow.

It needs one repository secret, `HOSTINGER_API_TOKEN` (hPanel → [Account → API](https://hpanel.hostinger.com/profile/api)); without it the workflow skips with a notice. Environment variables stay in hPanel, and migrations run when the API starts, so a merge that needs a new variable needs it set before merging. To redeploy by hand, run the workflow from the Actions tab.

Render (`render.preview.yaml`) and Cloudflare (`enmo-web` Workers Builds) are not the live site. They only follow the same branch if those services are still connected.

## Build the uploads

```bash
node scripts/hostinger-package.mjs
```

It builds the API (`turbo run build --filter=@enmo/api...`) and the web app with `ENMO_WEB_TARGET=node` (standalone output, Next's gzip off so the proxied SSE stream is never held back), then writes `dist-hostinger/enmo-api.zip` and `dist-hostinger/enmo-web.zip`. They hold no `node_modules`: Hostinger runs `npm install` itself, so sharp and argon2 arrive built for its Linux. The API's also carries `fonts/`, the brand TTFs that sharp sets overlay text in (needs the font lookup from `moe/launch-ready`, which looks beside `dist` when the workspace packages aren't there). Each zip is 1–2 MB. `SKIP_BUILD=1` repackages the existing builds.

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
BULLMQ_PREFIX=enmo
BULLMQ_DRAIN_DELAY_SEC=20
ANTHROPIC_MODEL=claude-sonnet-5-5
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

### Transcripts

Without a transcription service the API uses its stand-in (`TRANSCRIPTION_PROVIDER` defaults to `mock`). It never opens the file: footage and voice notes come back "transcribed" in seconds with sample sentences nobody said. The app labels them (**Sample transcript** on the Footage shelf, and Developer → Status → Runtime → Transcripts), but clips and briefs cut from them are not real. For real transcripts, add to the API's environment and redeploy:

```sh
TRANSCRIPTION_PROVIDER=openai
# The API base; EnmoOS appends /audio/transcriptions. OpenAI, or a Whisper server with the same API (https).
TRANSCRIPTION_API_URL=https://api.openai.com/v1
# secret: paste it in hPanel, never commit it
TRANSCRIPTION_API_KEY=…
# optional; whisper-1 when left out
TRANSCRIPTION_MODEL=whisper-1
```

- The API refuses to start with `TRANSCRIPTION_PROVIDER=openai` and no URL or key. Once it runs, Developer → Status → Runtime → Transcripts says "OpenAI-compatible service". The recordings' sound is sent to that service.
- Video needs ffmpeg (`FFMPEG_PATH`) to take its sound out, and Hostinger web apps have none: without it a footage transcript fails with "Transcribing video needs ffmpeg…". Voice notes and audio files up to 24 MB go to the service as they are.
- Transcripts made before the switch stay samples. Open **Transcript, clips and note** on the recording's card and press **Transcribe again**. That also corrects the length the card shows: older versions stored the sample's length as the recording's. The length is now read from the file's header (MP4, MOV, M4A, WebM, MKV), else taken from the service. Clips found in a sample transcript keep their "sample transcript" line after that, because their times were invented.
- GET `/v1/capabilities` reports the transcription mode, and the upload list says who wrote each transcript. Deploy the API before the web app. A web app that runs ahead of its API still loads, and Developer → Status shows Transcripts as "Not reported" until both run the same version.

## DNS (Cloudflare, the enmo.marketing zone)

`app` and `api` point at the Hostinger server, **DNS only** (grey cloud), so Hostinger can issue their certificates. The marketing site's records and Cloudflare Email Routing stay as they are.

## After the first deploy

1. `curl https://api.enmo.marketing/readyz` → `{"status":"ok","checks":{"database":true,"redis":true}}`.
2. Sign in at https://app.enmo.marketing with the seed admin, then remove `SEED_ADMIN_*` from the API's environment.
3. In the API's log, check that `remoteAddress` on a request through the app is your own IP (the app vouches for it with `X-Enmo-Client-IP`). If every request shows the same server address, `TRUST_PROXY` needs the hop Hostinger's proxy connects from.

## Real renders: the render worker

api.enmo.marketing cannot render video (no ffmpeg, no Chromium) and, with `VISUAL_PROVIDER=mock`, draws placeholders instead of images. [`RENDER_WORKER.md`](RENDER_WORKER.md) moves the `media` queue to a worker on a machine that can, puts the files in Cloudflare R2 so both machines see them, and turns Higgsfield on. The API's own environment then changes to:

```sh
WORKER_QUEUES=agents,ops
VISUAL_PROVIDER=higgsfield
HIGGSFIELD_CREDENTIALS=<key id>:<key secret>
HIGGSFIELD_IMAGE_MODEL=higgsfield-ai/soul/v2/standard
HIGGSFIELD_MAX_IN_FLIGHT=2
VIDEO_ASSEMBLER=remotion
STORAGE_DRIVER=r2
R2_ACCOUNT_ID=…
R2_ACCESS_KEY_ID=…
R2_SECRET_ACCESS_KEY=…
R2_BUCKET=enmo-assets
R2_PRIVATE_BUCKET=enmo-private
R2_PUBLIC_BASE_URL=https://assets.enmo.marketing
SERVE_LOCAL_FILES=true
```

`STORAGE_LOCAL_DIR` stays as it is (the files already on this disk are still served from it); `ALLOW_LOCAL_STORAGE_IN_PRODUCTION` can go. The order of the switch, the worker's own environment and the rollback are in the worker doc.

## After each deploy

Send one brief and check the Manager could read it (it spends one intake call, then archives the campaign):

```sh
read -rs SMOKE_PASSWORD && export SMOKE_PASSWORD   # typed, so it stays out of the shell history
SMOKE_API_URL=https://api.enmo.marketing SMOKE_ORIGIN=https://app.enmo.marketing \
SMOKE_EMAIL=<an admin's email> node scripts/smoke-brief.mjs
```

`PASS` means the intake's last attempt was accepted. On `FAIL` it prints each attempt, with the provider's error when the call failed.
