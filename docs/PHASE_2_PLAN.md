# Phase 2 plan

The owners approved all of Phase 2 on 10 Oct 2026 ("add them all and more"), so ENMO OS covers a client end to end: intake, creation, client sign-off, publishing, results and the paperwork. This document is the contract for that work. `docs/UI_REVISION_2026-10.md` has the background (the recording, Phase 1, and the research on what to reuse).

## What gets added

**What the client sees (no login)**
1. **Approval by link** (unit A): the client reviews a campaign's posts and approves or asks for changes.
2. **Client reports** (unit E): a branded report page per period, with a written summary, a share link and print-to-PDF.
3. **Contracts** (unit F): drafted from the approved plan, accepted by the client by link.

**Intake and the client's profile**
4. **Resumable uploads** (unit B): footage, voice notes, brand files.
5. **Voice notes and transcripts** (unit B).
6. **The client's skill file** (unit D): a versioned profile every agent reads and the Analyst updates.
7. **Brand kit from the client's website** (unit D).

**Creation**
8. **Raw footage to short posts** (unit G, after B): ranked clip candidates, then rendered 9:16 clips.
9. **Brainstorm notebook** (unit C): links with previews, notes, images, comments, "turn into a brief".
10. **Media Buyer, advisory** (unit H): a media plan from the brief and a budget.

**Publishing and monitoring**
11. **Results screen** (unit E): per-client performance from the metrics already collected.
12. **Monitor alerts** (unit E): posts far under or over the account's baseline.
13. **Provider usage** (unit I): what each provider was used for and what it cost.

**Needs the owners' accounts, so it is not built here**
- Live publishing: the code exists; it needs the Meta and TikTok apps approved and their keys.
- Google Drive import and archive: needs a Google app.
- Sending links by email: needs SMTP details. Until then links are copied or sent on WhatsApp.
- Transcription at scale: needs a Whisper server or an API key. Locally it runs with the mock provider or a local Whisper command.

## Risk, go-ahead and rollback

- **Risk: high.** It adds a migration, public (no-login) routes and file uploads.
- **Go-ahead:** given by the owners for the whole phase. Nothing deploys from a workstation: it lands through a pull request, with checks and an independent review.
- **Rollback:** migration `0011_phase2_foundation` is additive only (12 new tables with their enums, 3 new `Client` columns that are nullable or defaulted, 1 new `AgentName` value). The previous release runs unchanged against the migrated database, so rolling back is deploying the previous release. The new tables can stay. If they must go, drop them in reverse dependency order; the enum value can stay unused.
- **After release:** check `/readyz`, open one review link in a private window, upload one small file, and confirm an existing campaign still plans, renders and schedules.

## How the work is split

The repository's own method (DESIGN §I): **Step A** lays the shared foundation and registers a stub for everything; **units** fill in their own files in parallel, each in its own git worktree and branch, and never edit Step A's registries except where this document says so.

### Step A (done, on `moe/phase2`)
- The whole Phase 2 data model in one migration, the Prisma-mirrored enums in `packages/shared/src/enums.ts`, and the `MEDIA_BUYER` agent name.
- Capabilities in `packages/shared/src/rbac.ts`:
  - everyone: `uploads.read`, `uploads.write`, `clips.manage`, `brainstorm.read`, `brainstorm.write`, `clientReviews.handle`, `reports.read`, `contracts.read`, `mediaPlans.read`, `mediaPlans.request`;
  - manager and admin: `clientProfile.write`, `shareLinks.manage`, `reports.manage`, `contracts.manage`, `mediaPlans.approve`.
- One realtime event for everything new: `entity.updated {entity, id, clientId, campaignId}`. The API sends it with `entityUpdated(deps, entity, subject)` (`apps/api/src/realtime/entity.ts`). The web refetches every query whose key starts with `PHASE2_ROOT[entity]` (`apps/web/src/hooks/query-keys.ts`), so a unit builds its keys as `[...PHASE2_ROOT.upload, "list", filters]` and needs no event of its own.
- **Share links** (the no-login link core, used by units A, E and F):
  - `packages/shared/src/dto/share-link.ts`: DTOs, `shareLinkPath(kind, token)`, `PublicLinkHeader`.
  - `apps/api/src/services/share-links.ts`: `createShareLink`, `listShareLinks`, `revokeShareLink`, and **`resolveShareLink(deps, token, kind, {countOpen})`**, which every public route calls first. Unknown, expired, revoked and wrong-kind tokens all get the same 404.
  - `apps/api/src/routes/share-links.ts` (team side) and `routes/public-links.ts` (`publicLinkGuard(app)` rate limit and `PUBLIC_ROUTE` config for public routes).
  - Web: `components/share/ShareLinkPanel.tsx` (make, copy, WhatsApp, revoke), `hooks/useShareLinks.ts`, and `components/public/PublicShell.tsx` with `PublicLinkInvalid` and `PublicLinkLoading` for the public pages.
  - Public pages live at `/review/<token>`, `/report/<token>` and `/contract/<token>` (outside the `(app)` route group, so no sign-in).
