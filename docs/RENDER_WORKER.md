# The render worker: real images and video for EnmoOS on Hostinger

As deployed today, api.enmo.marketing cannot produce a single real image or video: `VISUAL_PROVIDER=mock` draws
placeholders, and a Hostinger web app has neither ffmpeg nor Chromium, so the video engine is the no-op one (a
reel goes out as its first clip, its text only in previews). This document changes that in three moves, without
leaving Hostinger:

1. **Files move to Cloudflare R2**, so two machines can share them.
2. **A render worker** on a machine that has ffmpeg and Chromium consumes the `media` queue (renders, platform
   frames, video assembly, clips, transcription) with the Remotion engine. The API keeps the `agents` and `ops`
   queues: `WORKER_QUEUES` splits them.
3. **Higgsfield renders the stills** (Soul v2); the Remotion engine moves them and sets the words, so a brief ends
   in an MP4.

Both processes run the same code from the same branch and read the same database, Redis and storage. Nothing
else about the deploy changes.

```
Hostinger web app api.enmo.marketing        Render worker (Docker, any Linux host)
  WORKER_QUEUES=agents,ops                    WORKER_QUEUES=media
  Manager, Strategist, Copywriter,            Higgsfield submits/polls, sharp frames,
  Visual Director (plans + reviews),          Remotion video assembly, clip cutting,
  QA, publishing ticks, sweeper               transcription
           │                                            │
           └────── Supabase · Redis Cloud · R2 ─────────┘
```

## What to prepare (owner's accounts)

### Cloudflare R2 (the `enmo.marketing` zone is already on Cloudflare)

1. R2 → **Create bucket** `enmo-assets`, location hint EU. In its settings:
   - **Custom domain**: `assets.enmo.marketing` (Cloudflare adds the DNS record itself). This is
     `R2_PUBLIC_BASE_URL`, the base of every asset URL.
   - **CORS policy**, so the web app can fetch files for "Download all" and the player:
     ```json
     [
       {
         "AllowedOrigins": ["https://app.enmo.marketing"],
         "AllowedMethods": ["GET", "HEAD"],
         "AllowedHeaders": ["Range"],
         "ExposeHeaders": ["Content-Length", "Content-Range", "ETag"],
         "MaxAgeSeconds": 86400
       }
     ]
     ```
2. **Create bucket** `enmo-private`, no custom domain, no public access. Client recordings, voice notes and the
   clips cut from them go here and are served only through the API to signed-in people
   (`R2_PRIVATE_BUCKET`).
3. R2 → **Manage R2 API Tokens** → Create: permission **Object Read & Write**, scoped to the two buckets. Keep the
   **Access Key ID** and **Secret Access Key**; the **Account ID** is on the R2 overview page.

### Higgsfield

1. Higgsfield console → API key: the key id and secret, written as one value `HIGGSFIELD_CREDENTIALS=<id>:<secret>`.
2. **Credit on the account.** Stills on `higgsfield-ai/soul/v2/standard` cost about $0.004 each (measured
   2026-09-28); a three-scene reel is about a cent of stills plus a few regenerations. Without credit every render
   fails with `403 not_enough_credits` and the post escalates.
3. Leave `HIGGSFIELD_VIDEO_MODEL` blank for now. The provider sends text-to-video requests, while the clips that
   met the Barada quality bar came from `kling-video/v3.0/pro/image-to-video` (a Soul still animated for 5 s,
   about $0.56 a clip), which needs the still first and a different request body: a code change, listed under
   "Next" below. Without a video model the Visual Director plans every scene as a still, and the Remotion engine
   gives it motion (a slow push) and the words.

### A machine for the worker

Any Linux host with Docker and at least 4 GB of memory (8 GB is comfortable): a Hostinger **KVM 2** VPS, a Render
Docker web service, or a machine of your own that stays on. One Remotion render takes 1 to 2 GB and a few CPU
seconds per second of video; the worker is idle between briefs.

## The switch, in order

The media queue must have exactly one consumer. Until the API is redeployed with `WORKER_QUEUES=agents,ops`, it
still takes render jobs itself and runs them with no engine, so start the worker **last**, or accept that one or
two renders in the overlap come out as placeholders.

### 1. api.enmo.marketing: environment (hPanel → the app → Environment variables), then **Redeploy**

Change or add:

```sh
WORKER_QUEUES=agents,ops
VISUAL_PROVIDER=higgsfield
HIGGSFIELD_CREDENTIALS=<key id>:<key secret>
HIGGSFIELD_IMAGE_MODEL=higgsfield-ai/soul/v2/standard
HIGGSFIELD_MAX_IN_FLIGHT=2
VIDEO_ASSEMBLER=remotion
STORAGE_DRIVER=r2
R2_ACCOUNT_ID=<account id>
R2_ACCESS_KEY_ID=<access key id>
R2_SECRET_ACCESS_KEY=<secret access key>
R2_BUCKET=enmo-assets
R2_PRIVATE_BUCKET=enmo-private
R2_PUBLIC_BASE_URL=https://assets.enmo.marketing
SERVE_LOCAL_FILES=true
```

