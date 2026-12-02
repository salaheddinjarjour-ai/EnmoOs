# ENMO OS on the Hostinger VPS

Since 30 Nov 2026 everything ENMO OS runs serves from one Hostinger KVM VPS, `srv2190874.hstgr.cloud`
(2.24.153.47, Ubuntu 24.04, 1 vCPU, 4 GB RAM plus 4 GB swap). It replaced the two Hostinger Node.js
web apps and the Render preview. The database (Supabase) and Redis (Redis Cloud) are unchanged.

| Piece | Where |
| --- | --- |
| `api.enmo.marketing` | Caddy → `127.0.0.1:4000`, systemd `enmo-api`: the API, the `agents` and `ops` queues and the schedulers. Runs `prisma migrate deploy` before it starts. |
| Media worker | systemd `enmo-worker`: the `media` queue (renders, frames, Remotion video). |
| `app.enmo.marketing` | Caddy → `127.0.0.1:3000`, systemd `enmo-web`: the standalone Next.js server, which proxies `/v1/*` and `/files/*` to the API on loopback. |
| Files | `/srv/enmo/shared/storage` (`STORAGE_DRIVER=local`), served at `https://api.enmo.marketing/files/…`. |
| Settings | `/srv/enmo/shared/api.env` (API and worker) and `/srv/enmo/shared/web.env`, mode 600, never in git. Per-process overrides: `api.role.env`, `worker.role.env`. |
| Releases | `/srv/enmo/releases/<commit>`, built on the server; `/srv/enmo/current` points at the live one. |
| HTTPS | Caddy (`/etc/caddy/enmo.caddy`, imported by `/etc/caddy/Caddyfile`), certificates from Let's Encrypt. |
| DNS | Cloudflare, zone `enmo.marketing`: `api` and `app` are A records to 2.24.153.47, **DNS only**. |

The VPS also hosts CIMA's WhatsApp service (`wa.cima-trade.com`, port 3001, its own Caddy block). ENMO's
files never touch it.

The files under [`deploy/vps`](../deploy/vps) are the server's copies: the systemd units, the Caddy
block, `activate`, `build` and `reset-link` (installed in `/srv/enmo/bin`) and `watch-campaign.mjs`, a read-only
progress check for the newest campaigns.

## Deploy

```bash
scripts/deploy-vps.sh <ssh-host>
```

It ships the committed `HEAD` with `git archive`, builds it on the server (`/srv/enmo/bin/build`, about
two minutes), switches `current` to it and restarts the three services, then waits for `/readyz`. It
keeps the three newest releases. To roll back, point `current` at the one before:

```bash
ssh <ssh-host> /srv/enmo/bin/activate <earlier-commit>
```

A change that needs a new setting needs it added to `/srv/enmo/shared/api.env` before the deploy.

## Content settings in use

| Setting | Value | Why |
| --- | --- | --- |
| `HIGGSFIELD_IMAGE_MODEL` | `marketing-studio/image/flare` | GPT Image 2.5 Flare: 2k renders that follow the prompt; takes up to 16 reference pictures. |
| `HIGGSFIELD_IMAGE_QUALITY` | `high` | `xhigh` and `max` exist; try them on one brief before raising it for everyone. |
| `HIGGSFIELD_VIDEO_MODEL` | `kling-video/v3.0/pro/image-to-video` | Each reel scene's approved still is animated (3–15 s, no sound: ENMO lays the music bed). |
| `VIDEO_ASSEMBLER` | `remotion` | Renders the Visual Director's designed reel: kinetic captions, cuts, music bed, the logo on the end card. |
| `AGENT_MODEL_STRATEGIST`, `AGENT_MODEL_COPYWRITER` | `claude-opus-5-5` | The other agents stay on `ANTHROPIC_MODEL` (Sonnet 5.5). |
| `AGENT_EFFORT_COPYWRITER` | `high` | |

**Client photos as references.** Drop real product photos into the client's Footage shelf and write
a note on each saying what it shows ("Our clear 500 micron PET roll, product photo"). Only pictures
with a note are offered to the Visual Director, which passes up to three to a shot that shows that
product; Flare then keeps the real product's look. Finished designs (covers, slides with words) are
never offered, so leave their notes empty.

Remotion needs a company license once more than three people work at the company
([remotion.dev/license](https://www.remotion.dev/license)); set `REMOTION_LICENSE_KEY` when there is one.

## Locked out

Someone who forgot their password asks from the sign-in page ("Forgot your password?"). An admin sees
it in the bell and under Admin, presses **Reset password**, types their own password and sends the
one-time link on. It works once, for an hour, and using it signs the person out everywhere.

An admin can't make a link for themself. When no other admin can either, make one on the server:

```bash
ssh <ssh-host> /srv/enmo/bin/reset-link --email <email>
```

The link is the only thing on stdout. The audit log records it as made by the server.

## Logs and checks

```bash
ssh <ssh-host> journalctl -u enmo-api -u enmo-worker -f -o cat
ssh <ssh-host> 'su enmo -c "node --no-warnings --env-file=/srv/enmo/shared/api.env /srv/enmo/bin/watch-campaign.mjs"'
```