- Stubs registered once, each owned by one unit:
  - shared: `dto/{upload,clip,brainstorm,client-profile,client-review,results,contract,media-plan,provider-usage}.ts`, `contracts/{clips,profile,report,media-buyer}.ts`;
  - API routes: `routes/{uploads,clips,brainstorm,client-profile,client-reviews,public-review,results,reports,public-report,contracts,public-contract,media-plans,provider-usage}.ts`;
  - jobs (name, payload, id, queue and a stub processor): `upload.transcribe`, `clips.pick`, `clip.render`, `brandkit.extract`, `report.build`, `mediaplan.draft`, and the daily `tick.reports`;
  - web: sidebar entries and placeholder screens for Brainstorm (`/brainstorm`) and Results (`/results`); `components/chat/ThreadExtras.tsx` rendering `ReviewLinkAction` (A), `ContractAction` (F) and `MediaPlanSection` (H) in every campaign thread; client page tabs `ProfileTab` (D), `ClientAccessTab` (A) and `ContractsTab` (F) under `components/clients/tabs/`.
- `Client` gained `website`, `logoUrl` and `requireClientApproval`, all in `ClientDto` and accepted by `PATCH /clients/:id`.
- `lib/brief-handoff.ts`: another screen starts a brief with text (`setBriefHandoff({clientId, text})`, then go to `briefHandoffHref(clientId)`).

### Rules for every unit
1. **Stay in your files.** Fill in your stubs and add files under your own folders. Do not edit: `schema.prisma`, any migration, `packages/shared/src/{index,enums,rbac}.ts`, `apps/api/src/routes/index.ts`, `apps/api/src/jobs/{queues,registry,schedulers}.ts`, `apps/web/src/lib/{nav,realtime-events}.ts`, `apps/web/src/hooks/query-keys.ts`, `components/chat/{ThreadExtras,CampaignThread}.tsx`, `components/clients/ClientDetailScreen.tsx`. If you believe one of them must change, stop and say so in your report instead.
2. **Append-only exceptions**, kept to the end of the list or block so merges stay simple:
   - `apps/api/test/integration/rbac-matrix.test.ts`: add your routes to `ROUTES` (every registered route must be listed).
   - `apps/api/src/config.ts` and `apps/api/.env.example`: your own env keys.
   - `apps/api/src/deps.ts`: your own provider, when you add one.
   - `packages/agents/src/{definitions,prompts}/index.ts` and `src/llm/mock/index.ts`: your own agent action.
   - Anything else this document names under your unit.
3. **Reuse before writing.** Read the neighbouring code first and follow it: services take `deps` and a `ServiceUser`, routes declare their access rule with `requireCap`, DTOs are zod schemas without transforms, stored JSON is read with `parseStored`, web data goes through TanStack Query hooks, pure logic lives in a `*-model.ts` with a test beside it. Use the existing UI kit in `apps/web/src/components/ui`.
4. **Write like the code around you:** the same comment density, naming and idiom. User-visible words are plain and specific; no slogans.
5. **Tests are part of the unit.** Pure logic gets unit tests; every route gets integration tests, including its access rule and the refusals; a bug fix gets a test that fails without it.
6. **Security.** Public routes return nothing about the team, other clients, prompts, costs or internal notes. Never fetch a URL a user typed without the allow-list or the guarded fetcher this document names. Never buffer a whole upload in memory. Never log or print a secret.
7. **No new dependency** unless this document names it for your unit.
8. **Verify, then commit on your branch.** `~/bin/p2-verify.sh <your-worktree> all` must pass (lint, typecheck, unit tests, and the API integration suite on your own test database). Stage files by explicit path; no `git add -A`, no `--no-verify`, no push. Do not start the dev servers on ports 3000 or 4000 and do not run the Playwright suite: the integrator does both.
9. **Report honestly:** what you built, what you left out and why, anything you could not verify, and every file you touched outside your own folders.

