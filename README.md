# ENMO OS

**The autonomous marketing department behind Enmo** (internal platform, `app.enmo.marketing`).

ENMO OS takes over the repetitive 70% of content production: briefing, drafting, formatting,
scheduling and reporting. That leaves the team's hours for strategy and client relationships. Seven
Claude agents, **the Arsenal**, do the work. You chat a brief ("Ramadan campaign for the coffee
client, 12 posts, push the iced line"). The Manager asks one consolidated question and proposes a
plan. Once you approve the plan, the specialists write copy, direct visuals and adapt them for
Instagram, Facebook and TikTok. Every post goes through the client's approval chain, then publishes
at the best slot. After that, results are scored against the account's baseline, and what the
agents learn goes into the next brief.

- **Human-approved, always.** Nothing publishes without passing the configured approval chain. The
  only shortcut is a logged one-click "approve all".
- **Every client, one brain.** Brand voice, banned words, visual style and performance history are
  kept per client.
- **It gets smarter weekly.** Metrics come back from the platforms, every post is scored, and the
  learnings shape the next strategy call.

The team works in six screens: Command Center, The Brief (chat), Calendar, The Vault, Clients &
Admin, and the Approvals Queue. Roles are ADMIN, MANAGER and EDITOR. Clients never log in.

| Agent               | Job                                                                      |
| ------------------- | ------------------------------------------------------------------------ |
| **Manager**         | Clarifies the brief, emits the task graph, runs QA, routes approvals     |
| **Strategist**      | Goals → angles, pillars and hooks, informed by past learnings            |
| **Copywriter**      | Captions, scripts, on-screen text and CTAs, as strict JSON               |
| **Visual Director** | Shot lists and provider prompts; reviews renders, regenerates weak takes |
| **Adapter**         | One master asset → 9:16, 4:5, 1:1 and carousel frames                    |
| **Analyst**         | Weekly scoring against the baseline, and LearningLog takeaways           |
| **Publisher**       | Meta Graph and TikTok uploads at the best slots; confirms live URLs      |

Product spec: [`docs/MASTER_PLAN.md`](docs/MASTER_PLAN.md). Engineering design, phase plan and
version pins: [`docs/DESIGN.md`](docs/DESIGN.md).

## Status

The build goes one phase at a time, and each phase is verified against its exit criteria. Meta,
TikTok and Higgsfield are coded against their real APIs. Until credentials exist they run in
mock or dry-run mode.

| Phase              | Ships                                                                                                                                                                                  | Exit criteria                                          | Status   |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | -------- |
| 1 · Foundation     | Monorepo, full Prisma schema, auth + RBAC, invites, client CRUD (brand voice, visual style, banned words, approval chain), Command Center shell, Render + Cloudflare deploy config, CI | Log in, create a client, see the dashboard             | **Done** |
| 2 · First words    | Brief chat, Manager intake/plan, task graph, BullMQ, Copywriter, approvals (text only)                                                                                                 | Brief → caption drafts → approve in the UI             | **Done** |
| 3 · Eyes           | Visual provider abstraction + MockProvider, Visual Director, Vault, asset versioning                                                                                                   | Brief → approvable post card with a placeholder visual | **Done** |
| 4 · Go live (Meta) | Meta Graph publishing, Publisher agent, Calendar + slot optimizer, Approvals Queue                                                                                                     | An approved post publishes itself to IG/FB             | **Done** |
| 5 · Everywhere     | TikTok publishing, Adapter agent, Higgsfield provider                                                                                                                                  | One brief → three platforms, in native formats         | **Done** |
| 6 · The loop       | Metrics pull, Analyst, LearningLog, Strategist, growth dashboard                                                                                                                       | Content visibly improves week over week                | **Done** |

Phase 6 proves the loop closes on **synthetic data only**: dry-run posts, the mock LLM and
SyntheticMetrics, whose bias (hooks under 1.2s earn about 3× the engagement) was put there to be
learned. Whether real content improves can only be measured once live accounts are connected.

### Phase 1: what works today

- **Sign-in and sessions.** Email + password (argon2id). The API sets an httpOnly `enmo_session`
  cookie (SameSite=Lax; `Secure` and `Domain` from config) and stores only the token's sha256.
  Sessions roll forward while in use and expire after `SESSION_TTL_DAYS` idle. Sign-in is limited
  to 10 attempts per minute per IP and 5 per email. Every failure gets the same 401 and an audit
  row. Users can change their password, which signs out their other sessions.
- **Team and RBAC.** ADMIN, MANAGER and EDITOR follow the capability matrix in
  `packages/shared/src/rbac.ts`. Every API route declares its rule, and the API refuses to boot if
  one doesn't. The web app hides what a role can't do, but the API is what enforces it. ADMINs
  invite teammates with a one-time `/invite/<token>` link (7 days, no email is sent), change roles,
  and deactivate or reactivate accounts. Deactivating someone ends their sessions. Nobody can demote
  or deactivate themselves or the last active ADMIN. `GET /v1/audit` lists the audit trail.
- **Clients.** Create, edit and archive clients: name and slug, time zone, brand voice, visual
  style tokens (palette, typography, keywords, lighting, imagery, things to avoid, overlay
  placement), banned words, enabled platforms and the approval chain (1–5 steps, each with roles
  and/or named approvers and 1–3 approvals needed). The API refuses a chain with a step fewer
  active teammates can approve than it asks for (nobody decides a step twice, so it could never
  complete). Anyone who reads clients can list the team by name and role (`GET /v1/users/directory`)
  to pick or see named approvers. If a deactivation or role change later leaves a chain short, the
  change still goes through: the audit row lists the stalled chains, and the Team screen and the
  client's Approval chain tab flag them. ADMINs can connect social accounts by pasting a
  token. Tokens are stored AES-256-GCM encrypted (`TOKEN_ENC_KEY`) and never returned. "Check"
  confirms a token still decrypts and hasn't expired.
- **Web.** Login, invite accept, the Command Center shell (one tab per client over the "The Arsenal
  is idle. Give it a brief." empty state), the Clients roster and per-client settings tabs, and
  Admin → Users. Calendar, The Vault and the Approvals Queue are labelled placeholders until their
  phases land.
- **Ops.** `GET /healthz` (liveness) and `/readyz` (Postgres + Redis). `render.yaml` defines the
  API, the worker and Postgres. `wrangler.jsonc` and `worker.ts` define the Cloudflare Worker with
  its keep-alive cron. CI runs lint, typecheck, test, build, `build:cf`, the smoke test and
  Playwright.

### Phase 2: what works today

A chat brief becomes approved caption drafts, text only, end to end.

- **The Brief (chat).** Start a campaign from **The Brief** with one message, optionally picking the
  client ("Ramadan campaign for the coffee client, 12 posts, push the iced line"). The Manager reads
  the whole thread and asks at most **one** consolidated clarifying question, naming every gap at
  once. After that the intake runs under a brief-only contract, so remaining gaps become written
  assumptions on the locked brief and a second question is impossible (`Campaign.clarifyCount`).
- **Plan before spend.** The Manager turns the brief into a task graph (write → QA per post for
  now, `PIPELINE_ACTIONS=write,qa`). Code validates the graph (acyclic, one node per action per
  post, mix, platforms and dates inside the window) and prices it: the plan card shows the summary,
  every planned post, and a token and dollar estimate against today's remaining budget. Nothing is
  generated until a MANAGER or ADMIN approves the plan. Anyone can request changes: the note is
  passed to the Manager verbatim and comes back as version n+1, and the old version is marked
  superseded.
- **Drafting.** Approving creates the posts and their agent tasks in one transaction. The task
  graph is scheduled from Postgres, and each ready task runs as a BullMQ `task.run` job on the
  `agents` queue. The Copywriter answers in strict JSON checked against its contract (the right
  shape per post type, scene timing, hook by 3s, caption and hashtag limits, one caption per
  platform, no banned words). An invalid reply gets two corrective retries with the zod issues fed
  back, then escalates. Every attempt is an `AgentRun` row, and tokens are counted per UTC day.
- **QA and approval.** Manager QA reviews each draft with the automated checks and may send it
  back once for an automatic revision (`MAX_QA_REVISIONS`). A draft that still uses a banned word
  never reaches a person. Passing drafts open an approval round against a snapshot of the client's
  chain, and a post card lands in the thread.
- **Live progress.** `GET /v1/events` streams over SSE: one progress line per plan updated in place
  (`Copywriter ✓ 12/12 …`), agent status, post cards, approvals and alerts. Reconnecting with
  `Last-Event-ID` replays what was missed (up to 500 events, then a `resync`).
- **Watching an agent work.** Click any agent's progress row (or "Manager is thinking…") to open
  its activity: every post it worked on, what it thought, what it is writing as it writes it, the
  finished result, and why an attempt was sent back. The stream is live-only (`agent.stream`,
  never replayed); a short Redis buffer lets a page that opens mid-attempt catch up, and the
  thinking is stored with each `AgentRun`. `AGENT_STREAM_FLUSH_MS` sets how often it flushes (0 is
  off).
- **Review.** Each card has Approve, Request Changes and Edit. Decisions follow the client's
  approval chain. Request Changes passes the reviewer's words byte-for-byte to the Copywriter's
  revision (recorded in `AgentRun.inputSnapshot`), and the revised draft returns through QA as
  round 2. The copy editor flags banned words as you type, the API refuses them with a 422, and an
  edit reopens approval with a new round. **Approve all** (MANAGER and ADMIN) approves the current
  step of every post waiting on you in one click. It never skips a chain step, writes one
  `approval.approve_all` audit row, and marks each decision as made through it.
- **When something goes wrong.** An agent that can't meet its contract escalates: the task is
  ESCALATED, the post is flagged, the Manager posts an escalation in the thread, an alert goes out,
  and a MANAGER or ADMIN can retry it. Once `DAILY_TOKEN_CAP` is reached, tasks wait in
  `BLOCKED_BUDGET` with a budget alert. The sweeper (every 5 minutes) re-queues a stuck task once
  before failing it, and resumes budget-blocked tasks after the UTC day rolls over. A daily prune
  removes week-old realtime events and expired sessions. Archiving a campaign cancels its
  unfinished work.
- **Web.** The Brief lists campaigns by client and runs the thread with its cards (clarifying
  question, brief, plan, live progress, post cards, escalations) and the sticky approve-all bar.
  Each client tab in the Command Center shows its posts on the 7-column pipeline kanban with an
  Alerts panel. The Topbar shows today's token budget and whether live updates are connected.

**Mocked, dry-run or not there yet (as of Phase 2).**

- The agents run on the deterministic **MockLlm** unless `ANTHROPIC_API_KEY` is set
  (`LLM_PROVIDER=mock` is the default and shows as a Topbar chip). It reads post counts, platforms
  and date phrases with heuristics and goes through the same runner, validation and retries as the
  real client. `MOCK_LLM_FAULTS` injects faults and `MOCK_LLM_DELAY_MS` adds latency for demos (it
  also paces the MockLlm's streamed thinking, a stand-in narrative, never the model's own). The
  Anthropic client is written against the real Messages API (streaming, structured JSON output,
  adaptive thinking, prompt caching), but so far it has only been tested against a fake `fetch`.
- Text only. There are no visuals until Phase 3: the card preview is a text-only 9:16 frame in the
  client's palette, and Request Changes can only target Copy.
- Approved is not yet published. Approved posts show the SCHEDULED pill, but publishing jobs,
  slots and the Calendar arrive in Phase 4, so a campaign stays PRODUCING. `VISUAL_PROVIDER=mock`
  and `PUBLISH_MODE=dry-run` remain the defaults.
- The Alerts panel is assembled in the browser from the budget, flagged posts and live alert
  events; the dashboard alerts endpoint arrives in Phase 6. The Strategist joins the pipeline in
  Phase 6. Calendar, The Vault and the Approvals Queue are still placeholders.
- Social accounts are connected only by pasting a token. Meta and TikTok OAuth arrive in Phases 4
  and 5. "Check" can't ask the platform yet, so it only verifies decryption and expiry.
- Nothing has been deployed: there are no Render, Cloudflare, Upstash or R2 credentials. The deploy
  config builds (`build:cf`, `turbo build`, and `smoke-api` boots the bundle) but hasn't been run
  against real accounts.
- The login limit counters are kept in memory by each API process. That's correct for the single
  `enmo-api` instance in `render.yaml`. If the API is ever scaled out, give `@fastify/rate-limit`
  the Redis client (`apps/api/src/plugins/security.ts`).

### Phase 3: what works today

A brief now ends in approvable post cards that carry a visual. The Visual Director directs and
reviews each one; for now the renders are branded placeholders.

- **The pipeline.** `PIPELINE_ACTIONS=write,direct,qa` is the new default: write, then direct,
  then QA for each post. The Visual Director turns the post's script scenes, carousel slides or
  on-screen text into a shot list: one shot per scene or slide, each a 9:16 master (1080×1920)
  that Phase 5's Adapter crops to 4:5 and 1:1 for the feeds. Each shot gets a provider prompt, a
  negative prompt, a camera note and a seed. Clip lengths stay within what the provider can
  render. Its output is checked like every agent's: one shot per place, the right aspect ratios,
  no banned words anywhere, and two corrective retries before it escalates.
- **Renders.** Each shot becomes an `Asset` and a `render.submit` job on the `media` queue.
  `render.poll` asks the provider how the job is doing. The first poll waits
  `RENDER_POLL_DELAY_MS`, later ones back off to 10 s, and it gives up after 90 polls. The
  finished file is downloaded into Storage (`clients/<clientId>/assets/<assetId>.png`), measured
  and marked READY. The direct task waits (`WAITING`) until every shot has an accepted take.
- **Review and regeneration.** The Visual Director reviews every take by looking at the render
  itself, sent as an image scaled to a 1568 px long edge. A weak take is rendered again from the
  revised prompt as the next version of the same lineage (`parentAssetId`, `rootAssetId`,
  `version`, and `isCurrent` moves to it). That happens at most `MAX_VISUAL_REGENERATIONS` (2)
  times. After that the task escalates: the Visual Director signs the escalation in the thread,
  the post is flagged, and a MANAGER or ADMIN chooses **Accept best take** (each shot keeps its
  highest-scored take) or **Retry**. If the provider refuses a render, the task escalates; if the
  render fails or times out, the task fails with an alert (the take's status and the task's
  hand-off commit together). The sweeper re-drives renders and reviews whose jobs were lost, for
  the takes someone still waits on, and hands on a task whose failed take never reached it. A
  review stopped by the token budget resumes after UTC midnight.
- **Approval.** QA sees each post's current takes with their review scores and can send the
  visuals back (`direct → qa`). An approval round's content hash covers the copy and the ids of
  the current assets, so a new take means a new round. Request Changes can target Copy, Visual or
  Both. Visual re-runs `direct.rN → qa.rN`, and Both re-runs write → direct → QA. Each agent
  receives the reviewer's words verbatim. The takes follow the copy, one per scene or slide: a
  Copy revision whose rewrite adds or drops a slide or scene gets `direct.rN` spliced in after
  its write, a hand edit that does the same goes back through the Visual Director and QA, and
  QA's `shots` check never lets a round open on takes that don't fit the copy.
- **The Vault.** `GET /v1/assets` lists every take, newest first and keyset-paginated. It shows
  current versions unless you ask for all of them. `q` searches the prompt, the campaign name and
  the shot id; filters cover client, campaign, post, scene and kind. `GET /v1/assets/:id` returns
  the take with its whole lineage. `POST /v1/assets/:id/regenerate {instruction?}` creates the next
  version and gives the Visual Director the take's original context back: the shot, the post's
  copy and the brand, plus the instruction verbatim. The new take is on trial: it goes through
  the same review loop (a weak one is regenerated at most twice, then escalated) and becomes
  current only once the Visual Director accepts it, so the post keeps its take meanwhile. On a
  planned post the regenerate runs as a revision: open or approved rounds are cancelled, and QA
  opens a new round once the new take is accepted. Outside any plan, a take that stays weak is
  set aside with an alert.
- **Files.** With `STORAGE_DRIVER=local` the API serves Storage at `GET /files/*`. The route is
  public, caches immutably and supports byte ranges. It answers only canonical storage keys and
  gives a 404 for anything else, including every traversal attempt. `STORAGE_DRIVER=r2` is
  implemented for production.
- **Providers.** `createVisualProvider` (`packages/providers/src/visual/index.ts`) switches on
  `VISUAL_PROVIDER`. Adding a provider means one file and one `case`. Provider calls and render
  downloads go through the injected `deps.fetch`.
- **Web.** Post cards show the first shot's take at the post type's shape (a carousel shows its
  first slide and the slide count). The card shimmers while the take renders. The post drawer
  lists each shot's current take and links to it in the Vault. **The Vault** shows a grid of
  current takes with search, filters, infinite scroll and an all-versions toggle. Its drawer has a
  large preview, the version timeline, the prompt and camera note, the provider, and the review's
  verdict and score. It also has **Regenerate** with an optional instruction: the new version
  shimmers at once and swaps in live when it is ready. The Visual Director's escalations offer
  Accept best take next to Retry.

**Mocked, dry-run or not there yet (as of Phase 3).**

- `VISUAL_PROVIDER=mock` is the default. MockProvider renders a branded placeholder PNG with
  sharp: a gradient in the client's palette, the headline in the brand's display font, the start
  of the prompt, and a `MOCK · s2 · v1` footer. Outputs are 1080×1920, 1080×1350 or 1080×1080. It
  reports success on its second poll. A VIDEO shot comes back as a poster PNG only
  (`params.mockVideo=true`), so there is no real clip.
- The HiggsfieldProvider is written against Higgsfield's REST API (submit, status and cancel,
  with `Authorization: Key id:secret`). `phase3.provider-swap` runs the whole pipeline with
  `VISUAL_PROVIDER=higgsfield` against an in-memory Higgsfield behind the injected fetch. It has
  never called the real service, because there are no credentials. Its request fields are checked
  again against the fake Higgsfield server in Phase 5, which also brings multi-scene video
  assembly (ffmpeg).
- R2 storage has only been tested against a local S3-compatible server. There are no R2
  credentials yet.
- The Visual Director runs on MockLlm. Its shot lists come from templates, and its review reads
  the PNG's dimensions and accepts takes in the right aspect ratio. `MOCK_LLM_FAULTS` can make it
  misbehave, for example `VISUAL_DIRECTOR.review:weak*3`.
- Approved posts are still not published (Phase 4). The Adapter's per-platform variants arrive in
  Phase 5, so for now each post has one master visual per shot.

### Phase 4: what works today

An approved post now schedules and publishes itself: as a dry run by default, and live on
Instagram and Facebook through the Meta Graph API once a Meta app and the client's accounts are
connected.

- **Scheduling.** When a post's final approval commits, `publisher.schedule` creates one
  `PostVariant` per platform that takes the post type (its caption from the copy's platform
  caption) and asks the slot optimizer for each variant's top 5 candidates. The optimizer scores
  hourly slots in the client's own time zone (DST-safe): the platform's best-time prior (Instagram
  weekdays 11–13 and 19–21, Facebook weekdays 9–13, TikTok evenings with Tuesday and Thursday
  peaks) blended with the client's learned `SlotScore`. It keeps inside the campaign window, at
  least 30 minutes from now, 4 hours apart and at most 2 a day per client and platform, and prefers
  the plan's target date ±1 day. The **Publisher** agent picks among the candidates; if it fails,
  each variant takes the top candidate (`slotSource=optimizer`), never an escalation. The payload
  and banned words are checked before a slot is spent. Each job is written `SCHEDULED` under a
  per-client lock, so posts approved together never share a slot. The post goes `SCHEDULED` and
  the Publisher signs a note in the thread. A post no platform can take (no visuals, say) stays
  approved, flagged, with an alert.
- **Publishing.** `tick.publish` (every minute) queues due jobs. `publish.run` re-checks the
  publish guard under the same locks an edit takes: the latest approval is APPROVED, its content
  hash still matches, no banned words, and the account's token is valid. Then it publishes through
  the dry-run or the Meta publisher and saves the platform's container as soon as it exists.
  Media still processing goes to `publish.poll` (every `PUBLISH_POLL_INTERVAL_SEC`, up to
  `PUBLISH_POLL_MAX_MIN`). Transient errors retry on the same container, up to
  `PUBLISH_MAX_ATTEMPTS`. The job ends `PUBLISHED` with its `liveUrl`, `externalId` and
  `publishedAt` (what Phase 6's metric pull-back reads), and the post goes `LIVE` once every
  variant is out. The tick also re-drives work a lost enqueue or a dead worker left behind.
- **Safety.** Any edit after approval (copy, a visual revision, a regenerated take) cancels the
  post's waiting jobs and reopens approval; re-approval schedules the same job rows again. At the
  slot, a job whose approval no longer stands, whose content changed or that uses a banned word is
  `CANCELLED` before any platform call, with an alert, and its approval reopens. A token problem
  (expired, revoked, missing publishing scopes) `FAILS` the job instead, marks the account and
  raises an alert, so it can be retried once the account is reconnected.
- **Meta.** `MetaPublisher` (Graph `v26.0`) posts Instagram images, reels, stories and carousels
  through containers (checking `content_publishing_limit` first, polling `status_code`, then
  `media_publish` and the permalink), and Facebook photos, multi-photo posts (unpublished photos,
  then one `feed` post), reels (`video_reels` start, `rupload` with `file_url`, finish) and photo
  or video stories. Tokens travel in the `Authorization` header with an `appsecret_proof`. The
  progress record in `PublishJob.containerId` lets a retry resume exactly where it stopped, so
  nothing is created twice. Graph errors map to AUTH, RATE_LIMITED, UNAVAILABLE, MEDIA_FAILED or
  REJECTED.
- **Meta OAuth.** An ADMIN's **Connect Meta** (`GET /v1/oauth/meta/start`) sends the browser to
  Meta's consent dialog with a one-time state (and PKCE) bound to the session in Redis for 10
  minutes. The callback exchanges the code, swaps it for a long-lived token, reads the granted
  scopes with `debug_token`, and stores one `SocialAccount` per Page and per linked Instagram
  account with AES-256-GCM encrypted Page tokens. `tick.tokens` asks `debug_token` about every
  Meta account once a day: a revoked token marks the account REVOKED, a lapsed one EXPIRED, each
  with an alert, and tokens expiring within 7 days get a warning. "Check" on an account asks Meta
  too.
- **Calendar** (`GET /v1/calendar`). A month grid across all clients (or one), with each job on
  its client-local day in its platform's colour, its thumbnail and time, and ghost slots (dashed,
  40% opacity) for planned posts that have no job yet. MANAGERs and ADMINs drag a scheduled job
  to another day (`PATCH /v1/publish-jobs/:id {date}`): the optimizer picks that day's best free
  hour, with no LLM call, and records `slotSource=manual`. The move shows at once and snaps back
  with the reason if the day is full. The event dialog offers the same move by keyboard, plus
  Retry for a failed job and Cancel. LIVE events link to the live post, and the grid updates
  live over SSE.
- **Approvals Queue.** Everything waiting on a person across all clients, newest first, filtered
  by client, platform and campaign in the address. Each tile is the post's thumbnail with Approve
  and Request changes; MANAGERs and ADMINs tick tiles (or "Select all") and approve them in one
  confirmed, logged batch.
- **Web.** Post cards and the drawer show each platform's publish state, time, DRY RUN tag and
  live link. The client's Accounts tab lists connected accounts with their source, status, token
  expiry and missing permissions, and has Connect Meta.

**Mocked, dry-run or not there yet (as of Phase 4).**

- `PUBLISH_MODE=dry-run` is the default: jobs run the same payload validation and "publish" to
  `https://dryrun.enmo.marketing/<platform>/<variantId>`. The Meta publisher and OAuth have only
  run against the fake Graph server in `apps/api/test/fakes/meta-graph.ts`, which records the call
  sequence the tests assert. There is no Meta app yet. Without `META_APP_ID` and
  `META_APP_SECRET`, Connect Meta is disabled and `/v1/oauth/meta/start` answers 503.
- The Publisher agent runs on MockLlm, which picks each variant's top candidate. The best-time
  priors are industry heuristics until Phase 6's metrics fill `SlotScore`; weekends have no peaks.
- Live publishing needs public HTTPS media URLs (R2). Local storage only works with a Graph on the
  same machine, which is what the tests use.
- Every variant still publishes the 9:16 master (the Adapter's native crops arrive in Phase 5),
  and a reel publishes its first clip until the VideoAssembler lands (MockProvider's video is a
  poster PNG anyway). TikTok jobs stay dry runs until Phase 5.
- A job a teammate cancels stays cancelled: the calendar shows its platform as a ghost again, and
  it is scheduled again only through a new approval round.
- Metrics pull-back, scoring and the Analyst arrive in Phase 6; `publishedAt` and `externalId` are
  already stored for them.

### Phase 5: what works today

One brief now produces posts for Instagram, Facebook and TikTok, each cut into that platform's
native format, and TikTok publishes through its Content Posting API.

- **The pipeline.** `PIPELINE_ACTIONS=write,direct,adapt,qa` is the new default. The Manager puts
  each post on every brief platform that takes its type: reels, carousels and static posts go to
  Instagram, Facebook and TikTok (TikTok shows statics and carousels in photo mode), stories go to
  Instagram and Facebook only, and TikToks go to TikTok.
- **The Adapter.** For each post it plans one variant per platform from the post's 9:16 masters:
  per frame, a crop (focus point and zoom) and the overlay words with their position, alignment,
  style and scrim. Its output is validated like every agent's: each target platform and format
  exactly once, one frame per slide or scene (else one), every frame cut from its own slide's or
  scene's master, overlays of at most 90 characters with no banned words, and two corrective
  retries before it escalates. The formats follow DESIGN §F: Instagram STATIC/CAROUSEL 4:5
  (1080×1350), Facebook STATIC/CAROUSEL 1:1 (1080×1080), TikTok STATIC/CAROUSEL 9:16 photo
  (1080×1920), and every REEL, TIKTOK and STORY 9:16 (1080×1920). A carousel has one frame per
  slide on every platform.
- **Frames.** Each frame is an `Asset` (role `VARIANT_FRAME`) rendered by an `adapt.render` job on
  the media queue. sharp decodes the master upright in sRGB, cuts it around the focus point
  without ever enlarging it, resizes it to the exact native size, sets the overlay in the brand's
  fonts inside the platform's safe area (6% margins on feed frames; on 9:16 clear of the apps'
  header, caption and action rail) over an SVG scrim in the brand's ground colour, picks a palette
  colour that reaches WCAG 4.5:1 contrast, and writes a baseline sRGB JPEG
  (`ADAPT_JPEG_QUALITY`). A frame that can't render retries, then escalates the task.
- **Video.** REEL and TIKTOK variants are 9:16 and go through a `VideoAssembler` (`video.assemble`
  on the media queue). By default the `NoopAssembler` publishes the first scene's clip and keeps
  each scene's overlay as metadata the preview draws. That clip is validated at its own length,
  not the script's, and Manager QA sends a reel whose first scene runs shorter than a platform
  takes a video (3s) back to the Copywriter before it reaches approval. With `FFMPEG_PATH` set,
  the `FfmpegAssembler` joins every scene's clip at 30 fps, 1080×1920, H.264 High yuv420p with a
  silent AAC track and `+faststart`, burns the overlays in with `drawtext` in the brand's font
  files over a scrim, and writes a JPEG poster from the first frame. An assembly that fails for
  good is recorded on the variant, so the sweeper doesn't queue it again until the frames are
  re-cut. `VIDEO_ASSEMBLER=remotion` swaps in the animated Remotion engine instead (see _Video
  engines_).
- **Revisions and approval.** A visual change request re-runs direct → adapt → qa, a copy edit
  re-cuts the frames, and Manager QA can send the layout back to the Adapter alone. Only
  variants whose plan changed are re-cut, as their next version. The approval content hash
  covers each variant's frames, video and text, so any re-cut reopens approval, and an edit of
  the caption alone moves the variants' text before the new round opens. Outside a plan, a
  re-cut reel's round catches up once its new videos are assembled: re-hashed if nobody has
  decided on it yet, reopened if someone approved it before the videos existed.
- **Publishing.** Every platform publishes its own variant: a carousel all of its frames, a photo
  its one frame, a reel or TikTok its assembled video with the poster as cover. The Phase 4 JPEG
  renditions of the master are only the fallback for a post that has no frames.
- **TikTok.** `TikTokPublisher` calls `creator_info/query`, then `video/init` with `PULL_FROM_URL`
  (or `content/init` with `media_type=PHOTO` and `DIRECT_POST` for statics and carousels, the
  frames in order), then polls `status/fetch` until `PUBLISH_COMPLETE` and links
  `https://www.tiktok.com/@<username>/video/<id>` (or `/photo/<id>`). Every post sets `is_aigc`.
  While `TIKTOK_APP_AUDITED=false` it posts `SELF_ONLY`; such a post has no public id, so the link
  opens the creator's profile and the Publisher says so in the thread. The `publish_id` is saved
  as the job's `containerId` the moment TikTok returns it, so a retry resumes the status polling.
  A marker is saved before each init goes out: if a worker dies before the `publish_id` is saved,
  the job stops for a person to check TikTok instead of posting twice. A post TikTok gave up on
  (`FAILED`, or sent to the creator's inbox) spends its `publish_id`, so a retry starts a new
  post. TikTok's errors map to typed failures: a refused token is renewed once with the refresh
  grant and the job goes on, rate limits retry, and refusals such as the daily post cap or an
  unverified media domain fail with what to do about them.
- **TikTok OAuth.** An ADMIN's **Connect TikTok** (`GET /v1/oauth/tiktok/start`) sends the browser
  to TikTok's consent screen with a state and a PKCE verifier kept in Redis for 10 minutes, bound
  to the session. The callback exchanges the code and verifier, reads the creator's profile
  (`user.info.basic` fields) and username (`creator_info`), and stores one `SocialAccount` (the
  `open_id`) with both tokens encrypted and their expiries. It becomes the client's publishing
  account when it is its only TikTok account. `tick.tokens` refreshes each 24-hour access token
  within 2 hours of expiry, and a TikTok job renews a due or lapsed token itself before it goes
  out; with TikTok out of reach for that, the job waits and retries. Renewals of one account are
  serialised, since TikTok rotates the refresh token. Only when TikTok refuses a refresh, or the
  365-day refresh token has lapsed, is the account marked EXPIRED with a `token_expiring` alert.
  "Check" on a TikTok account asks TikTok whether the token still works.
- **Higgsfield.** `HiggsfieldProvider` is complete: `POST /{model}` with
  `Authorization: Key <id>:<secret>`, the prompt with the brand's style keywords, the negative
  prompt, 9:16, the seed and (on the video model) whole seconds; `GET /requests/{id}/status`
  (`nsfw` rejects the take, which escalates, and a retry regenerates it); cancellation; outputs
  downloaded into our Storage. A request Higgsfield refuses for good (a bad key, an unknown model)
  fails the take at once. The whole pipeline passes with `VISUAL_PROVIDER=higgsfield` against the
  fake server (`phase5.higgsfield`), and a static test checks that nothing besides
  `visual/higgsfield.ts`, the one `case` in `visual/index.ts` and the configuration names it.
- **Web.** The post drawer has a tab per platform, named like "Instagram 4:5", with a preview at the
  native ratio built from the stored frames. A carousel shows in a viewer (arrows, keys, dots,
  swipe, "n / N"). A video shows its assembled video once the overlays are burned in; until then it
  plays live as the `EnmoReel` in Remotion's Player (falling back to its first clip with the overlay
  drawn by CSS in the renderer's safe area), with a "First clip only" chip while the noop assembler
  runs. Each tab also shows its format, publish state, live link with the DRY RUN tag, TikTok's
  SELF_ONLY and AI-generated rules, and the caption counted against the platform's limit. Post cards
  show each platform's cut at its ratio. The top bar adds Higgsfield, "First clip only" (or "Motion
  · Remotion") and "TikTok SELF_ONLY" badges. The Vault's "Variants" chip lists the frames grouped
  under the master each was cut from. The accounts tab has Connect TikTok and shows a TikTok
  account's SELF_ONLY state and token lifetimes.

**Mocked, dry-run or not there yet (as of Phase 5).**

- There is no TikTok app yet. The TikTok publisher and OAuth have only run against the fake
  server in `apps/api/test/fakes/tiktok.ts`, which records the call sequence the tests assert.
  Without `TIKTOK_CLIENT_KEY` and `TIKTOK_CLIENT_SECRET`, Connect TikTok is disabled and
  `/v1/oauth/tiktok/start` answers 503. Until TikTok audits the app, every post is `SELF_ONLY`.
  TikTok also only pulls media from a domain verified for the app, so live posting needs R2 on
  `assets.enmo.marketing` verified in the TikTok developer portal.
- TikTok's user info returns `username` only with the `user.info.profile` scope, which ENMO
  doesn't request (and asking for it without that scope refuses the whole call), so the connect
  reads the username from `creator_info`. If the admin declines `video.publish` the handle falls
  back to the display name, and the publisher asks `creator_info` again for the live URL. The
  PKCE challenge is RFC 7636 S256 (base64url); TikTok's desktop docs show a hex digest, so check
  it against the real app once credentials exist.
- `VISUAL_PROVIDER=mock` remains the default. Higgsfield has only run against the fake server in
  `apps/api/test/fakes/higgsfield.ts`. The adapter cuts a video master's frames from the still
  Higgsfield returns with the clip; check real video completions include one.
- There is no ffmpeg here, so the `NoopAssembler` is what runs: a reel publishes its first clip,
  and the overlays are drawn only in the preview. The `FfmpegAssembler`'s argument list is unit
  tested, and the e2e suites run it through a stand-in script. The real-ffmpeg test runs only when
  `FFMPEG_PATH` is set, and is reported as skipped otherwise.
- The Adapter runs on MockLlm. Its fixed plan crops a little above the middle of each master and
  sets the copy's words where the brand's overlay placement says (bottom, with a soft scrim, by
  default). It can't see the pixels.
- `PUBLISH_MODE=dry-run` remains the default. Metrics pull-back, scoring and the Analyst arrive in
  Phase 6.

### Phase 6: what works today

Published posts are measured, scored against the account's own baseline, and what the Analyst
learns from a week shapes the next campaign's strategy. On synthetic data, the loop closes: the
exit test's mean score goes from about 1.4× the baseline in week 1 to about 2.6× in weeks 2 and 3
(at least 1.2× week 1 is required).

- **Metrics pull.** `tick.metrics` (hourly) queues a `metrics.pull` for every published variant
  whose checkpoint has come due: 24h, 72h and 168h after it went out (`METRICS_CAPTURE_AGES`), or
  once at 20h for an Instagram story, which expires at 24h. Each capture is stored once per
  variant and age as a `PerformanceMetric` (views, reach, likes, comments, shares, saves, the
  engagements, the engagement rate, the source and the platform's raw answer); a count the
  platform doesn't report is null. A capture that fails for good is queued again up to three
  times, one tick apart, and the Monday Analyst catches up on anything still missing.
- **Where the numbers come from.** A dry-run post (or one without an account or app credentials)
  is measured by `SyntheticMetrics`: deterministic per variant and age, with a known bias (a hook
  before 1.2s earns about 3× the engagement rate, a post in its platform's best-time bucket about
  1.2×). A live post is read on its platform: Instagram media
  `GET /{media}/insights?metric=views,reach,likes,comments,shares,saved,total_interactions`
  (stories: `reach,replies,navigation,total_interactions`), Facebook posts
  `GET /{post}?fields=reactions.summary(true),comments.summary(true),shares` plus
  `/{post}/insights`, Facebook reels `/{video}/video_insights`, and TikTok
  `POST /v2/video/query/?fields=id,view_count,like_count,comment_count,share_count`. A refused
  token takes the Phase 4/5 path (a TikTok token is renewed once; otherwise the account goes
  EXPIRED with a `token_expiring` alert), and nothing is read through an account until it is
  reconnected. A live post whose account was later removed is not measured at all, rather than
  given simulated numbers.
- **Baselines and scores.** Engagement rate = (likes + comments + shares + saves) ÷ reach, falling
  back to views, then followers. Each client and platform has a baseline, the average engagement
  rate over the trailing `BASELINE_WINDOW_DAYS` (90): from the platform's own media history, else
  ENMO's scored variants (at least 5), else a default benchmark; every refresh is stored as an
  `AccountBaseline` with its source. A variant's score is its rate ÷ that baseline, taken at 72h
  and re-scored at 168h (an Instagram story at 20h). A post becomes SCORED once every variant
  that went out is scored.
- **Slot learning.** Each score updates the `SlotScore` of the client-local day and 3-hour bucket
  it went out in (a running mean; a re-score replaces the variant's earlier score rather than
  counting twice, even when the 72h and 168h scorings and the weekly re-score run at once), and
  the slot optimizer blends it with its priors as `(prior·5 + mean·n) / (5 + n)`. A scoring
  announces only what changed: `post.updated` when the post became SCORED, `scores.updated` when a
  score moved (one for a whole weekly re-score), nothing when a re-score found the same score.
- **The weekly Analyst.** Every Monday at 06:00 UTC (`ANALYST_CRON`) `tick.analyst` queues each
  active client's last full client-local week. The run pulls overdue metrics, refreshes the
  baselines and scores, builds the feature table (one row per scored variant: hook timing, hook
  type, pillar, post type, time bucket, caption length, hashtags, scenes, score) over the
  `ANALYST_LOOKBACK_DAYS` ending with the week's Sunday (the week itself by default) and calls the
  Analyst. Code recomputes every learning's lift from its evidence posts (claimed and measured
  lifts are both kept) and drops a learning whose lift can't be measured, one the scores don't
  back (the claim isn't above 1×, or the measured lift is under `LEARNING_MIN_LIFT`, 1.1×), and
  one that restates a learning a Strategist already applied. It then stores the `AnalystReport`
  (one per client and week; a re-run replaces the learnings no Strategist has used yet) with its
  `LearningLog`s (a hook-type, pillar or post-type learning keeps the category its evidence
  shares), emits `learning.created`, and signs a note in the week's campaign threads. A week with
  fewer than 4 scored posts is skipped with the reason. Posts that went out Friday to Sunday have
  no 72h score at that Monday's tick, so the next Monday's run first reads the week before again
  to include them. A spent token budget defers the run to after UTC midnight. An Analyst that
  can't meet its contract, or a run that fails on every retry, leaves an open alert for that
  week (an `AnalystFailure` row) until a run of the week finishes; the alert's **Retry analysis**
  runs that week again, however old. MANAGER and ADMIN can run it now:
  `POST /v1/clients/:id/analyze {weekOf?}` (202 queued, or 200 skipped with the reason; EDITOR
  gets 403).
- **The Strategist.** `PIPELINE_ACTIONS=strategy,write,direct,adapt,qa` is the new default: a
  campaign's `strategy` node runs once, before any Copywriter. It gets the brief, the plan's
  posts, the client's unapplied learnings that bear on the brief's platforms and post types
  (newest first, at most 20), the 3 it applied most recently as context, and the latest Analyst
  brief. It is only offered learnings about what a strategy sets: hook timing, hook type and
  pillar. Post type (the plan's), time of day (the Publisher's; `SlotScore` learns it from the
  scores) and caption length, hashtags and scenes stay in the feed as "For the team" and are
  never marked applied. It sets the pillars and, per post, the angle, hook, hook type and hook
  timing, and an angle that cites a learning must do what it says (the hook type or pillar it
  favours, a hook timing on its side of the threshold). The timing reaches the Copywriter as
  `targetHookSec` (land by) and, for a learning that favours later hooks, `minHookSec` (not
  before), and its scripts are held to both. The learnings it acted on are marked applied
  (`appliedAt`, `appliedInCampaignId`) in the same transaction, so each insight is offered as
  unapplied exactly once, and it signs a note saying which learnings shaped which posts.
- **Dashboard API.** `GET /v1/dashboard/pipeline`, `/alerts`, `/learnings` and `/growth`, each
  with an optional `clientId`, for every role (`dashboard.read`). The pipeline has the seven
  kanban columns with their counts and the newest 24 cards each. Alerts are what is open now:
  escalated, failed and stuck tasks, failed publishing, flagged posts, metrics that can't be read,
  weekly analyses that escalated or failed, the token budget, and accounts that expired or expire
  within 7 days, each linked to where it gets fixed (or, for a failed analysis, with the action
  that retries it). A metrics read that succeeds or an analysis that finishes sends
  `alert.resolved`, so an open page drops it. Learnings are paged newest first. Growth has the
  Brief→Live and Brief→Ready (to the last variant slotted, `PublishJob.slottedAt`) medians per
  campaign, the
  approval pass rate (approved in round 1 with no human edit), 12 client-local weeks of mean
  score and engagement against the baseline, the current baselines, and hours saved
  (Σ manual minutes per post type, less 10 minutes per approval round), always labelled an
  estimate.
- **Command Center.** Each client tab (and All clients) shows the alerts panel, the growth tiles,
  the weekly score against the baseline as a plain SVG line chart (with a text summary and a data
  table for screen readers), the learnings feed (claimed against measured lift, confidence,
  scope, and APPLIED with the campaign it went into, or "For the team" for what no strategy sets;
  "Run analysis now" for MANAGER+), and the pipeline kanban. `learning.created`,
  `scores.updated`, `alert.resolved` and the Strategist's post updates refresh it live; a live
  alert the list has carried is retired, so it can't come back once resolved.
- **Live updates.** Opening a brand-new brief no longer sticks on "Manager is thinking": messages
  the stream delivers for the open thread are kept and merged into any read of it that lands
  later, and a read still in flight when an event arrives is read again once it lands.
- **Browser-test hooks.** With `ENMO_E2E=1` (never in production) the API runs on a clock the
  tests can move forward (`POST /e2e/clock`) and runs `tick.publish`, `tick.metrics` and
  `tick.analyst` on request, so the Playwright spec can live through three weeks.

**Mocked, dry-run or not there yet (as of Phase 6).**

- The improvement shown here is on synthetic data. The mock Analyst finds the strongest split in
  the week's table and the mock Strategist applies what it is given, but the numbers they read
  come from `SyntheticMetrics`, whose bias the loop was built to find. It proves that metrics,
  scores, learnings and strategy connect end to end, not that real content will improve. That
  needs live accounts and the real Anthropic model.
- The Meta and TikTok metrics readers have only run against the fake servers in
  `apps/api/test/fakes/`. Live insights need Meta's `instagram_manage_insights`, `read_insights`
  and `pages_read_engagement`, and TikTok's `video.list` (all requested at connect time). A
  TikTok post that went out SELF_ONLY (an unaudited app) has no public video id, so it can't be
  measured and its post never becomes SCORED.
- Hours saved is an estimate from fixed manual-effort minutes per post type, not a measurement.
- Alerts are mostly read from the state their causes leave behind, open for exactly as long as
  the cause lasts. The one alert table is `AnalystFailure`: a weekly analysis that escalated or
  ran out of retries fires at 06:00 UTC on a Monday, when nobody may be watching, so it is kept per
  client and week until a run of that week finishes. An alert only sent live (a Manager step that
  failed before any post existed) shows only in the session that received it.
- Learnings about caption length, hashtags and scenes have no agent that acts on them yet: the
  Strategist doesn't write captions, and the Copywriter isn't given them. They are for the team.

## Architecture

```
            Team browser
                 │  HTTPS · cookie enmo_session (Domain=.enmo.marketing, SameSite=Lax)
                 ▼
 ┌─────────────────────────────────────┐
 │ app.enmo.marketing                  │   Cloudflare Worker (OpenNext)
 │ apps/web · Next.js 16 App Router    │   cron */5 → GET api.enmo.marketing/healthz
 └─────────────────────────────────────┘
                 │  fetch(credentials: "include") · SSE GET /v1/events
                 ▼
 ┌─────────────────────────────────────┐          ┌──────────────────────────┐
 │ api.enmo.marketing                  │   SQL    │ enmo-db                  │
 │ enmo-api · apps/api dist/server.js  │─────────▶│ Render Postgres 16       │
 │ Fastify /v1 · auth · RBAC · SSE hub │          └──────────────────────────┘
 └─────────────────────────────────────┘                        ▲
     │ enqueue jobs       ▲ SUBSCRIBE enmo:rt                   │ SQL
     ▼                    │                                     │
 ┌─────────────────────────────────────┐          ┌─────────────┴────────────┐
 │ Upstash Redis (TLS, noeviction)     │   jobs   │ enmo-worker              │
 │ BullMQ: agents · media · ops queues │◀────────▶│ apps/api dist/worker.js  │
 │ realtime pub/sub (enmo:rt)          │          │ consumers + schedulers   │
 └─────────────────────────────────────┘          └─────────────┬────────────┘
                                                                │
              ┌─────────────────────┬───────────────────────────┼───────────────────────┐
              ▼                     ▼                           ▼                       ▼
        Anthropic API          Higgsfield              Meta Graph · TikTok        Cloudflare R2
        (the Arsenal)           (visuals)              (publish, metrics)     assets.enmo.marketing
```

- **One API package, two entrypoints.** `server.ts` serves HTTP and SSE, and `worker.ts` runs the
  queue consumers and schedulers. With `EMBEDDED_WORKER=true` (dev, Render free tier) one process
  runs both.
- **The web app is a thin client.** It never imports `@enmo/db`, `@enmo/agents` or
  `@enmo/providers` (ESLint enforces this). It shares types with the API only through
  `@enmo/shared`.
- **Realtime.** The worker writes a `RealtimeEvent` row, then publishes it on Redis. The API fans
  it out to SSE clients, and `Last-Event-ID` replays missed events from the table.
- **Every external call has a deterministic mock.** Those are `LLM_PROVIDER=mock`,
  `VISUAL_PROVIDER=mock` and `PUBLISH_MODE=dry-run`, so the whole pipeline runs in tests and CI
  without credentials.

## Monorepo map

```
apps/
  api/          @enmo/api     Fastify API + BullMQ worker (tsup bundle: server, worker, create-admin)
    src/        config.ts (all env), app.ts, deps.ts, plugins/, routes/, services/, orchestrator/,
                jobs/ (queues, processors, schedulers), publishing/, learning/ (metrics, baselines,
                scoring, the Analyst's feature table), realtime/ (publisher, SSE hub), lib/
    test/       integration (real Postgres + Redis, app.inject), e2e (pipeline harness), helpers
  web/          @enmo/web     Next.js 16 → Cloudflare Workers via @opennextjs/cloudflare
    src/        app/ (routes), components/, hooks/ (TanStack Query), lib/ (api client, auth)
    e2e/        Playwright specs, phase1.spec.ts …
    worker.ts   Worker entry: OpenNext handler + keep-alive cron
packages/
  shared/       @enmo/shared  zod enums + DTOs, RBAC matrix, approval-chain walk, status maps (no Node deps)
  db/           @enmo/db      Prisma 7 schema + migrations, createPrisma(), seed, test helpers
  agents/       @enmo/agents  agent runner, Anthropic + MockLlm clients, prompts, definitions, validators
  providers/    @enmo/providers  visual providers (mock, Higgsfield), storage (local / R2), imaging, video assemblers; publishers, OAuth, metrics (Meta, TikTok, Synthetic)
  motion/       @enmo/motion  the Remotion project: the EnmoReel template and the Designer's EnmoDesigned composition, their props (zod), ENMO's music beds (music/) and the pre-built bundle (build/)
scripts/
  services.sh   local Postgres :54329 + Redis :63799 (up | down | status | env | createdb <name>)
  smoke-api.mjs boots the built API and checks /healthz, /readyz and a clean shutdown
docs/           MASTER_PLAN.md (product spec), DESIGN.md (engineering design)
render.yaml     Render Blueprint: enmo-api, enmo-worker, enmo-db, env group enmo-shared
docker-compose.dev.yml   Postgres 16 + Redis 7 for machines without native binaries
.github/workflows/ci.yml verify (lint → test → build → build:cf → smoke) and web-e2e (Playwright)
```

Internal packages are TypeScript source (`exports: ./src/index.ts`, ESM). tsup bundles them into
the API. The web app compiles `@enmo/shared` with `transpilePackages`.

## Local quickstart

You need Node 22.22.2 (see `.node-version`) and pnpm 10.33 (`corepack enable` provides it from
`package.json`). Use pnpm only. You also need Postgres 16 and Redis 7: either native binaries or
Docker.

```sh
corepack enable
pnpm install

# Postgres 16 on 127.0.0.1:54329 (databases enmo_dev + enmo_test) and Redis on 127.0.0.1:63799.
# Uses /usr/lib/postgresql/16/bin + redis-server when present, docker-compose.dev.yml otherwise.
scripts/services.sh up
eval "$(scripts/services.sh env)"   # exports DATABASE_URL, TEST_DATABASE_URL, REDIS_URL

# Local config files (all gitignored).
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
cp packages/db/.env.example packages/db/.env
```

Edit `apps/api/.env`:

- `TOKEN_ENC_KEY`: paste the output of `openssl rand -base64 32`. The API refuses to start
  without it.
- `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` (12+ characters): this first ADMIN is created on
  boot while the users table is empty.

Then migrate and run:

```sh
pnpm db:generate                    # prisma generate (turbo also does this before dev/build)
pnpm --filter @enmo/db db:deploy    # apply migrations to enmo_dev
pnpm dev                            # API :4000 (embedded worker, mock LLM) + web :3000
```

Open <http://localhost:3000> and sign in with the seed admin. The Command Center greets you with
"The Arsenal is idle. Give it a brief." Go to **Clients → New client** to set up a brand, then
brief a campaign in **The Brief**. With the mock LLM the Manager answers within seconds;
`MOCK_LLM_DELAY_MS` in `apps/api/.env` (300 in the example) paces the agents so you can watch the
progress arrive.

There are two other ways to create users:

- `pnpm --filter @enmo/api create-admin --email you@enmo.marketing --password '…' [--name …]`
  adds an ADMIN at any time.
- `pnpm db:seed` uses `SEED_ADMIN_*` from `packages/db/.env`. With `SEED_DEMO=true` it also creates
  the demo client "Qahwa Co".

Everyone else joins by invite. An ADMIN creates it under **Admin → Users** and shares the one-time
`/invite/<token>` link, which expires after 7 days. No email is sent.

`pnpm dev` runs under turbo, which passes only declared variables through to tasks. So put API
settings in `apps/api/.env` and web settings in `apps/web/.env.local`, not in your shell.
`scripts/services.sh down` stops the local services.

## Testing

```sh
eval "$(scripts/services.sh env)"                  # the suites need Postgres + Redis

pnpm turbo run lint typecheck
pnpm turbo run test                                # every package: unit + integration
pnpm --filter @enmo/api test:unit                  # no services needed
pnpm --filter @enmo/api test:integration           # test/integration + test/e2e against enmo_test
pnpm --filter @enmo/shared test
pnpm --filter @enmo/web test                       # web unit tests (pure modules, e.g. safe redirects)
pnpm --filter @enmo/motion test                    # the reel's props, frame maths and timeline
REMOTION_BROWSER_EXECUTABLE=/opt/pw-browsers/chromium_headless_shell-1194/chrome-linux/headless_shell \
  pnpm --filter @enmo/providers test               # includes one real Remotion render
pnpm --filter @enmo/db test                        # schema drift + seed, in enmo_test_dbpkg (needs services)

pnpm --filter @enmo/web test:e2e                   # Playwright, all specs
pnpm --filter @enmo/web test:e2e -- phase2         # one phase

pnpm --filter @enmo/api build && node scripts/smoke-api.mjs   # boot the bundle: /healthz, /readyz
pnpm --filter @enmo/web build:cf                   # OpenNext build for Cloudflare Workers
pnpm format:check
```

- **Test databases.** Integration tests use `TEST_DATABASE_URL` (default: local `enmo_test`). They
  run `prisma migrate deploy` once, then truncate every table before each test. They refuse any
  database whose name lacks `test` or `e2e`. `@enmo/db` uses its own `enmo_test_dbpkg`, so both
  suites can run in parallel under turbo.
- **Pipeline e2e.** `apps/api/test/e2e/phaseN.*` run in the integration project through
  `startHarness()`: the app listening on a free port, in-process BullMQ workers on a unique queue
  prefix, the MockLlm and a FakeClock. The SSE stream is read over the real port, scheduler ticks
  are called directly, and `waitFor` polls the database. `phase2.brief-to-approval` is the Phase 2
  exit test; `phase2.faults` covers `MOCK_LLM_FAULTS` and `DAILY_TOKEN_CAP`. The harness also uses
  MockProvider and a temporary LocalStorage. `phase3.brief-to-visual` is the Phase 3 exit test.
  `phase3.visual-loop` covers feedback routing, provider failures, the sweeper and the budget.
  `phase3.provider-swap` runs the pipeline on Higgsfield against a fake behind the injected fetch.
  `phase4.self-publish` is the Phase 4 exit test. `phase5.three-platforms` is the Phase 5 exit
  test; `phase5.tiktok-live`, `phase5.higgsfield`, `phase5.video` and `phase5.adapter` cover
  TikTok's live flow against its fake, the Higgsfield swap, video assembly and the Adapter's
  revisions. `phase5.remotion` runs the Remotion engine through the pipeline with the renderer
  mocked. `phase6.week-over-week` is the Phase 6 exit test: three weeks of a twelve-post
  campaign on SyntheticMetrics, from the first hook-timing learning to its use and the rising
  weekly score.
- **Real renders.** The real-ffmpeg test runs only with `FFMPEG_PATH` set, and the real Remotion
  render (`packages/providers/test/remotion-render.test.ts`: two stills into a 2 s MP4, measured
  for size, frame rate, codec and length) only with `REMOTION_BROWSER_EXECUTABLE` set (or
  `ENMO_REMOTION_SMOKE=1` to let Remotion fetch its own browser). Both are reported as skipped
  otherwise.
- **Playwright.** The config starts the API from source on port 4100 (tsx, embedded worker, mock
  LLM, dry-run publishing) against a fresh `enmo_e2e` database. It starts the web app on port 3100
  with `next build && next start`. Every run starts its own servers: if port 4100 or 3100 is
  already taken, Playwright stops instead of reusing a server with stale rows and a spent sign-in
  budget. The specs are serial stories over one database, so they are never retried. Locally,
  browsers come from `PLAYWRIGHT_BROWSERS_PATH` (`/opt/pw-browsers` when present). Only CI runs
  `playwright install`.
- **Smoke test.** `scripts/smoke-api.mjs` boots `apps/api/dist/server.js` exactly as Render does,
  on a random port, with a fixed mock/dry-run environment. It waits up to 30 s for `/healthz` and
  then `/readyz`, sends SIGTERM, and expects exit code 0. tsup keeps npm dependencies external, so
  this catches a runtime dependency missing from `apps/api/package.json`. It reads
  `SMOKE_DATABASE_URL`, then `TEST_DATABASE_URL`, then `DATABASE_URL`. `SMOKE_TIMEOUT_MS` changes
  the wait.

**CI** (`.github/workflows/ci.yml`) runs on every push and pull request. It uses Postgres 16 and
Redis 7 service containers, and the mock/dry-run environment above.

- `verify` runs install → lint + typecheck → `format:check` → `migrate deploy` on the test
  database → `turbo test` → `turbo build` → `build:cf` → `smoke-api`.
- `web-e2e` runs once `verify` passes. It installs Chromium and runs Playwright, and uploads the
  report if anything fails.

## Video engines

A reel or TikTok variant's scenes become one 9:16 video through the `VideoAssembler` that
`VIDEO_ASSEMBLER` picks (DESIGN §F "Adapter formats"). Every engine hands back the same result, so
publishing, the approval hash and the web preview don't depend on which one ran, and the top bar
names the one in use.

| Engine     | Picked when                                                           | What goes out                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `noop`     | `auto` without `FFMPEG_PATH` (the default), or `VIDEO_ASSEMBLER=noop` | The first scene's clip as the provider rendered it; the overlays stay metadata the preview draws. Top bar: FIRST CLIP ONLY.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `ffmpeg`   | `auto` with `FFMPEG_PATH` set, or `VIDEO_ASSEMBLER=ffmpeg`            | Every scene's clip joined at 30 fps and 1080×1920 (H.264 High, yuv420p, silent AAC), the overlays burned in with `drawtext` in the brand TTFs over a scrim, and a JPEG poster.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `remotion` | `VIDEO_ASSEMBLER=remotion` only                                       | `@enmo/motion`'s `EnmoReel` composition rendered in a headless Chromium: every clip in scene order (stills with a slow Ken Burns push), crossfades on ENMO's ease, each overlay animated by its style (a headline slides up, body text fades in, a caption arrives word by word) inside the 9:16 safe zone, and the client's name on an end card when the reel stays within 90 s. H.264 CRF 20, yuv420p BT.709, 30 fps, 1080×1920, silent AAC, and a JPEG poster from frame 15. Once the Visual Director has designed a video variant (ADR-0005), the same engine renders its `EnmoDesigned` composition instead: kinetic caption cards from the copy's words, cut-ins, punch-ins, one of ENMO's own music beds back-timed to the end card. Top bar: MOTION · REMOTION. |

**How the Remotion engine runs.**

- `pnpm --filter @enmo/motion build` bundles the Remotion project once with `@remotion/bundler`
  into `packages/motion/build` (gitignored). It is part of `turbo build`, so Render's
  `build --filter=@enmo/api...` makes it too. The API renders from that static bundle; no webpack
  runs per render.
- For each render, `RemotionAssembler` (`packages/providers/src/video/remotion.ts`) copies the
  scene clips from Storage (or their URLs) into a scratch directory, serves it on `127.0.0.1` for
  the headless browser, opens one browser for `selectComposition`, `renderMedia` and
  `renderStill`, uploads the MP4 and its poster, and removes the scratch directory. A process
  renders one reel at a time and `REMOTION_TIMEOUT_MS` bounds each render. Bad input and media the
  browser can't decode fail for good; a crashed browser or a timeout is retried.
- The fonts are the committed TTFs in `packages/providers/fonts` (the bundle's public directory),
  so a render fetches nothing from Google Fonts or anywhere else.
- The web app plays the same `EnmoReel` live with `@remotion/player` in the post drawer's video
  tab (a lazily loaded, client-only chunk), so the preview is the render. Until the Player loads,
  or if it can't, the CSS overlay preview stands in. A video whose overlays are burned in plays as
  the file that goes out.
- Locally: `VIDEO_ASSEMBLER=remotion` and
  `REMOTION_BROWSER_EXECUTABLE=/opt/pw-browsers/chromium_headless_shell-1194/chrome-linux/headless_shell`,
  or leave the executable unset and Remotion downloads Chrome Headless Shell on first use.

**What it needs.** Remotion drives a Chromium, so a render takes roughly 1–2 GB of RAM and a few
CPU seconds per second of video (here, the 2 s smoke render takes about 9 s, browser start
included). Chrome Headless Shell also needs Chrome's shared libraries (libnss3 and friends) on the
host. Render's free preview instance (512 MB) can't do that, so `render.preview.yaml` keeps the
default engine; choose `remotion` on an instance with the memory, and a Docker image with Chrome's
dependencies when the native runtime lacks them.

**On Hostinger.** Its web apps have neither ffmpeg nor Chromium, so there the `media` queue runs on a separate render worker with `VIDEO_ASSEMBLER=remotion`, and the API keeps `WORKER_QUEUES=agents,ops`: [`docs/RENDER_WORKER.md`](docs/RENDER_WORKER.md).

**License.** Remotion is source-available, not MIT: it is free for individuals and for companies
of up to 3 people, and a company beyond that needs a company license
([remotion.dev/license](https://remotion.dev/license)). The web Player is covered by the same
terms. With a license, set `REMOTION_LICENSE_KEY` so renders are reported as usage; without it
nothing is sent to Remotion.

## Environment variables

Everything the API reads is parsed and validated once, in
[`apps/api/src/config.ts`](apps/api/src/config.ts). Blank values count as unset. An invalid
combination stops the process at boot with a list of the problems, for example
`LLM_PROVIDER=anthropic` without a key. Locally the values live in `apps/api/.env` (see
[`apps/api/.env.example`](apps/api/.env.example)). On Render they come from `render.yaml` and the
`enmo-secrets` group.

### API (`apps/api`)

**Server**

| Variable            | Default                            | Purpose                                                                                                                                                                        |
| ------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `NODE_ENV`          | `development`                      | `development`, `test` or `production`. `production` makes `COOKIE_SECURE` default to true. `test` lets a built-in key stand in for `TOKEN_ENC_KEY`.                            |
| `LOG_LEVEL`         | `info` (`silent` under test)       | pino level: `fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent`.                                                                                                      |
| `HOST`              | `0.0.0.0`                          | Bind address.                                                                                                                                                                  |
| `PORT`              | `4000`                             | HTTP port. Render injects its own.                                                                                                                                             |
| `API_PUBLIC_URL`    | `http://localhost:$PORT`           | Public base URL of the API, used for OAuth callbacks and local file URLs. Behind the web Worker's proxy (`EDGE_PROXY_SECRET` set) it defaults to the web app's address.        |
| `TRUST_PROXY`       | `false`                            | Proxies to believe about the client IP, so rate limits and audit rows see client IPs. Render: `loopback,uniquelocal,cloudflare` (see _Client IPs_). Never `true`.              |
| `EDGE_PROXY_SECRET` | unset                              | Shared with the web Worker (32+ characters). The Worker forwards the browser's API calls and names the visitor in `X-Enmo-Client-IP`, which is believed only with this secret. |
| `APP_ORIGINS`       | `http://localhost:3000`            | Comma-separated exact origins (no path, no trailing slash) for CORS and the CSRF origin check. The first one is the web app.                                                   |
| `COOKIE_DOMAIN`     | unset (host-only cookie)           | Session cookie domain. Production: `.enmo.marketing`.                                                                                                                          |
| `COOKIE_SECURE`     | `true` in production, else `false` | `Secure` flag on the `enmo_session` cookie.                                                                                                                                    |
| `SESSION_TTL_DAYS`  | `30`                               | Session lifetime. Sessions roll forward while in use.                                                                                                                          |

**Data**

| Variable                 | Default                                          | Purpose                                                                                                                                                   |
| ------------------------ | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`           | `postgresql://postgres@127.0.0.1:54329/enmo_dev` | Postgres connection string. On Render it comes from `enmo-db`.                                                                                            |
| `REDIS_URL`              | `redis://127.0.0.1:63799`                        | Redis for BullMQ, realtime pub/sub and OAuth state. `rediss://` enables TLS (Upstash).                                                                    |
| `BULLMQ_PREFIX`          | `enmo`                                           | Key prefix for every queue and the realtime pub/sub channel (`<prefix>:rt`). Tests use a unique one.                                                      |
| `BULLMQ_DRAIN_DELAY_SEC` | `20` in production, else `5`                     | Seconds an idle worker blocks waiting for jobs. The production default keeps Upstash command costs down.                                                  |
| `EMBEDDED_WORKER`        | `false`                                          | Run the queue consumers inside the API process. `pnpm dev` and the Render free tier set it to `true`.                                                     |
| `SCHEDULERS_ENABLED`     | `true`                                           | Register the repeatable ticks (publish, metrics, tokens, analyst, sweeper, prune). Tests call the ticks directly.                                         |
| `WORKER_QUEUES`          | `agents,media,ops`                               | The queues this process consumes when it runs workers. A render worker takes `media`; the API it pairs with keeps `agents,ops` (`docs/RENDER_WORKER.md`). |

**LLM**

| Variable                  | Default                                                | Purpose                                                                                                                                                                                             |
| ------------------------- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LLM_PROVIDER`            | `anthropic` if `ANTHROPIC_API_KEY` is set, else `mock` | `anthropic` or `mock` (deterministic MockLlm).                                                                                                                                                      |
| `ANTHROPIC_API_KEY`       | none                                                   | Anthropic API key. Required when `LLM_PROVIDER=anthropic`.                                                                                                                                          |
| `ENMO_ANTHROPIC_BASE_URL` | `https://api.anthropic.com`                            | Anthropic API base URL. It is deliberately not `ANTHROPIC_BASE_URL`, so a developer shell's value is never picked up.                                                                               |
| `ANTHROPIC_MODEL`         | `claude-sonnet-5-5`                                    | Model used by every agent.                                                                                                                                                                          |
| `DAILY_TOKEN_CAP`         | `2000000`                                              | Input + output token budget per UTC day. Once it is reached, tasks wait as `BLOCKED_BUDGET`.                                                                                                        |
| `AGENT_CONCURRENCY`       | `4`                                                    | Concurrency of the `agents` queue (LLM work).                                                                                                                                                       |
| `MEDIA_CONCURRENCY`       | `4`                                                    | Concurrency of the `media` queue (renders, adapted frames, video assembly).                                                                                                                         |
| `PIPELINE_ACTIONS`        | `strategy,write,direct,adapt,qa`                       | Comma list of actions the Manager may plan, from `strategy` (the Strategist, once per campaign), `write`, `direct`, `adapt` and `qa`. It must include `write` and `qa`, and `adapt` needs `direct`. |
| `MAX_QA_REVISIONS`        | `1`                                                    | Automatic Manager QA revisions per post (0–3). After that the post goes to humans with the QA notes.                                                                                                |
| `MOCK_LLM_FAULTS`         | none                                                   | MockLlm fault injection for tests, e.g. `COPYWRITER.write:invalid*2,VISUAL_DIRECTOR.review:weak*3`.                                                                                                 |
| `MOCK_LLM_DELAY_MS`       | `0`                                                    | MockLlm latency per call (0–60000 ms), so a local demo shows progress arriving live instead of all at once.                                                                                         |
| `AGENT_EFFORT_<AGENT>`    | per action                                             | `low`, `medium`, `high`, `xhigh` or `max` for every action of one agent, e.g. `AGENT_EFFORT_COPYWRITER=high`.                                                                                       |

**Learning loop**

| Variable                | Default     | Purpose                                                                                                                                                                                 |
| ----------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `METRICS_CAPTURE_AGES`  | `24,72,168` | Hours after publishing at which `tick.metrics` captures each variant's metrics. Instagram stories are captured once, at 20h. The list must include `72` (scored) and `168` (re-scored). |
| `ANALYST_CRON`          | `0 6 * * 1` | When `tick.analyst` runs the weekly Analyst for every client: a five-field cron read in UTC (Mondays 06:00).                                                                            |
| `ANALYST_LOOKBACK_DAYS` | `7`         | Days of scored posts the weekly Analyst reads (1–90), ending with the analysed week's Sunday.                                                                                           |
| `BASELINE_WINDOW_DAYS`  | `90`        | Trailing window, in days, of an account's baseline engagement rate (7–365). A score is the engagement rate divided by it.                                                               |

**Visuals**

| Variable                      | Default                     | Purpose                                                                                                                                                                                                                      |
| ----------------------------- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VISUAL_PROVIDER`             | `mock`                      | `mock` (sharp-rendered branded placeholders) or `higgsfield`.                                                                                                                                                                |
| `HIGGSFIELD_CREDENTIALS`      | none                        | The Higgsfield key as `<key id>:<key secret>`. `higgsfield` needs either this or both halves below, never both forms.                                                                                                        |
| `HIGGSFIELD_KEY_ID`           | none                        | The key id, if you set the halves separately.                                                                                                                                                                                |
| `HIGGSFIELD_KEY_SECRET`       | none                        | The key secret, if you set the halves separately.                                                                                                                                                                            |
| `HIGGSFIELD_BASE_URL`         | `https://api.higgsfield.ai` | API base URL. Tests override it with a fake server.                                                                                                                                                                          |
| `HIGGSFIELD_IMAGE_MODEL`      | none                        | Higgsfield model id for stills. `higgsfield` needs it: every post type has stills.                                                                                                                                           |
| `HIGGSFIELD_VIDEO_MODEL`      | none                        | Higgsfield model id for video. Optional: without it, reel and TikTok shots are stills too.                                                                                                                                   |
| `HIGGSFIELD_MAX_IN_FLIGHT`    | `2`                         | Renders the Higgsfield account runs at once: its concurrency limit in the Higgsfield Console, which grows with recent top-ups. Takes past it wait QUEUED in our media queue until one settles.                               |
| `FFMPEG_PATH`                 | none                        | The ffmpeg binary. With it, a video variant's scene clips are joined into one 9:16 MP4 with the overlays burned in. Without it, the NoopAssembler publishes the first clip and the overlays stay metadata the preview draws. |
| `VIDEO_ASSEMBLER`             | `auto`                      | The video engine (see _Video engines_): `auto` (ffmpeg when `FFMPEG_PATH` is set, else noop), `noop`, `ffmpeg` (needs `FFMPEG_PATH`) or `remotion`.                                                                          |
| `REMOTION_BROWSER_EXECUTABLE` | none                        | The Chromium or Chrome Headless Shell the Remotion engine drives. Unset, Remotion downloads its own Chrome Headless Shell on the first render.                                                                               |
| `REMOTION_CONCURRENCY`        | `1`                         | Frames one Remotion render draws in parallel (1–16 browser tabs). A process renders one reel at a time whatever `MEDIA_CONCURRENCY` says.                                                                                    |
| `REMOTION_TIMEOUT_MS`         | `180000`                    | How long one Remotion render may take (10000–3600000 ms), browser start and poster included; past it the render is cancelled and retried.                                                                                    |
| `REMOTION_LICENSE_KEY`        | none                        | A Remotion company license key (remotion.dev/license). Set, each render is reported to Remotion as usage; unset, nothing is sent.                                                                                            |
| `ADAPT_JPEG_QUALITY`          | `90`                        | JPEG quality (1–100) of the Adapter's platform frames.                                                                                                                                                                       |
| `MAX_VISUAL_REGENERATIONS`    | `2`                         | How many times (0–2) the Visual Director may regenerate a weak take of one shot, each as a new asset version, before it escalates. Lower it to save cost.                                                                    |
| `RENDER_POLL_DELAY_MS`        | `3000`                      | Wait before the first `render.poll` after a submit (10–10000 ms). Later polls back off to 10 s. Tests shorten it.                                                                                                            |

**Storage**

| Variable                            | Default                                           | Purpose                                                                                                                                                                            |
| ----------------------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `STORAGE_DRIVER`                    | `local`                                           | `local` (disk, served by the API at `/files/*`) or `r2`. Production needs `r2`: Render's disk is ephemeral, and Meta and TikTok fetch media by public URL.                         |
| `STORAGE_LOCAL_DIR`                 | `.data/assets`                                    | Directory for the local driver, relative to the API's working directory.                                                                                                           |
| `ALLOW_LOCAL_STORAGE_IN_PRODUCTION` | `false`                                           | With `NODE_ENV=production` the services refuse `local` unless this is `true`: only for a disk that survives deploys (the smoke test sets it).                                      |
| `SERVE_LOCAL_FILES`                 | `false`                                           | With `r2`: keep serving `/files/*` from `STORAGE_LOCAL_DIR`, so files stored on this disk before the move to R2 stay at their URLs.                                                |
| `PUBLIC_ASSET_BASE_URL`             | `$API_PUBLIC_URL/files`                           | Local driver only: the public base URL of `/files/*`. With `r2`, setting it is an error.                                                                                           |
| `R2_ACCOUNT_ID`                     | none                                              | Cloudflare account id. All four `R2_*` credentials are required for `r2`.                                                                                                          |
| `R2_ACCESS_KEY_ID`                  | none                                              | R2 API token access key.                                                                                                                                                           |
| `R2_SECRET_ACCESS_KEY`              | none                                              | R2 API token secret.                                                                                                                                                               |
| `R2_BUCKET`                         | none                                              | Bucket name. Production: `enmo-assets`.                                                                                                                                            |
| `R2_PRIVATE_BUCKET`                 | none                                              | Optional second bucket with no public domain, for client recordings, voice notes and rendered clips (read only through the API). Without it they are protected only by their link. |
| `R2_ENDPOINT`                       | `https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com` | Override for tests or another S3-compatible store.                                                                                                                                 |
| `R2_PUBLIC_BASE_URL`                | `https://assets.enmo.marketing`                   | The bucket's public domain, which every R2 asset URL starts with.                                                                                                                  |

**Publishing**

| Variable                    | Default                                    | Purpose                                                                                                                                                                                                                                                   |
| --------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PUBLISH_MODE`              | `dry-run`                                  | `dry-run` validates payloads and returns `https://dryrun.enmo.marketing/...` URLs. `live` really posts, but only on platforms whose app credentials are set and for clients with an account there. `live` with no platform credentials at all is refused. |
| `APP_PUBLIC_URL`            | the first `APP_ORIGINS` entry              | The web app URL the OAuth callback sends the browser back to.                                                                                                                                                                                             |
| `META_APP_ID`               | none                                       | Meta app id (OAuth, Graph API). Set it together with `META_APP_SECRET`.                                                                                                                                                                                   |
| `META_APP_SECRET`           | none                                       | Meta app secret.                                                                                                                                                                                                                                          |
| `META_GRAPH_VERSION`        | `v26.0`                                    | Graph API version.                                                                                                                                                                                                                                        |
| `META_GRAPH_BASE_URL`       | `https://graph.facebook.com`               | Graph base URL. Tests point it at a fake Graph server.                                                                                                                                                                                                    |
| `META_RUPLOAD_BASE_URL`     | `https://rupload.facebook.com`             | Facebook Reels upload host. Tests point it at the fake Graph server too.                                                                                                                                                                                  |
| `META_OAUTH_DIALOG_URL`     | `https://www.facebook.com`                 | Host of the OAuth consent dialog.                                                                                                                                                                                                                         |
| `META_REDIRECT_URI`         | `$API_PUBLIC_URL/v1/oauth/meta/callback`   | The OAuth redirect URI. It must match the one registered with the Meta app exactly.                                                                                                                                                                       |
| `PUBLISH_POLL_INTERVAL_SEC` | `10`                                       | Seconds between checks of media the platform is still processing (1–300).                                                                                                                                                                                 |
| `PUBLISH_POLL_MAX_MIN`      | `10`                                       | Minutes a publish may wait on that processing before it fails (1–1440).                                                                                                                                                                                   |
| `PUBLISH_MAX_ATTEMPTS`      | `3`                                        | Publish attempts per job, the first included, before it fails for good (1–10).                                                                                                                                                                            |
| `TIKTOK_CLIENT_KEY`         | none                                       | TikTok app client key (OAuth, Content Posting API). Set it together with `TIKTOK_CLIENT_SECRET`.                                                                                                                                                          |
| `TIKTOK_CLIENT_SECRET`      | none                                       | TikTok app client secret.                                                                                                                                                                                                                                 |
| `TIKTOK_BASE_URL`           | `https://open.tiktokapis.com`              | TikTok Open API base URL (OAuth tokens, user info, Content Posting API). Tests point it at a fake TikTok server.                                                                                                                                          |
| `TIKTOK_AUTH_URL`           | `https://www.tiktok.com`                   | Host of TikTok's consent screen (`/v2/auth/authorize/`).                                                                                                                                                                                                  |
| `TIKTOK_REDIRECT_URI`       | `$API_PUBLIC_URL/v1/oauth/tiktok/callback` | The OAuth redirect URI. It must match the one registered with the TikTok app exactly.                                                                                                                                                                     |
| `TIKTOK_APP_AUDITED`        | `false`                                    | Until TikTok audits the app, every post goes out `SELF_ONLY` (only the creator sees it). Set `true` once the audit passes.                                                                                                                                |

**Secrets and seed**

| Variable              | Default                           | Purpose                                                                                                                                                                    |
| --------------------- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TOKEN_ENC_KEY`       | none (**required** outside tests) | AES-256-GCM key for social tokens: 32 bytes as base64 (`openssl rand -base64 32`) or 64 hex characters. Back it up. If you lose or change it, stored tokens can't be read. |
| `SEED_ADMIN_EMAIL`    | none                              | First ADMIN, created on boot only while the users table is empty. Set it together with `SEED_ADMIN_PASSWORD`.                                                              |
| `SEED_ADMIN_PASSWORD` | none                              | 12+ characters. Changing it later never resets an existing password.                                                                                                       |
| `SEED_ADMIN_NAME`     | none                              | Optional display name for the seed admin.                                                                                                                                  |

### Web (`apps/web`)

| Variable              | Default                   | Purpose                                                                                                                                                                                                                                                    |
| --------------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_API_URL` | `http://localhost:4000`   | API base URL, **inlined at build time**. Production builds default to `same-origin` (`apps/web/.env.production`): the browser calls `/v1/*` on the web app's own address and the Worker forwards it to `API_ORIGIN`. The environment or `.env.local` wins. |
| `API_ORIGIN`          | none                      | Worker variable in `apps/web/wrangler.jsonc` (`vars`): the API's origin, e.g. `https://enmo-api-preview.onrender.com`. `/v1/*` and `/files/*` are forwarded to it; without it they answer 503.                                                             |
| `EDGE_PROXY_SECRET`   | none                      | Worker secret (dashboard): the API's `EDGE_PROXY_SECRET`, so the API sees each visitor's address.                                                                                                                                                          |
| `KEEPALIVE_URL`       | `API_ORIGIN` + `/healthz` | Optional Worker variable. The every-5-minutes cron pings it so a free Render service never sleeps.                                                                                                                                                         |

### Database package (`packages/db`)

| Variable                                                     | Default | Purpose                                                         |
| ------------------------------------------------------------ | ------- | --------------------------------------------------------------- |
| `DATABASE_URL`                                               | none    | Used by the Prisma CLI (`prisma.config.ts`) and `pnpm db:seed`. |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_ADMIN_NAME` | none    | First ADMIN for `pnpm db:seed`.                                 |
| `SEED_DEMO`                                                  | `false` | `true` also seeds the demo client "Qahwa Co".                   |

### Tooling

| Variable                                       | Default                                                         | Purpose                                                                                                      |
| ---------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `TEST_DATABASE_URL`                            | `postgresql://postgres@127.0.0.1:54329/enmo_test`               | Database for the integration suites. The `@enmo/db` suites and Playwright (`enmo_e2e`) use it as their base. |
| `E2E_DATABASE_URL`                             | `enmo_e2e` next to `TEST_DATABASE_URL`                          | Database for the Playwright API server.                                                                      |
| `PLAYWRIGHT_BROWSERS_PATH`                     | `/opt/pw-browsers` when present                                 | Preinstalled Chromium for local Playwright runs.                                                             |
| `SMOKE_DATABASE_URL`, `SMOKE_TIMEOUT_MS`       | see [Testing](#testing)                                         | Overrides for `scripts/smoke-api.mjs`.                                                                       |
| `ENMO_PG_BIN`, `ENMO_PG_DIR`, `ENMO_REDIS_DIR` | `/usr/lib/postgresql/16/bin`, `/tmp/enmo-pg`, `/tmp/enmo-redis` | Overrides for `scripts/services.sh`.                                                                         |

## Deploy

Production has three pieces, and all of them serve from subdomains of `enmo.marketing`:

- **The API and worker run on Render.** `render.yaml` defines `enmo-api`, `enmo-worker` and the
  `enmo-db` Postgres 16.
- **Redis is on Upstash.**
- **The web app runs on Cloudflare Workers through OpenNext.** Media lives in Cloudflare R2.

To run everything on a Hostinger plan instead (Node.js web apps, Supabase Postgres, Redis Cloud),
see [docs/HOSTINGER.md](docs/HOSTINGER.md).

Nothing deploys automatically from this repository until those accounts exist. Once they do,
Render redeploys each commit after CI passes (`autoDeployTrigger: checksPass`).

**DNS and cookies.** Keep the `enmo.marketing` zone on Cloudflare DNS.

| Host                    | Points to                               | Created by                                                                                   |
| ----------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------- |
| `app.enmo.marketing`    | Worker `enmo-web` (custom domain)       | Workers → `enmo-web` → Settings → Domains & Routes, or `routes` in `apps/web/wrangler.jsonc` |
| `api.enmo.marketing`    | `CNAME enmo-api.onrender.com`           | You, after Render lists the domain (`domains` in `render.yaml`)                              |
| `assets.enmo.marketing` | R2 bucket `enmo-assets` (custom domain) | R2 → bucket → Settings → Custom Domains                                                      |

The browser only ever talks to the web app. Its Worker forwards `/v1/*` (the API, the SSE stream
included) and `/files/*` to `API_ORIGIN` (`apps/web/src/edge/api-proxy.ts`), so the `enmo_session`
cookie is first-party on whatever host serves the web app: `app.enmo.marketing`, or the Worker's
`workers.dev` address before any DNS exists. `APP_ORIGINS` must be exactly the web app's address.
The Worker and the API share `EDGE_PROXY_SECRET`, which lets the API believe the visitor address the
Worker forwards (otherwise every visitor shares Cloudflare's Workers egress address).

For `api.`, start with the record **DNS only** (grey cloud) until Render has issued its
certificate. If you proxy it afterwards, use SSL mode _Full (strict)_. The 15 s SSE heartbeat keeps
streams alive through the Cloudflare proxy.

**Client IPs.** Requests reach the API as `X-Forwarded-For: <client>, <Cloudflare edge>, <Render
10.x hop>` with `CF-Connecting-IP: <client>`, and one more Cloudflare entry once `api.` is proxied.
`TRUST_PROXY=loopback,uniquelocal,cloudflare` trusts two things. Render's own hops are trusted for
`X-Forwarded-For`. A Cloudflare edge is trusted only for `CF-Connecting-IP`, which Cloudflare
overwrites. Cloudflare addresses are never skipped in `X-Forwarded-For`: any Cloudflare customer's
Worker sends from them with a header it wrote itself, so trusting them would let anyone pick their
IP. Traffic from other people's Workers therefore shares one address. Don't switch to a hop count:
`1` would make every visitor share one Render or Cloudflare address, so the per-IP sign-in limit
would lock out whole offices and session and audit IPs would be useless. `true` is refused in
production. After the first deploy (and after changing the cloud colour), sign in and check that
`remoteAddress` in the API's request log is your own public IP. If it shows a `10.x` address, a
Render hop is missing from `TRUST_PROXY`. If it shows a Cloudflare address, `cloudflare` is missing
or `CF-Connecting-IP` is not reaching the API.

### Quick preview (free: Render + the Worker's workers.dev address)

`render.preview.yaml` runs the backend on Render's free plan: one web service with the queue workers
inside and a free Key Value instance (Redis). Postgres comes from `DATABASE_URL`, and any Postgres
14+ works, even one another app already uses: ENMO keeps its tables in its own schema
(`?schema=enmo`). A Render workspace gets only one free database, so sharing is often the way. It
uses the mock LLM, mock visuals and dry-run publishing, so it needs no API keys. See the file's
header for the free plan's limits (sleeping, a disk wiped on every deploy).

1. Deploy the web app first (section 4 below), so you know its address:
   `https://<worker-name>.<your-subdomain>.workers.dev`.
2. Render → **New → Blueprint** → this repository and branch → Blueprint path
   `render.preview.yaml`. Fill in `APP_ORIGINS` (the workers.dev address, no trailing slash),
   `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` (12+ characters) and `DATABASE_URL`: a Postgres
   URL followed by `?sslmode=require&schema=enmo` (for a Render database in another region, its
   _External Database URL_), then apply.
3. When `enmo-api-preview` is live, copy its URL (`https://enmo-api-preview.onrender.com`, or with a
   suffix Render added) and its generated `EDGE_PROXY_SECRET` (service → Environment).
4. Set `API_ORIGIN` in `apps/web/wrangler.jsonc` (`vars`) to the Render URL and push. Optionally add
   `EDGE_PROXY_SECRET` (secret) = the copied value under the Worker's Settings → Variables and
   Secrets; `keep_vars` keeps it on later deploys.
5. Open the workers.dev address and sign in with the seed admin.

### 1. Upstash Redis

1. Create a Redis database in **eu-central-1 (Frankfurt)**, the same region as the Render services.
2. Keep TLS on and **turn eviction off**. BullMQ requires `noeviction`, and evicted keys mean lost
   jobs.
3. Copy the `rediss://default:<password>@<host>.upstash.io:6379` URL. It goes into `REDIS_URL`.
4. Pick a pay-as-you-go or fixed plan. Idle BullMQ workers poll continuously, which is why
   production sets `BULLMQ_DRAIN_DELAY_SEC=20`, and that polling can exhaust a free tier's monthly
   command quota.

### 2. Cloudflare R2

1. Create the bucket **`enmo-assets`**. That's the `R2_BUCKET` value in `render.yaml`.
2. Under bucket → Settings → Custom Domains, connect **`assets.enmo.marketing`**. Meta and TikTok
   download media from these public URLs.
3. Create an R2 API token with _Object Read & Write_ access, scoped to that bucket. It gives you
   `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`. `R2_ACCOUNT_ID` is on the R2 overview page.

### 3. Render (API, worker, Postgres)

1. **Create the `enmo-secrets` environment group first** (Dashboard → Environment Groups → New).
   A group defined in `render.yaml` can't prompt for values (`sync: false`), and any value written
   there would be committed to git. So this group lives only in the Dashboard, and both services
   attach it with `fromGroup: enmo-secrets`. Paste the following, keeping comments on their own
   lines so none ends up inside a value:

   ```sh
   REDIS_URL=rediss://default:…@….upstash.io:6379
   # openssl rand -base64 32. Store a copy in your password manager.
   TOKEN_ENC_KEY=…
   ANTHROPIC_API_KEY=sk-ant-…
   R2_ACCOUNT_ID=…
   R2_ACCESS_KEY_ID=…
   R2_SECRET_ACCESS_KEY=…
   # Optional, first boot only (remove afterwards). The password needs 12+ characters.
   SEED_ADMIN_EMAIL=you@enmo.marketing
   SEED_ADMIN_PASSWORD=…
   ```

   Later phases add `META_APP_ID`, `META_APP_SECRET`, `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`,
   `HIGGSFIELD_CREDENTIALS` (or `HIGGSFIELD_KEY_ID` and `HIGGSFIELD_KEY_SECRET`),
   `HIGGSFIELD_IMAGE_MODEL` and `HIGGSFIELD_VIDEO_MODEL` to this group. The services refuse to
   boot without `TOKEN_ENC_KEY`, without the Anthropic key (because `LLM_PROVIDER=anthropic`), and
   without the R2 credentials (because `STORAGE_DRIVER=r2`; production refuses the local driver,
   whose files a deploy would wipe).

2. **Apply the Blueprint.** Go to Blueprints → New Blueprint Instance and pick this repository.
   Render reads `render.yaml` and creates:
   - the env group `enmo-shared`, holding non-secret shared settings: `NODE_ENV=production`,
     `LLM_PROVIDER=anthropic`, `ANTHROPIC_MODEL=claude-sonnet-5-5`, `DAILY_TOKEN_CAP`,
     `PUBLISH_MODE=dry-run`, `VISUAL_PROVIDER=mock`, `STORAGE_DRIVER=r2` and so on
   - the database `enmo-db` (Postgres 16, `basic-256mb`, private network only). Each service gets
     `DATABASE_URL` from it.
   - the web service **`enmo-api`**:
     - build: `corepack enable && pnpm install --frozen-lockfile --prod=false && pnpm turbo run build --filter=@enmo/api...`
     - pre-deploy: `pnpm --filter @enmo/db db:deploy` (`prisma migrate deploy`)
     - start: `node --enable-source-maps apps/api/dist/server.js`
     - health check `/healthz`
     - `EMBEDDED_WORKER=false`, `APP_ORIGINS=https://app.enmo.marketing`,
       `COOKIE_DOMAIN=.enmo.marketing`, `COOKIE_SECURE=true`,
       `TRUST_PROXY=loopback,uniquelocal,cloudflare`
     - domain `api.enmo.marketing`
   - the background worker **`enmo-worker`**. It uses the same build and starts with
     `node --enable-source-maps apps/api/dist/worker.js`.

   Everything runs in `frankfurt`. A database's region cannot change after creation.

3. **DNS.** Add `CNAME api → enmo-api.onrender.com` in Cloudflare, then wait for Render to verify
   the domain.

4. **First admin.** Use one of these:
   - `SEED_ADMIN_*` in `enmo-secrets`. The admin is created on the first boot against an empty
     database. Remove the variables afterwards.
   - From the `enmo-api` Shell: `node apps/api/dist/create-admin.js --email … --password …`.

5. **Check.** `curl https://api.enmo.marketing/readyz` should return
   `{"status":"ok","checks":{"database":true,"redis":true}}`.

**Free-tier fallback.** Free instances get neither background workers nor pre-deploy commands.
The top of `render.yaml` spells out the changes:

1. Delete `enmo-worker`.
2. On `enmo-api`, set `plan: free` and `EMBEDDED_WORKER=true`, and move `prisma migrate deploy`
   into the start command.
3. Put `enmo-db` on the free plan. Render deletes free databases after 30 days.

A free instance sleeps after 15 idle minutes. The web Worker's cron pings `/healthz` every 5
minutes to keep it awake.

### 4. Cloudflare Workers (web)

`apps/web/wrangler.jsonc` sets up the Worker `enmo-web`:

- entry `worker.ts`: `/v1/*` and `/files/*` go to `API_ORIGIN`, everything else to OpenNext, plus a
  keep-alive cron
- the flags `nodejs_compat` and `global_fetch_strictly_public`
- static assets from `.open-next/assets`
- the cron `*/5 * * * *`, which pings `API_ORIGIN` + `/healthz` (or `KEEPALIVE_URL`)

It serves on the Worker's `workers.dev` address. To put it on `app.enmo.marketing`, add the custom
domain under the Worker's _Settings → Domains & Routes_, or uncomment `routes` in `wrangler.jsonc`.

Deploy from a machine or CI job that has a Cloudflare API token. Create the token from the _Edit
Cloudflare Workers_ template, with the `enmo.marketing` zone included:

```sh
export CLOUDFLARE_API_TOKEN=…  CLOUDFLARE_ACCOUNT_ID=…
pnpm --filter @enmo/web run deploy
```

- Write `run deploy`: plain `pnpm deploy` is a built-in pnpm command, not the package script.
- Production builds use `NEXT_PUBLIC_API_URL=same-origin` from `apps/web/.env.production`, so the
  bundle never names the API: moving the API only means changing the Worker's `API_ORIGIN`. For a
  local production build (`next start`) against a local API, keep
  `NEXT_PUBLIC_API_URL=http://localhost:4000` in `apps/web/.env.local`.
- `pnpm --filter @enmo/web run preview` builds the Worker and serves it locally in workerd.
- The app uses no middleware and no image optimisation (`images.unoptimized`), because OpenNext on
  Workers supports neither Node middleware nor the Next image optimiser.

**Deploying from the Cloudflare dashboard (Workers Builds / Git integration).** The repo is a pnpm
monorepo, so the dashboard's defaults (`npm run build`, then `npx wrangler deploy` at the repo root)
fail: the root has no Wrangler config, and a plain `next build` doesn't produce the Worker. In the
Worker's _Settings → Build_, set:

| Setting        | Value                                                     |
| -------------- | --------------------------------------------------------- |
| Root directory | `/` (the repo root, so pnpm installs the whole workspace) |
| Build command  | `pnpm --filter @enmo/web run build:cf`                    |
| Deploy command | `pnpm --filter @enmo/web exec wrangler deploy`            |

- Workers Builds deploys under the dashboard Worker's name, whatever `"name"` says in
  `apps/web/wrangler.jsonc` (`enmo-web`); a mismatch only prints a warning. Nothing in the config
  depends on the name (there is deliberately no `WORKER_SELF_REFERENCE` binding; see the comment in
  `wrangler.jsonc`).
- The `app.enmo.marketing` custom domain needs the `enmo.marketing` zone in the same Cloudflare
  account and no existing DNS record for `app`.
- Under _Settings → Variables and Secrets_, set `API_ORIGIN` and `EDGE_PROXY_SECRET` (see the
  Web variables above). Until the API is live, the pages load but every API call answers 503.

## Credentials needed later

None of these block development: mocks and dry-run cover every integration. Put each one in the
Render `enmo-secrets` group when it arrives.

| Credential                                        | Unlocks                                            | Notes                                                                           |
| ------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------- |
| `ANTHROPIC_API_KEY`                               | The real Arsenal (`LLM_PROVIDER=anthropic`)        | Required by the production config from day one. `DAILY_TOKEN_CAP` bounds spend. |
| Upstash `REDIS_URL`                               | Queues, realtime and OAuth state in production     | Eviction **off**.                                                               |
| `TOKEN_ENC_KEY`                                   | Encrypted social tokens                            | Generate once and back it up.                                                   |
| Cloudflare R2 keys + `assets.enmo.marketing`      | Production media storage and public media URLs     | Also needed before Meta or TikTok can pull media.                               |
| Meta app id + secret, **App Review**              | Phase 4 publishing to Instagram and Facebook       | See the Meta details below.                                                     |
| TikTok client key + secret, **app audit**         | Phase 5 publishing to TikTok                       | See the TikTok details below.                                                   |
| Higgsfield key id + secret, image/video model ids | Real renders (`VISUAL_PROVIDER=higgsfield`)        | The swap is one provider file. The pipeline already runs on MockProvider.       |
| Cloudflare API token                              | Web deploys (`pnpm --filter @enmo/web run deploy`) | _Edit Cloudflare Workers_ template plus the `enmo.marketing` zone.              |

**Meta.**

- App Review must approve `instagram_content_publish` and `pages_manage_posts`.
- The app also uses `pages_show_list`, `pages_read_engagement`, `instagram_basic`,
  `instagram_manage_insights`, `read_insights` and `business_management`.
- Redirect URI: `https://api.enmo.marketing/v1/oauth/meta/callback`.
- Start the review during Phase 3, because it takes days.

**TikTok.**

- Uses the Content Posting API.
- An unaudited app can only post `SELF_ONLY`. Set `TIKTOK_APP_AUDITED=true` once the audit passes.
- Redirect URI: `https://api.enmo.marketing/v1/oauth/tiktok/callback`.
- Verify `assets.enmo.marketing` as a URL prefix for `PULL_FROM_URL` uploads.

## Contributing

**Toolchain.**

- Node 22.22.2 and pnpm 10.33.0. Use pnpm only: no npm or yarn lockfiles.
- The versions pinned in [DESIGN §J](docs/DESIGN.md#j-full-pin-table) are deliberate. Don't bump
  them to `latest`:
  - TypeScript 7 is the Go port.
  - ESLint 10 breaks `eslint-config-next`.
  - Prisma 8 is a release candidate.
  - `@playwright/test` must match the preinstalled Chromium.
- New dependency builds must be allowed in `pnpm-workspace.yaml` (`allowBuilds`).

**Code.**

- TypeScript strict, ESM, small cohesive modules. Comments explain _why_, not _what_.
- Validate with zod at every boundary: env (`config.ts`), request bodies, and responses. The API
  encodes every response through its schema, so send timestamps as ISO strings.
- Shared shapes (enums, DTOs, RBAC, approval chain, status maps) live in `@enmo/shared`, which has
  no Node dependencies.
- Every non-2xx response is `{ "error": { "code", "message", "details"? } }`.
- Each API route declares its capability (`requireCap`). The web app uses the same matrix to hide
  controls, but hiding a control is never the enforcement.

**Adding things.**

- **A new env var** goes in `apps/api/src/config.ts`, `apps/api/.env.example` and the table above.
  If production needs it, it also goes in `render.yaml` (`enmo-shared`, or `enmo-secrets` in the
  Dashboard).
- **A new API runtime dependency** goes in `apps/api/package.json`. tsup bundles only `@enmo/*`,
  and `scripts/smoke-api.mjs` fails when a dependency is missing.
- **A schema change**: edit `packages/db/prisma/schema.prisma`, then run `pnpm db:migrate`
  (`prisma migrate dev`) to create a migration and commit it. Never edit an applied migration.
  Deploys and CI run `migrate deploy`.

**Before you push.** Run `pnpm turbo run lint typecheck test` and `pnpm format:check`. For anything
touching the API bundle or the web build, also run `node scripts/smoke-api.mjs` and
`pnpm --filter @enmo/web build:cf`.

**Parallel work.** Phase work is split into units that own disjoint files, listed in
[DESIGN §I](docs/DESIGN.md#i-parallel-unit-file-ownership-step-b). The shared files
(`schema.prisma`, `package.json` files, the lockfile, `packages/shared/src/index.ts`,
`routes/index.ts`, `jobs/registry.ts`, `deps.ts`, the Sidebar) change only in a phase's
integration step.