Keep `STORAGE_LOCAL_DIR` as it is: with `SERVE_LOCAL_FILES=true` the API keeps serving the files already on
its disk (logos, the clients' shelf files, every take made so far) at the URLs their rows carry, while every new
file goes to R2. Remove `ALLOW_LOCAL_STORAGE_IN_PRODUCTION` (it only applies to the local driver). Everything
else stays.

Why the API names `VIDEO_ASSEMBLER=remotion` when it never renders: the Manager's QA gate and the status the web
app shows read the API's own engine. With `remotion` named, QA stops demanding a first clip long enough to go out
alone, and the Developer page stops saying "First clip only". The API never loads Remotion, because `media` is
not in its `WORKER_QUEUES`.

### 2. The worker

On the worker machine:

```sh
git clone https://github.com/salaheddinjarjour-ai/EnmoOs.git enmo && cd enmo
git checkout claude/new-session-cwfhi7            # the deploy branch
cp deploy/worker/worker.env.example deploy/worker/worker.env
nano deploy/worker/worker.env                     # the same secrets as the API; see the comments in the file
docker compose -f deploy/worker/compose.yaml up -d --build
docker compose -f deploy/worker/compose.yaml logs -f
```

The first build takes several minutes (it installs the workspace, builds the API bundle and the Remotion bundle,
and downloads Chrome Headless Shell). The log ends with `queue workers started` and `queues: ["media"]`.

`deploy/worker/worker.env` differs from the API's environment only in its role:

| Variable                      | Worker            | API (Hostinger)  |
| ----------------------------- | ----------------- | ---------------- |
| `WORKER_QUEUES`               | `media`           | `agents,ops`     |
| `SCHEDULERS_ENABLED`          | `false`           | `true` (default) |
| `FFMPEG_PATH`                 | `/usr/bin/ffmpeg` | unset            |
| `REMOTION_BROWSER_EXECUTABLE` | unset             | unset            |
| `MEDIA_CONCURRENCY`           | `2`               | irrelevant       |
| `SERVE_LOCAL_FILES`           | unset             | `true`           |
| `EMBEDDED_WORKER`             | irrelevant        | `true`           |

Everything shared (database, Redis, `BULLMQ_PREFIX`, `TOKEN_ENC_KEY`, Anthropic, Higgsfield, R2, publish mode)
must be byte-for-byte the same on both, or they are two systems that happen to share a database.

To update the worker after a merge to the deploy branch: `git pull`, then the same `up -d --build`.

### 3. Check

1. https://app.enmo.marketing/developer → Status: **Images** reads `higgsfield`, and the "First clip only" and
   "Placeholder images" notices are gone.
2. Start a brief with one Reel. In ENMO Lab the takes are real Soul renders, and the post's video tab plays the
   assembled MP4 (its URL starts with `https://assets.enmo.marketing/`). In the worker's log: `video.assemble`
   with `assembler: "remotion"`.
3. Open an older client's shelf file or logo: still served, from `https://api.enmo.marketing/files/…`.

### Rollback

Put the API's environment back (`VISUAL_PROVIDER=mock`, `VIDEO_ASSEMBLER=auto`, `STORAGE_DRIVER=local`,
`ALLOW_LOCAL_STORAGE_IN_PRODUCTION=true`, remove `WORKER_QUEUES`, `SERVE_LOCAL_FILES` and the R2 variables),
Redeploy, and `docker compose -f deploy/worker/compose.yaml down` on the worker. Files written to R2 in between
stay at their R2 URLs and keep working; nothing on the Hostinger disk was touched.

## Costs and limits worth knowing

- **Higgsfield** runs about two renders at a time on a small top-up (`HIGGSFIELD_MAX_IN_FLIGHT=2`); the queue
  holds the rest. Stills about $0.004; Kling image-to-video about $0.56 per 5 s clip once wired in.
- **Remotion** is free for a company of up to 3 people; beyond that it needs a company licence
  (`REMOTION_LICENSE_KEY`, remotion.dev/license).
- **R2**: 10 GB stored and all egress free on the free tier; the Barada test renders are megabytes.
- **The old files** stay on the Hostinger disk. Moving them into R2 later (so `SERVE_LOCAL_FILES` can go) is a
  copy with the same keys plus a URL rewrite on the rows that carry `https://api.enmo.marketing/files/`; it is
  optional and not part of this change.

## Next (code, after this lands)

- **Video clips per scene**: a `VIDEO` shot renders its Soul still first, then animates it with
  `kling-video/v3.0/pro/image-to-video` (body `prompt`, `image_url`, `duration`, `sound: "off"`), the still
  becoming the poster. Then `HIGGSFIELD_VIDEO_MODEL` can be set.
- **The finished video as the Lab's first-class object**, with Approve and Request changes on it, and the brief
  thread ending on the playable card rather than status lines.