## Units

### Unit A: approval by link
**For:** the client signs off posts without an account; the team sees the answer where it already works.

**Owns:** `packages/shared/src/dto/client-review.ts`; `apps/api/src/routes/{client-reviews,public-review}.ts`, `services/client-reviews.ts`; `apps/web/src/app/review/[token]/`, `components/review/`, `components/clients/tabs/ClientAccessTab.tsx`, a hooks file.
**May also edit:** `apps/api/src/jobs/processors/publisher-schedule.ts` (the gate), `packages/shared/src/dto/post.ts` and the posts service (an optional `clientReview` summary on `PostDto`), `apps/web/src/components/approvals/ApprovalTile.tsx` and `components/shell/NotificationBell.tsx` (showing the client's answer).

**Behaviour**
- A manager makes a review link for a campaign from its thread (`ReviewLinkAction`, using `ShareLinkPanel` with kind `APPROVAL`).
- `GET /v1/public/review/:token` returns the header and the campaign's posts that are ready for a client (waiting for approval, approved or scheduled): type, planned date, platforms, each platform's caption, the current visuals, and the client's own latest answer. Nothing internal.
- `POST /v1/public/review/:token/posts/:postId` with `{decision, comment?, reviewerName}` stores a `ClientReview` (comment verbatim), audited with the address. The latest answer per post wins; an answer about an older version of the post shows as out of date.
- Team side: `GET /v1/client-reviews` (filters: client, campaign, post, unhandled) and `POST /v1/client-reviews/:id/handle` to set a change request aside, or to pass it on as a normal "Request changes" by the handling teammate, with the client's words as the feedback.
- `Client.requireClientApproval` (set on `ClientAccessTab`): when on, `publisher.schedule` schedules a post only once the client approved the version that was approved internally. Until then the post says it is waiting for the client. When the client approves later, scheduling starts then.

**Accept**
- A link works in a private window with no session; a bad, expired or revoked token gets the one "no longer valid" page.
- The page shows only that campaign's posts and nothing internal (no QA notes, prompts, costs or teammates' names).
- With the switch off, every existing test passes unchanged. With it on, nothing schedules before the client's approval, in either order of the two approvals.
- The client's answer appears on the approval tile and in the bell without a reload.

### Unit B: uploads, voice notes, transcripts
**For:** raw footage, voice notes and brand files get into the system and become text the agents can read.

**Owns:** `packages/shared/src/dto/upload.ts`; `apps/api/src/routes/uploads.ts`, `services/uploads.ts`, `jobs/processors/upload-transcribe.ts`; `packages/providers/src/transcription/`; `apps/web/src/components/uploads/`, a hooks file.
**May also edit:** `packages/providers/src/storage/` (a streaming write: a file or stream into Storage without buffering), `apps/web/src/components/lab/{LabScreen,lab-model}.ts(x)` (a Footage shelf), `components/chat/{NewBriefForm,MessageField}.tsx` (the voice-note button), `apps/api/src/plugins/security.ts` (only what the tus routes need: their binary bodies and their headers, with tests). `CreateClientDialog.tsx` is unit D's; the integrator removes its "Coming next" row.
**New dependencies allowed:** `@tus/server`, `@tus/file-store`, `@tus/s3-store` (API) and `tus-js-client` (web), all MIT.

**Behaviour**
- Resumable uploads over the tus protocol under `/v1/uploads/tus`, behind `uploads.write`. Creating one needs the client, the kind, the file name and type; the `Upload` row exists from the first byte (`UPLOADING`) and becomes `READY` with its storage key and URL when the last byte lands. Files go to `clients/<clientId>/uploads/<uploadId>.<ext>` in Storage (local disk or R2), never through memory.
- Limits by kind (type and size), with `UPLOAD_MAX_BYTES` (default 5 GB).
- `GET /v1/uploads` (by client and kind), `GET /v1/uploads/:id`, `GET /v1/uploads/:id/transcript`, `PATCH /v1/uploads/:id` (the note), `POST /v1/uploads/:id/archive`, `POST /v1/uploads/:id/transcribe` (ask again).
- Uploads and rendered clips are private files, not assets: written to a private space in Storage (a directory `/files` cannot reach, or the R2 bucket named by `R2_PRIVATE_BUCKET`), with no public link at all, and served only by `GET /v1/uploads/:id/file` and `GET /v1/clips/:id/file|poster` to a signed-in team member (`uploads.read`, byte ranges for seeking, `?download=1`). `UploadDto.url` and the clip's `url`/`posterUrl` are those API paths. Without `R2_PRIVATE_BUCKET` on R2, uploads fall back to the public bucket under a 128-bit random key, and `GET /v1/capabilities` (`storage.footagePrivate`), the Integrations screen and the Footage shelf say so. Publishable assets (what Meta and TikTok fetch) stay public. A finished clip is copied to the public asset space only when it becomes a post (unit G).
- A `TranscriptionProvider` in `packages/providers` with a mock (deterministic, for tests and the keyless demo), a local command (`WHISPER_COMMAND`), and an OpenAI-compatible HTTP provider (`TRANSCRIPTION_API_URL`, `TRANSCRIPTION_API_KEY`). `TRANSCRIPTION_PROVIDER` picks one; mock is the default. Footage and voice notes are transcribed when they become `READY` (`upload.transcribe`), with segments and word timings when the provider gives them.
- Web: an uploader with progress, pause and resume that survives a reload; the Lab's Footage shelf listing a client's uploads with their transcript; a voice-note button (record or pick a file) in the Brief composer whose transcript can be put into the brief.

**Accept**
- An interrupted upload resumes from where it stopped. A 200 MB file never raises the API's memory by its size (streamed).
- A voice note recorded in the browser appears as an upload, then its transcript appears without a reload, and "Use in the brief" puts the text in the composer.
- Wrong type, too large, another client's upload id, or no `uploads.write`: refused, with tests.

### Unit C: Brainstorm
**For:** a shared notebook per client that turns saved inspiration into a brief.

**Owns:** `packages/shared/src/dto/brainstorm.ts`; `apps/api/src/routes/brainstorm.ts`, `services/{brainstorm,oembed}.ts`; `apps/web/src/components/brainstorm/` (replace the placeholder screen), a hooks file.

**Behaviour**
- Items per client: a link, a note or an image by `https` address. (Voice-note items are wired by the integrator once unit B lands; leave `VOICE` out of the create form but render it if present.)
- A link's preview comes from oEmbed, only for an allow-list of providers (YouTube, Instagram, Facebook, Threads, TikTok, Vimeo), each with a fixed endpoint host. The server calls the provider's endpoint with the link as a parameter and never fetches the link itself. It stores provider, title, author and thumbnail, and never stores or renders the provider's HTML. A YouTube item may play in a `youtube-nocookie.com` frame built from the parsed video id. Any other link is saved as a plain link card.
- Comments, pin, archive, edit of title and text. Everyone on the team can read and write.
- "Turn into a brief": select items, then the Brief opens for that client with a starting text that lists them (`lib/brief-handoff.ts`).
- Screen: the shared client column (`components/clients/ClientRail.tsx`), a board of cards, an add box, filters by kind, pinned first.

**Accept**
- Adding a YouTube or Instagram link shows its preview within a few seconds; a provider that is down still saves the link.
- The server never requests a host outside the allow-list (tested with a fake fetch).
- A hand-off opens the Brief with the client picked and the text in the composer.

### Unit D: the client's profile
**For:** each client has a profile the agents actually read, started from its website.

**Owns:** `packages/shared/src/dto/client-profile.ts`, `contracts/profile.ts`; `apps/api/src/routes/client-profile.ts`, `services/{client-skill,brand-kit}.ts`, `lib/safe-fetch.ts`, `jobs/processors/brandkit-extract.ts`; the `MANAGER.profile` agent action (definition, prompt, mock); `apps/web/src/components/clients/tabs/ProfileTab.tsx`, `components/profile/`, a hooks file.
**May also edit:** where the agents' brand context is built and rendered (so the skill file reaches every agent), `apps/api/src/jobs/processors/analyst-client.ts` or the learning module (the Analyst adds what it learned to the skill file), `components/clients/CreateClientDialog.tsx` (a website field).

**Behaviour**
- **Skill file:** markdown, versioned (`ClientSkill`). `GET /v1/clients/:id/skill` (current and history), `PUT` to save a new version (`clientProfile.write`), restore an older one. The current version is part of the brand context every agent gets. After each weekly analysis the Analyst appends what it learned as a new version.
- **Brand kit:** `POST /v1/clients/:id/brand-kit {url}` queues `brandkit.extract`. The job reads the site with the guarded fetcher: `https` only, the host must resolve to a public address (no private, loopback or link-local ranges, checked again on every redirect), a time limit and a size cap. It reads the page and its style sheets and proposes logo candidates, colours, fonts and sample text. `MANAGER.profile` turns the text and the discovery answers into a voice summary and a first skill file. A person reviews the proposal and applies what they choose (logo, site, palette and type where the visual style has a place for them, voice, skill file), or dismisses it.
- Creating a client with a website queues its brand kit.

**Accept**
- The fetcher refuses private and loopback addresses, redirects into them, plain `http`, and oversized or non-text responses (each tested).
- Extraction is deterministic on fixture HTML and CSS.
- An agent's prompt for a client with a skill file contains it; without one, prompts are unchanged.

### Unit E: results, monitor alerts, client reports
**For:** the team sees how each client's posts did, is told when one needs attention, and sends the client a report.

**Owns:** `packages/shared/src/dto/results.ts`, `contracts/report.ts`; `apps/api/src/routes/{results,reports,public-report}.ts`, `services/{results,reports}.ts`, `jobs/processors/{report-build,tick-reports}.ts`; the `ANALYST.report` agent action; `apps/web/src/components/results/` (replace the placeholder screen), `app/report/[token]/`, a hooks file.
**May also edit:** the `AlertKind` enum in `packages/shared/src/events.ts`, the dashboard alerts service and `components/dashboard/alerts-model.ts` (two new alert kinds).

**Behaviour**
- **Results:** `GET /v1/results?clientId&from&to`: posts published in the range with their latest captured metrics, totals, engagement rate against the account's baseline, breakdowns by platform and post type, best and worst posts. Read from `PerformanceMetric`, `AccountBaseline` and the posts; nothing new is collected.
- **Monitor alerts:** a post live within the last 14 days whose latest engagement rate is under half, or over twice, its account's baseline (once it has a 24-hour capture) is an open alert of kind `underperforming` or `outperforming`, linking to Results.
- **Reports:** `POST /v1/reports {clientId, periodStart, periodEnd}` creates a draft and queues `report.build`, which snapshots the numbers (`ReportData`) and has `ANALYST.report` write the summary. A person edits the summary, marks it ready, and makes a link (`ShareLinkPanel`, kind `REPORT`). `tick.reports` builds last month's report for every active client that published in it, once.
- **Public page** `/report/<token>`: the summary, the numbers and the top posts, with a print style sheet so "Print" gives a clean PDF.

**Accept**
- Every number on Results equals the database aggregate (tested on seeded metrics), in the client's time zone.
- A period builds once per client; building it again refreshes the draft, never a report already sent.
- The public report contains no costs, prompts, internal notes or teammates' names.

### Unit F: contracts
**For:** an approved plan becomes an agreement the client accepts by link.

**Owns:** `packages/shared/src/dto/contract.ts`; `apps/api/src/routes/{contracts,public-contract}.ts`, `services/{contracts,contract-template}.ts`; `apps/web/src/components/contracts/` (including `ContractAction`), `components/clients/tabs/ContractsTab.tsx`, `app/contract/[token]/`, a hooks file.

**Behaviour**
- "Draft contract" on a campaign with an approved plan fills a markdown template from the client, the brief and the plan's deliverables and dates, with the fee, currency and term as fields. Numbered `ENMO-<year>-<4 digits>`, unique.
- A draft is edited freely. Sending it freezes the body and makes a link (`ShareLinkPanel`, kind `CONTRACT`). A sent contract can be withdrawn to draft while it is not accepted, or voided.
- **Public page** `/contract/<token>`: the agreement, then "I agree" with the signer's full name. Accepting stores the name, the time, the address and the hash of the body, and nothing can change after that. The client can decline with a reason. Print style sheet.
- Markdown is rendered by a small, safe renderer (headings, paragraphs, lists, bold, italics): no raw HTML.
- The team's screens say this is a starting template to be checked by a lawyer; the client's page does not carry internal notes.

**Accept**
- The accepted hash equals the hash of the body the client saw; an accepted contract refuses every edit.
- Accept and decline are audited with the address; a second accept is refused.
- Only `contracts.manage` drafts, sends, withdraws and voids; everyone on the team can read.

### Unit G: raw footage to short posts (after unit B)
**For:** a long recording becomes several captioned shorts a person chose.

**Owns:** `packages/shared/src/dto/clip.ts`, `contracts/clips.ts`; `apps/api/src/routes/clips.ts`, `services/clips.ts`, `jobs/processors/{clips-pick,clip-render}.ts`; the `VISUAL_DIRECTOR.clips` agent action; `apps/web/src/components/clips/`, a hooks file.
**May also edit:** the Lab's Footage shelf from unit B (opening an upload shows its clips), `packages/providers/src/video/` (a trim and reframe function), `packages/motion` (a caption overlay).

**Behaviour**
- "Find clips" on a transcribed upload queues `clips.pick`: `VISUAL_DIRECTOR.clips` reads the transcript with its timings and proposes ranked stretches of 15 to 60 seconds, each with a title, the hook line, a score out of ten and the reason. Boundaries snap to sentence ends from the transcript.
- The team previews a candidate in the browser straight from the source (the video element with a time range), edits its start and end, and selects or dismisses it.
- "Render" queues `clip.render` for the selected ones: trim, reframe to 9:16, burn word-by-word captions from the transcript, store the file, mark `READY`. Without an engine on the server (no ffmpeg), it says so plainly instead of failing silently.
- **A clip post.** "Make a post" on a `READY` clip (`POST /v1/clips/:id/post`, `clips.manage`) makes an ordinary REEL: campaign (the client's, in production), platforms (the client's own, able to take the clip's length) and a caption that passes the checks of a copy edit. The post is created `PENDING_APPROVAL` with an open approval round (`openApprovalRound`), so approval, the client's approval, scheduling and the Publisher are the existing code and nothing special-cases it. Its video is a copy of the clip made in the public asset space (as the post's one current take: `Asset.provider = "clip"`, with the real length, size and 1080x1920); the private clip stays private and untouched. The clip it came from is `params.fromClip` of that asset, so there is no new column and no migration; a clip's live post is the newest such asset whose post still exists in a campaign that is not archived (a second request is a 409 naming it).
- **No plan behind it.** No agent wrote the post, so none can rewrite it: asking for changes on it is answered with a 409 saying to edit the caption (the existing `PATCH /posts/:id/copy`, which cancels the open round and opens the next), and the Approvals buttons show Approve and Edit only (`PostDto.source`). Reviewers are told no agent checked it (`qaNotes`). Its TikTok variant is flagged AI-generated like every post's (`is_aigc` is set unconditionally by the TikTok publisher); that flag is not changed here.

**Accept**
- Candidates never overlap, stay inside the upload's length and start and end on sentence boundaries (tested with the mock agent).
- A rendered clip has the chosen range to within a frame and its captions match the transcript's words.
- Arabic captions shape and run right to left.
- A clip post appears in Approvals, is approved, held for a client that requires approval until the client approves it by link, scheduled and published (dry run); the copy is reachable publicly and the clip's own file is not; another client's campaign, an archived client or campaign, a clip that is not `READY`, a banned word and a second request are refused (`clip-posts.test.ts`).

### Unit H: the Media Buyer (advisory)
**For:** a campaign gets a paid-media plan a person can check and apply by hand.

**Owns:** `packages/shared/src/dto/media-plan.ts`, `contracts/media-buyer.ts`; `apps/api/src/routes/media-plans.ts`, `services/media-plans.ts`, `jobs/processors/mediaplan-draft.ts`; the `MEDIA_BUYER.plan` agent action (definition, prompt, mock); `apps/web/src/components/media-plan/` (including `MediaPlanSection`), a hooks file.
**May also edit:** `apps/web/src/components/approvals/PlansPanel.tsx` (a media plan waiting for approval shows there too).

**Behaviour**
- On a campaign with an approved plan, "Ask for a media plan" takes the budget, the currency and a free-text request (markets, goal, limits) and queues `mediaplan.draft`.
- `MEDIA_BUYER.plan` reads the brief, the client's discovery answers and profile, the planned posts and the request, and returns: the objective, the split of the budget by platform with the reason, audiences, placements, flight dates inside the campaign window, a KPI and target per platform, which posts to put money behind, a test matrix, and ad-copy variants for the boosted posts. Code checks that the split adds up to the budget and the dates sit in the window.
- A manager approves a plan or asks for another version with feedback; a new version supersedes the old. Export as CSV.
- It is advisory: the screen says a person applies it in the ad accounts by hand. Nothing writes to an ad platform.

**Accept**
- The split always sums to the budget to the cent; a plan that doesn't is rejected and retried by the runner's validation.
- Versions and approval are audited; only `mediaPlans.approve` approves.
- With the mock agent the whole flow works without a key.

### Unit I: provider usage
**For:** the team sees what the system spent and on what.

**Owns:** `packages/shared/src/dto/provider-usage.ts`; `apps/api/src/routes/provider-usage.ts`, `services/provider-usage.ts`; a card on Command Center (`apps/web/src/components/command/`).

**Behaviour:** `GET /v1/provider-usage?days=30` (`budget.read`): per provider, what was used in the period from the system's own records (agent runs and tokens with their estimated cost from `packages/shared/src/pricing.ts`, images and seconds of video rendered, transcripts, clips). It is labelled as the system's own count, not the provider's bill, and says which providers are in test mode.

**Accept:** the figures equal the aggregates of the rows they are counted from (tested).

### Unit J: integrations hub
**For:** the owners get one obvious place for every outside service they will connect later, so that when a key or an account arrives it already has a home. The places are built; adapters for services that have none yet are not.

**Owns:** `packages/shared/src/{integrations.ts,dto/integrations.ts,dto/client-connections.ts}`; `apps/api/src/routes/{integrations,client-connections}.ts`, `services/{integrations,client-connections}.ts`; `apps/web/src/components/integrations/`, `components/clients/tabs/ConnectionsTab.tsx`, a hooks file.
**Touches shared registries (append only):** `rbac.ts` (`integrations.read`), `index.ts`, `routes/index.ts`, `nav.ts` and the sidebar icons, `ClientDetailScreen.tsx` (one tab; the tabs become controlled so a link can switch to `accounts`), `schema.prisma` and migration `0012`, `config.ts` and `.env.example`, `AUDIT_ACTIONS`.

**Behaviour**
- One typed catalogue of every outside service, once: group, what it is used for, which ENMO OS screens it will feed, `live` (an adapter exists) or `reserved` (a place only, nothing calls it), the workspace settings it reads, the per-client ids it needs, a short "what you need" checklist (app, review, verification, plan), the official docs link and any catch. Requirements are worded as "check the provider's current terms before applying".
- `GET /v1/integrations` (`integrations.read`, managers and admins): the catalogue plus, per entry, `status` (`connected`, `partial`, `not_set`), each setting as `{ name, set }`, and how many clients have each per-client id filled. It never returns a value, a prefix, a length or a hash of a secret.
- Integrations screen at `/integrations`: grouped cards with status, use, where it shows up, the checklist, each setting marked set or missing, the catch and a docs link. Keys are set in the server's environment, never typed into the screen.
- `Client.connections` (JSON, `{}` by default): the per-client ids of reserved services (Meta ad account, LinkedIn organization, TikTok advertiser, WhatsApp number, Telegram chat, Drive folder, Canva brand template, ElevenLabs voice). Ids, not secrets. `GET` and `PUT /v1/clients/:id/connections` (`clients.read`, `clientProfile.write`), audited as `client.connections`, refused on an archived client.
- A "Connections" tab on the client page lists one row per field with where to find the id, marked "Reserved: nothing uses this yet"; the live accounts stay on the Accounts tab.

**Accept**
- With no new setting present the API boots and every reserved entry reads `not_set`; a setting that is present shows as set and its value appears nowhere in the response (tested by searching the body for the secret).
- Every `clientField` in the catalogue exists in `ClientConnections`; ids are unique; every docs link is `https`.
- Another client's id, a malformed id, a role without `clientProfile.write` and an archived client are all refused (tested); a save leaves an audit row.
- **Rollback:** the migration only adds `Client.connections`. Undo it with `ALTER TABLE "Client" DROP COLUMN "connections"`; nothing else reads the column.

## Order
1. Step A (done).
2. Units A, B, C and D in parallel.
3. Units E, F and H in parallel, then G (it needs B), then I and J.
4. Integration on `moe/phase2`: merge each unit, wire what crosses units (voice notes in Brainstorm), run the full CI and the end-to-end suite, check every screen, then an independent review and its fixes.
