# Full ENMO experience: milestone log

Working log for `2026-11-05-gitnexus-plan-enmo-full-experience-integration.md`. One section per
milestone: what works, the evidence, what is not verified. Branch `moe/full-experience`, cut from
`moe/first-time-easy` at `4b6c506`. Nothing here is deployed or pushed; every check ran on this
machine against the mock model, stand-in pictures and dry-run publishing unless a line says
otherwise.

## Starting state (2026-11-05)

- Checkout verified: `~/EnmoOs-easy` on `moe/first-time-easy` at `4b6c506`, clean apart from the
  untracked `docs/plans/`. Its dev servers (3390/4390, database `enmo_show`) are the owner's look
  at the earlier work and are left alone.
- This work is in its own worktree, `~/EnmoOs-full`, with both plans copied in.
- The plan assumes Docker for OpenDesign. This machine has none (not in WSL, not on Windows) and no
  root, so OpenDesign runs from source at the pinned commit instead (see Milestone 0).

## Milestone 0: OpenDesign feasibility gate

Status: **done, committed locally. The gate passes without a fork.**

What works:

- The whole OpenDesign web UI (pinned `open-design-v0.27.0`, commit `77b8eb8`) runs inside a frame
  on an ENMO-style page, through ENMO's own gateway, at 1440×900 and 390×844. Detail and the
  list of what running it taught: `2026-11-05-open-design-contract-notes.md`.
- The gateway is real ENMO API code, not a throwaway: `apps/api/src/design/od-policy.ts` (one
  table: what passes, what is tied to a project or a run, what is admin-only, what is refused) and
  `od-gateway.ts` (streams both ways, strips the browser's identity going in and the daemon's
  cookies and sign-in challenges coming out). No ENMO schema change yet.
- OpenDesign runs from source on this machine (no Docker here): `scripts/design/od-up.sh`,
  loopback only, its own home and data directory, a PATH with no agent CLI on it.

Evidence (2026-11-05, this machine, synthetic content only):

- Gateway unit tests against a fake daemon: 47 passed (`pnpm --filter @enmo/api exec vitest run
--project unit src/design`). API typecheck and lint clean.
- `apps/web/scripts/design-proof.mjs` against the real daemon: 75 of 75 checks passed, run twice
  (once from a scratch copy, once from the copy in this repository).
- With the daemon stopped: 502 with a plain message; 200 again after restart.
- `GET /api/agents` on the daemon: 27 runtimes known, 0 available; every searched directory is
  under the isolated home.
- Looked at: desktop and phone screenshots of the project, files, viewer, a failed run, Home,
  Design systems, Plugins and Settings inside the frame.

Not done or not verified:

- **No design was generated.** There is no agent runtime on this machine that is not the owner's
  own signed-in CLI, and this work does not use that. Runs are proven up to the honest failure
  `AGENT_UNAVAILABLE`.
- The session in the harness is a test cookie. The real hand-over from an ENMO session (one-time
  code, per-project scope cookie) is Milestone 5.
- No container digest was verified: there is no container here. The source commit is pinned.
- Production hosting is unproven: the live site is two zip uploads to shared Node hosting, and
  OpenDesign is a third long-running service with its own storage and its own origin.
- OpenDesign's own brand and cloud offers show inside the frame (see the notes).
- Framing by a page on another site was blocked in the browser by the cookie not being sent; the
  framing header itself is covered by the unit tests only.

## Milestone 1: shared shell

Status: **done, committed locally.**

What works:

- Seven main destinations in one row at every width: Home, Brief, EnmoLab, Calendar, Results,
  Clients, More (`lib/nav.ts` `MAIN_TABS`, `shell/TopNav.tsx`). Below 1024px the row sits under the
  mark and scrolls sideways; the phone menu button and drawer are gone.
- Right tools rail (`shell/ContextRail.tsx`, `lib/context-tools.ts`): a destination's other screens
  (Home: Overview; Brief: Brainstorm, Logo ideas; EnmoLab: Approvals; More: The Team, Developer,
  Admin), tools a page adds for itself (`lib/page-tools.ts`, no caller yet), and Help. Every tool
  is a link to a real place.
- Client bar (`shell/ProjectBar.tsx`) on every screen that works on a client: one native picker
  that keeps the screen, keeps the filters that still apply (the month, the date range) and swaps
  the client. It is now the only client picker on Approvals, Calendar and Results. A client a
  screen shows by default (Results' first client, Brief's only client) is named in the bar but not
  carried to other screens.
- `/home` is the action hub (`components/home/`): the next decision from the real queues (posts
  waiting on the viewer, then a plan waiting, worded by whether the viewer may start it), two ways
  to start, client projects, recent work. `/` and sign-in land there. `/brief` is the conversation
  workspace. `/vault` and `/integrations` still redirect; `?clientId=` still opens.
- Names: "My work" is EnmoLab and "To approve" is Approvals everywhere.
- Keyboard: "G then H" is now Home, "G then O" Overview, "G then I" Logo ideas.

Evidence (2026-11-05, this machine):

- `pnpm format:check`, web typecheck and web lint: clean.
- Web unit tests: 742 passed in 75 files (new: `nav.test.ts`, `context-tools.test.ts`,
  `home-model.test.ts`).
- Browser tests on ports 3993/4993, database `enmo_e2e_full`: `first-time.spec.ts` (desktop and
  390×844: every main place reachable, More opens inside the window, 44px rail targets, no
  sideways scroll on 11 screens) and the new `shell.spec.ts` (the client bar) pass. Whole suite:
  44 of 44 passed twice before the review fixes; after them 44 passed and 1 failed
  (`phase6.spec.ts` alerts panel), which then passed alone (5 of 5). Treated as a timing flake
  under load; not re-run a third time as a whole suite.
- Looked at: desktop and phone screenshots of Home, Overview, EnmoLab and Clients.
- Independent read-only review of the diff; its eleven findings were fixed in this commit except
  the ones listed below.

Not done or not verified:

- Phone focus order: the keyboard goes mark, tabs, tools while the phone shows mark, tools, tabs.
- Brief still has its own "Who is it for?" picker next to the client bar (they agree; Milestone 3
  rebuilds Brief around the bar). EnmoLab, Brainstorm and Brief still have their client columns.
- Calendar's month table can scroll sideways inside its own box at some widths (768–815px and
  1024–1115px by the reviewer's arithmetic; not measured in a browser).
- At widths under 360px the top bar was reasoned about, not measured.
- Dark appearance, Arabic client names and a screen reader were not exercised in a browser.

## Milestone 2: client projects

Status: **done, committed locally.**

What works:

- **Anyone signed in can start a client project.** A new capability, `clients.create`, is held by
  every role. Without `clients.write` only the name, website and time zone are taken from the
  request; a client's settings, approval chain, accounts and archiving stay with managers and
  admins. Someone without `clients.write` can start ten an hour.
- **Guided setup.** A client created through `/welcome` or `/clients/new` starts in setup
  (`Client.inSetup`). Its page `/clients/<id>/setup` takes a website and files, shows the profile
  the onboarding agent proposes with a source on every field, the questions it still has, and
  "Open the project". Until the project is open the client cannot be briefed by any door: a brief
  that names it, a brief that names nobody (it is not on the list the Manager chooses from), or
  clips from its footage.
- **The creator's window.** The person who created the client may set its website and answer,
  accept or set aside the proposed profile while setup is open, and no longer. The check runs
  inside the same transaction as the write, with the client's row locked, so opening the project
  ends it even for a request already on its way (`services/client-setup.ts`).
- **First sign-in prompt.** Each account is sent to `/welcome` once: create a client project,
  open an existing one, or not now. The place they were going is kept. If the answer cannot be
  saved the page says so and stays.
- **The client's project page** opens on an Overview (profile as it stands, work in the project,
  source library with what the last reading made of each file), keeps its tab in the address, and
  gives the right rail five tools: Overview, Sources, Brand, Access, Settings.
- The onboarding agent (`moe/client-onboarding`, never merged to the trunk before) is merged in
  and is what proposes the profile. Its migration is renumbered 0016.

Database: `0017_client_setup` adds `Client.createdById`, `Client.inSetup` and `User.welcomedAt`.
Additive. Existing clients stay working projects; existing accounts are marked as already
welcomed. Rollback is in the migration's header.

Evidence (2026-11-05, this machine, mock model and stand-in pictures):

- `full-checks.sh all`: format, lint, typecheck; unit tests shared 553, agents 347, providers 344,
  db 49, API 820, web 765; API integration 1,587 passed, 1 skipped.
- Whole browser suite: 48 passed (`first-time.spec.ts` covers the prompt and a failed save;
  `phase1.spec.ts` an Editor creating, setting up and opening her own client and then being
  read-only on it; `phase9.setup.spec.ts` the guided setup with a website and five files).
- Migrations applied to a scratch database and diffed against `schema.prisma`: no difference.
- Rollback drill for 0017 on the scratch database: the three columns and the foreign key went and
  came back.
- Independent security review of the change; its ten findings are fixed or listed below. The
  serious one: a brief with no client picked could be matched to a client still in setup, which
  also left its creator's edit rights open. Fixed and tested.
- Looked at: desktop and phone screenshots of the create page, the setup page, the client's
  overview, Home and the clients list.

Not done or not verified:

- **Deploy order matters.** The web app now expects `welcome`, `createdById` and `inSetup` in the
  API's answers. The migration and the API must go out before the web app, or nobody can sign in
  until they do.
- The import script (`scripts/import-client`) writes into an existing client without checking
  whether it is in setup. It is run by hand by an admin.
- "Project open" means the project was opened, not that its profile is complete.
- Two older tests fail now and then under load and pass alone: `phase4.publish-safety` ("dry run
  once publishing is switched off": the publish is right, the test reads the thread a moment early)
  and the alerts panel test in `phase6.spec.ts`. Neither failed in the final run.
- No real model has read a real client's files here. Dark appearance, Arabic names and a screen
  reader were not exercised in a browser for the new screens.

## Milestone 3: conversations and the quick image

Status: **done, committed locally.**

What works:

- **Each client has its own conversations.** Brief opens on "New conversation" for the client in
  the client bar, with the client's conversations listed beside it, the one written in last first.
  A campaign's chat is one of them and is unchanged: it is still created with its campaign and
  still handled by `services/campaigns.ts`. A quick conversation (`ChatThread.kind = QUICK`) has a
  client and no campaign. The database holds the rule (a CHECK constraint): a campaign's chat has
  its campaign, a quick one has its client.
- **One image starts at once.** "Make a picture of a latte on a marble table" starts the render the
  moment it is sent: no plan, no agent run. The conversation shows it being made, then the
  picture. The picture becomes an asset (role `STANDALONE`) only when its file is stored, and shows
  in EnmoLab under "From your conversations". A change ("make it warmer", or "Request a change" on
  one picture) is the next version of the same picture; the one in hand stays current until the
  new one exists. The words typed are kept as typed on each version.
- **A campaign still waits for its plan.** A request for a campaign, from the new-conversation page
  or from inside a quick conversation, creates a normal campaign through the existing campaign
  service, with its own conversation. Nothing is rendered before the plan is approved: a request
  for five videos queues the intake and no media job.
- **Words that could mean either get one question** ("Do you want one image now, or a campaign I
  plan with you first?") and nothing is created until it is answered.
- **A question about the client is answered** by a new agent action, `MANAGER.answer`, from the
  client's profile. The answer names the parts of the profile it rests on, or says it is not from
  the profile.
- **What a message asks for** is decided by the person's own choice when they made one (the three
  starters), else by rules in `packages/shared/src/creation-intent.ts`, in English and Arabic. The
  rules lean away from spending: a picture is made only when the words ask for one to be made or
  for a change. A thank-you is stored and nothing else happens.
- **Spend is bounded.** One picture at a time per conversation, two in the making per person,
  twenty an hour per person, twelve versions per picture, the day's allowance checked before the
  provider is called, and the request is claimed before the paid call so a retry can't pay twice.
  A request nothing has moved for is failed by the scheduled sweeper.
- **The modest-visuals rule** opens every picture's prompt and is in its negative prompt. A request
  that asks for what the rule forbids is refused in plain words and nothing is rendered; that holds
  for a change to an existing picture and for the answer to the one question too.

Database: `0018_conversations`. Additive: `ChatThread` gains `kind`, `clientId`, `title`,
`createdById` and its `campaignId` becomes nullable; `Asset.threadId`; a new `ImageRequest` table;
enum values `AssetRole.STANDALONE` and `MessageKind` `IMAGE`, `INTENT`, `MOVED`, `ANSWER`. Every
existing thread keeps its campaign and reads as kind `CAMPAIGN`. Rollback is in the migration's
header.

Evidence (2026-11-05, this machine, mock model and stand-in pictures):

- `full-checks.sh all` and the whole browser suite on the final code: see the commit message for
  the counts.
- `apps/api/test/integration/conversations.test.ts`: 27 tests, among them "renders nothing for five
  videos before the plan is approved", "starts one conversation and one picture for a double
  click", "makes nothing for a thank-you or a remark about the picture", "lets two teammates in one
  conversation start one picture, not two", "never submits a request an earlier attempt claimed"
  and "refuses what the modest-visuals rule forbids".
- `apps/web/e2e/phase10.conversations.spec.ts`: 8 browser tests, from a picture asked for to its
  second version and its place in EnmoLab, the one question, a campaign started from it, an answer
  with its source, the conversation list, and phone width with no sideways scroll.
- Migrations applied to a scratch database and diffed against `schema.prisma`: no difference.
- An independent review of the API change found eleven things; the serious one was that a
  thank-you in a conversation with a picture would have been read as a change and paid for a
  render. All are fixed and tested except the two listed below.
- Looked at: desktop and phone screenshots of the new-conversation page, the one question, a quick
  conversation with its second version, and EnmoLab's section
  (`artifacts/full-experience-2026-11-05/m3-conversations/`).

Not done or not verified:

- **No picture has been made by a real image provider here**, and no question answered by a real
  model. A prompt can't promise what a model draws: nothing checks the rendered picture against the
  modest-visuals rule, so a person has to look at each one before it is used. The Visual Director
  reviews a campaign's takes; a conversation's picture has no such review yet.
- The refusal list errs towards refusing: "a naked cake" or "nude lipstick shades" is refused and
  has to be reworded.
- A question whose job is lost before it is queued (the process dies between the two) gets no
  reply; the page says "No answer came. Ask again." after two minutes.
- The conversation list holds a client's newest 200 conversations.
- The test picture prints the first lines of its prompt, which is now the modesty rule and not
  what was asked for. Only the stand-in does this.
- Not exercised in a browser: dark appearance, real Arabic text in a conversation, the failed
  picture card, the limit messages (409 and 429) in the composer, and the hand-off from Brainstorm.
- `CampaignThread` still says "Back to all briefs"; milestone 4 rebuilds that page.
- Deploy order still matters: migration and API before the web app.

## Milestone 4: campaign clarity

Status: **done, committed locally.**

What works:

- **A campaign's page has four views** on the right rail: Chat, Plan, Agents, Activity. The open
  one is in the address (`?view=`). All four share a header with the campaign's state and one
  next action worked out from real state: answer the Manager's question, review the plan, see
  what needs attention, or review the posts waiting for you.
- **Chat** puts the plan summary and, once the plan has started, a **deliverables tracker** above
  the conversation: one row per post, so five videos are five rows, each with its own steps
  (written, shots, assembled, checked, approval) taken only from recorded state. The conversation
  folds away and the choice is remembered per campaign; the composer and approve-all stay pinned.
- **Plan** ("Executable plan · vN") lists what will be delivered, the order of work with the agent
  responsible for each step, what approval starts (pictures and video only after the plan starts;
  every post needs its own approval before it can be scheduled), the cost estimate and budget, and
  what posts planned as video come out as on this server (joined clips, first clip only, or
  stills). It shows no durations and no media price, because neither is recorded.
- **Agents** shows what each agent produced, summarised by code from each finished task's stored
  output, and the decisions on record: what the Manager assumed, what the check sent back for
  another pass, and earlier findings applied.
- **Activity** shows who is working, where people decide, and one event per stored record: the
  brief, each plan proposed and approved (or started with no sign-off on record), each task
  started and finished or stuck, each render queued, each post sent for approval and each
  decision. It carries no model reasoning, prompts or task inputs.
- **A stand-in is never called a finished video.** The post preview, the EnmoLab tiles, the take
  badges, the deliverable statuses, the variant preview and the tracker all label test stand-ins,
  and a post whose pictures are stand-ins reads "Test stand-ins, ready to review", not "Ready".

API: `GET /campaigns/:id/results` and `GET /campaigns/:id/activity` (both `campaigns.read`);
`TaskGraphDto.media`; `PostVariantDto.videoFailed`. No database change.

Evidence (2026-11-06, this machine, mock model and stand-in pictures):

- `full-checks.sh all` and the whole browser suite on the final code: see the commit message for
  the counts.
- `apps/api/test/integration/campaign-record.test.ts`: 12 tests, with a second campaign and
  planted reasoning and inputs to prove neither leaks, a plan that started with no approver, an
  archived and a budget-blocked agent, clips and imports not counted as renders, and cause before
  effect at equal times.
- `apps/web/e2e/phase11.campaign.spec.ts`: 8 browser tests on a five-video campaign, from the
  plan view before approval (no task or render events yet) through the five-row tracker, the
  agents and activity views, the folded conversation and phone width.
- An independent review of the API found thirteen things, most of them wording that claimed more
  than the stored rows hold: clips shown as the Visual Director's renders, a self-started plan
  shown as approved by "someone", "sent back" said of a verdict that sent nothing back, an
  archived agent shown as done. All fixed and tested.
- Looked at: desktop, phone and dark screenshots of the four views and EnmoLab's stand-in labels
  (`artifacts/full-experience-2026-11-05/m4-campaign/`).

Not done or not verified:

- **Owner decision:** the older per-agent drawer and the "See what it's thinking" line still show
  the model's summarised thinking, which the plan for this milestone says not to reveal. The new
  Activity view shows none. They were left as they are, since they are an existing, tested feature.
- **Small plans start on their own on production** (`AUTO_START_MAX_POSTS`, 3 by default). That
  is existing behaviour; the record now says so plainly and names nobody as having approved.
- The six-step "Show the steps" strip (TeamPanel) is no longer on the campaign page; the header,
  tracker and Activity view carry what it showed. The component is untouched.
- No real provider and no joined video ran here: the test run was "first clip only" with
  stand-ins throughout. Stuck work, an archived campaign, the budget wait, a plan with no
  sign-off and more than 400 events are covered by unit and API tests, not in a browser.
- A task's events describe its latest attempt only; earlier attempts are in the per-agent drawer.
- When a render failed is not stored, so a failed render says so where it was queued.
- The tracker has no "platform versions" step, so a stuck one on an image post shows only in the
  header and the Agents view.

## Milestone 5: the OpenDesign workspace inside EnmoLab

Status: **done, committed locally.**

What works:

- **EnmoLab has a Design view** (`/lab?view=design`, the Design tool on the right rail) that opens the
  whole OpenDesign workspace for the client in the client bar, inside the page, under ENMO's own
  sign-in. Switching the client switches the project. Plain states for a server where it isn't set
  up, a client still in setup, no client chosen, and the workspace not answering.
- **One OpenDesign project per client**, created by ENMO on first use. The client's brand is written
  into it as `ENMO-BRAND.md` (voice, words to avoid, look, platforms, discovery answers and the
  modest-visuals rule) on every opening, so what anyone did to the file in the workspace is undone.
  Direct edits to it through the workspace are refused.
- **The way in**: opening the view asks the API for a one-time link (60 seconds, 32 random bytes,
  stored hashed). The gateway spends it for a cookie for that one project (`od_s_<projectId>`,
  HttpOnly, SameSite=Strict, Secure on https, stored hashed) and opens the project. Every reload
  asks for a new link.
- **A session ends** at 12 hours, when the person leaves, when they sign out of ENMO or are signed
  out (it is tied to that sign-in), when their account is deactivated or loses the role, and when
  the client is archived (for good: bringing the client back doesn't reopen it). Open event streams
  are rechecked every 15 seconds and cut when their session ends.
- **The workspace's shared settings** (agents, providers, installs) are for admins only, checked
  against the person's current role (`design.manage`); everyone may design for a client
  (`design.use`).
- **What the gateway changes**: a project's files are served sandboxed, so an uploaded page runs in
  an origin of its own and can't act as the person looking at it; writes must come from the
  workspace's own pages; the daemon's folder path and error text never reach the browser.
- **The gateway runs inside the API** on its own port when `OPEN_DESIGN_URL` is set. In production
  the daemon must be on loopback and the gateway needs an https origin with a host of its own.

Database: `0019_design_workspaces` adds `DesignWorkspace` and `DesignSession`. Nothing existing
changes. Rollback is in the migration's header.

Evidence (2026-11-08, this machine):

- `full-checks.sh all` and the whole browser suite on the final code: see the commit message for
  the counts.
- `apps/api/test/integration/design.test.ts`: 18 tests against a fake daemon that answers the way
  the pinned daemon did when asked on 2026-11-08 (it wraps project answers as `{ project }`, which
  the first version of the client got wrong). One link, one use, one minute; nothing stored in
  clear; one project per cookie; two clients side by side for one person, never two people mixed;
  shared settings for admins now, not admins then; writes from other pages refused; files
  sandboxed; folder path and error text removed; the brand file protected and restored; sign-out,
  deactivation, archiving and 12 hours each end a session; a live stream is cut; ended sessions are
  pruned.
- Milestone 0's 75 browser checks pass against the **real** pinned daemon through the updated
  gateway, so sandboxing the files and removing the folder path did not break the workspace.
- `apps/web/e2e/phase12.design.spec.ts`: 6 browser tests of the Design view against a fake daemon.
- An independent security review of the hand-over found 13 things. The serious one: a page an
  editor uploaded would have run with the rights of whoever opened it, including an admin's
  workspace settings. All are fixed and tested except the one listed below.
- Looked at: desktop, phone and dark screenshots of every state
  (`artifacts/full-experience-2026-11-05/m5-design/`).

Not done or not verified:

- **Owner decisions still open**: which agent runtime OpenDesign may use and on whose budget (none is
  configured, so nothing can be generated in the workspace yet); whether to hide OpenDesign's own
  branding inside the frame; where the daemon and gateway are hosted in production.
- A file uploaded under the brand file's own name can still replace it until the next opening
  restores it: refusing it would mean holding every upload in memory to read its name.
- On localhost the gateway's cookie reaches the app's and API's ports too (browsers don't separate
  cookies by port). Production requires a host of its own.
- A revoked or demoted session keeps working for up to 15 seconds (the cache), streams included.
- Nothing made in the workspace comes back into EnmoLab yet: that is milestone 6.
- At phone width the workspace shows one pane at a time; it works, but it is not built for phones.

## Milestone 6: designs back into EnmoLab

Status: **done, committed locally; nothing pushed.**

Acceptance criteria, written on 2026-11-09 before building:

1. The Design view lists the client's OpenDesign files, read by the API from the daemon. The brand
   file, hidden files and the daemon's folder paths never appear.
2. Bringing a file in copies its exact bytes into ENMO's private storage as a draft, with its
   fingerprint (sha256), its path in OpenDesign, its size and the time OpenDesign last changed it.
   Pictures (PNG, JPEG, WebP) and videos (MP4, MOV) are checked by their content, not their name;
   anything else stays a Design file that can only be downloaded. Pictures and files up to 25 MB,
   videos up to 100 MB.
3. A draft has a private preview and download, for signed-in members only: no public address, never
   cached, never run as a page.
4. A picture or video draft can be used as a new picture or video for the client, or as the next
   version of a post's shot or of a conversation picture. Refused, with the reason: the version it
   would replace is no longer the current one; the post is published or otherwise frozen; an agent
   is working on the post or a task waits on a person; the kinds differ (picture for video); a
   shot's aspect ratio differs.
5. Using a draft makes exactly one new current version, and the old version stays in the history.
   Using it twice, or two people at once, makes one version.
6. A post changed this way goes back to approval. Outside a plan its round opens again, or waits
   for its platform frames to be cut again; in a plan the Adapter cuts the frames again and QA opens
   the next round. Scheduled publishing is called off. OpenDesign's own file history never counts
   as an ENMO approval.
7. A version made in Design says so wherever versions are shown, with who brought it in. Asking
   for a change still goes to the Visual Director (a fresh take of the shot), or back to Design.
8. An import that stops halfway is marked failed by the sweeper within 10 minutes and its partial
   file removed. Discarding a draft removes its file; a used draft's private copy is removed once
   the asset holds the bytes.
9. Everyone with `design.use` may list, bring in, preview, discard and use a draft as a new
   picture. Replacing a post's shot also needs `assets.regenerate`, like Regenerate.

What works:

- **Bring into EnmoLab**, a panel beside the Design workspace (a full-screen sheet on a phone),
  lists the client's OpenDesign files as the daemon reports them. ENMO's brand file, OpenDesign's
  hidden history and folders are left out, and the daemon's disk paths are removed from every
  project answer the gateway passes on, not only the file list.
- **Bringing a file in** copies its exact bytes into private storage as a draft: its sha256, size,
  path and the time OpenDesign last changed it. Pictures must decode completely as PNG, JPEG or WebP
  (moving, sideways-by-flag and cut-off pictures are refused with a reason); videos must be a
  complete MP4 or MOV with a picture track, at most 15 minutes. Anything else is a Design file that
  can only be downloaded, fetched by OpenDesign's exact-bytes route. Bringing in the same unchanged
  file twice gives back the unused draft; a file that changed size while it was copied is refused.
- **A draft** opens privately (signed-in members only, never cached, never run as a page) with its
  facts, and can be used as a new picture or video of the client, or as the next version of a
  post's shot or a conversation picture. The picker offers only versions that are still current, of
  the same kind, and of the shot's shape; a post that can't change any more is shown but blocked
  with the reason. Anything else the server refuses is shown in its own words.
- **Using a draft** makes exactly one new current version (one transaction under the post's locks;
  the draft can be used once, by one person). The old version stays in the history. The post goes
  back to approval: in a plan the Adapter cuts its platform versions again and QA opens the next
  round; outside a plan its round opens again on the new version, or waits for the frames to be cut
  again. A scheduled publish is called off. The browser test checks that the old round is cancelled
  and the open round is on the new version, and that the approval preview shows the new picture.
- **Everywhere a version is shown**, a Design version says "Brought in from Design" with the path,
  fingerprint and who brought it in; it is never called a render, and the Visual Director doesn't
  review it. Asking for a change of it in a conversation answers with a note to change it in Design.
- **The sweeper** marks an import that stopped halfway as failed within 10 minutes and removes its
  partial file; a slow import that finishes afterwards leaves nothing behind.

Database: `0020_design_artifacts` adds `DesignArtifact` and two enums. Nothing existing changes.
Rollback is in the migration's header.

Evidence (2026-11-09, this machine):

- Format, lint and typecheck pass. Unit tests: shared 600, agents 350, providers 344 (7 skipped),
  db 52, API 842, web 912.
- API integration suite: 1,681 passed; 2 failed on timing under load
  (`phase2.faults` "one post's escalated draft…", `phase6.week-over-week` "learns from week 1…")
  and both pass when run alone. `design-artifacts.test.ts` (28 tests) and `design.test.ts` pass on
  the final code.
- Browser tests: the whole suite, 76 passed and 5 skipped (the screenshot runs), 8.2 minutes. `phase13.design-sync.spec.ts` has 6 tests of the whole flow against the
  real API and a fake daemon.
- Against the **real** pinned daemon (a throwaway project, deleted afterwards): files in folders
  download byte-exact through both of its file routes; the picture and video checks pass on its
  bytes; a missing file gives 404 and the size cap 413.
- Two independent reviews (API, then web) found 6 and 9 things; all are fixed and tested. The
  serious ones: the same bytes could never be used twice; the disk-path strip missed one route and
  every method but GET; a slow import could leave an orphan file; the picker offered shots the
  server would refuse.
- Looked at: desktop and phone screenshots of every state (`artifacts/full-experience-2026-11-05/m6-design-sync/`).

Not done or not verified:

- **No OpenDesign agent runtime is configured**, so nothing can be made in the workspace yet; files
  have to be uploaded or made by hand there.
- A video brought in from Design gets no poster frame; the Lab and the approval preview show its
  first frame in a silent player instead.
- Used versions live in public storage like every other asset; protected delivery is an owner
  decision.
- Changing a post's shot in a plan starts the Adapter and QA again: real agent spend in production.
- Bringing in is done in the request: a 100 MB video holds it for several seconds.
- Not checked in a browser: the "no longer available" state, a blocked post, the scheduled and
  "isn't in approval" sentences, a Design video in the approval preview (Playwright's Chromium
  can't play H.264). Unit tests cover them.
- A path in OpenDesign ending in `/versions` or `<folder>/preview` clashes with the daemon's own
  routes and can't be brought in.

## Tasks: the team's board, kept and improved

Asked for by the owner on 2026-11-09: the team says the Tasks board (`app.enmo.marketing/tasks`)
is really nice, so it must be kept and improved. It is the partner's work (`origin/feature/team-tasks`,
commit `0a3a983`), live in production with real tasks, and it was not on this branch.

Status: **done, committed locally; nothing pushed.**

What changed:

- **Kept.** The partner's commit is brought over on its own (cherry-picked, the partner as author),
  not the whole live branch under it: that carries the brief sidebar, brand kits, realtime replay
  and more, which collide with this redesign in 34 files and stay a separate merge before release.
  The board, its API, its tests and migration `0016_team_tasks` are the partner's as they are; the
  migration is byte-identical to the one production has applied.
- **In the new layout.** Tasks is a main tab between EnmoLab and Calendar (where it sat on live,
  next to the Lab), keeps its "G then K" shortcut, and its tab counts the viewer's open tasks. The
  notice when a teammate gives you a task works in the new shell. The board keeps its own client
  filter, so it opens on everyone's tasks, not on the client bar's client.
- **Improved.** Home lists "Your tasks": your open tasks, the earliest due first, so overdue ones
  lead (only the client's when the client bar is on one; shown before the first client too). A
  client's page lists the team's open tasks about that client and adds one in a line (To do, given
  to nobody). Each row opens the board on that task. At phone width the board's "whose tasks"
  switch keeps each label on one line.

Migrations: `prisma migrate deploy` was run both ways on throwaway databases: this branch's
migrations first and then `0016_team_tasks` (the local databases), and live's set first and then this
branch's (production). Both apply cleanly, so no migration was renamed.

Evidence (2026-11-09, this machine):

- Format, lint and typecheck pass. Unit tests: shared 606, agents 350, providers 344 (7 skipped),
  db 54, API 842, web 943 (the board's own tests, the new short-list tests, and the board's search
  taking "#12" as task 12 only).
- API integration: 1,728 passed, including the partner's 37 Tasks tests and the permission matrix.
  One failure under load, `phase7.motion-design` (runs sorted by creation time come back out of
  order when two share a timestamp), passes 3 of 3 alone; that code is untouched here.
- Browser tests: the whole suite, 79 passed and 6 skipped (screenshot runs).
  `phase14.tasks.spec.ts` (3 tests): the Tasks tab and its exact count; a Home row opening the
  board on that task alone, with another task that mentions its number left out; adding and
  finishing on the board; a client's page adding a task, and the board filtered to that client
  with a general task left out; one line per switch label at 390 px.
- An independent review of both commits: the partner's files came over byte-identical (same
  blobs) and nothing in the conflicts was lost. Its eight findings are all fixed: a row's "#1" also
  matched #10 to #19; priority didn't count towards "most pressing"; three browser checks would
  have passed with the feature broken; an archived client's board link; wording; comments; UTC
  dates in the screenshot seed.
- Looked at: desktop and phone screenshots of Home, the board and a client's page
  (`artifacts/full-experience-2026-11-05/tasks/`).

Not done or not verified:

- The rest of live (`live/auto-deploy`: brief sidebar, brand kits, realtime replay, the Lab editor
  merge, Hostinger deploy scripts, and migration `0013_clip_transcript_provider`) is still not on
  this branch. It has to be merged before this branch can replace live.
- If the partner changes the Tasks board again on their branch, those changes come over in that
  merge, not by themselves.
- Tasks don't link to a post, campaign or picture yet. That needs a new column on the partner's
  table, so it is for the owner and the partner to decide.
- At 390 px the count after "Assigned by me" sits at the edge of the switch, which scrolls sideways
  to show it.

## Milestone 7: publishing plan, Calendar states, Results and learning

Status: **done, committed locally; nothing pushed.**

Owner decision (2026-11-09): a person approves the Publisher's time before a post is scheduled.
It is a per-client setting, on for every client by default; a manager can switch it off for a
client whose Publisher picks may go straight onto the calendar.

Acceptance criteria, written on 2026-11-09 before building:

1. Once a post's content is approved (and the client's own approval given, for a client that asks
   for it), the Publisher's time for each platform is stored as a suggestion: the time in the
   client's time zone, where it came from (the Publisher, or the optimizer when the Publisher
   failed), why, and how much of the client's measured history backs it (low until there is
   enough). With the client's setting on, nothing is scheduled yet and the post waits in the
   publishing plan; with it off, the time is scheduled at once as before and recorded as approved
   by the setting.
2. Approving a suggested time (one, or every waiting time at once) makes exactly one publish job per
   platform at that time and the post Scheduled. Refused, with the reason: the post changed since
   the time was suggested (the suggestion is set aside and a new one comes after the new approval),
   the client's approval is owed, the time has passed, another post is there, or the post can't
   change any more. Two people approving at once, or approving twice, make one job.
3. A suggested time can be changed before it is approved, to a day and time in the client's time
   zone: that is a new version; the old one stays, set aside. Suggestions never take a slot another
   suggestion or job holds.
4. Approving a time never skips the checks at publishing time (approved content unchanged, the
   client's approval, banned words, the account's access, a test run without an account). The plan
   shows them before anyone approves: content approval of the posts, the client's approval when it
   is on, the publishing account per platform, test or live publishing, and the time zone.
5. The Calendar tells Planned (a day, no time yet), Suggested (a time waiting for approval),
   Scheduled, Published, "Not posted (test)" and Failed apart, in words and colour, with a legend;
   the publishing plan opens from it.
6. Results say where every number comes from (Meta, TikTok, or test numbers made up for a post that
   wasn't really published), how old the post was when it was measured, and when that was. Test
   numbers are labelled as test numbers wherever they show (and stay hidden where test results are
   switched off). Results can be narrowed to one campaign, and a campaign's page links to them.
7. What the Analyst learned shows the measured fact (the metric, the lift measured and the lift
   claimed), the suggestion, its confidence, and links to the actual posts it is based on. "Use in
   a new Brief" opens Brief for that client with the suggestion as the first words.
8. Approving or changing a suggested time needs `publish.reschedule` (managers and admins, the same
   people who move a scheduled post); the client's setting needs `clients.write`. Everyone who can
   read the calendar sees the plan.

Clarified while building (criterion 1): switching the setting off schedules the Publisher's _new_
times at once. Times already waiting when it is switched off stay in the plan for a manager, and the
switch's message and the plan say so: a settings switch never schedules posts by itself.

What works:

- **Suggested, not scheduled.** For a client that approves each time (every client by default),
  approving a post's content makes the Publisher suggest a time per platform: the time in the
  client's zone, where it came from (the Publisher, or the optimizer when the Publisher failed), why
  in plain words, and how much of the client's measured history backs it (low until there is
  enough, with a sentence saying why). Nothing is scheduled; post cards and the drawer say "Time
  suggested". A suggestion holds its slot against other suggestions and jobs. Running the Publisher
  again for the same round pays for nothing new, and a waiting time is never replaced by a re-run.
- **The publishing plan** (`/calendar/plan`, a Calendar tool with the waiting count) for one client,
  or one campaign of it:
  - The times waiting, with post, platform, campaign, why, confidence and version.
  - The approved times: those to come, then the last 7 days. Each says who approved it, or that the
    setting scheduled it at once, and where it was moved on the calendar since.
  - The checks before anyone approves: posts by stage, the client's own approval and what is owed,
    each platform's account in plain words with test or live, the time zone, and a reminder that
    everything is checked again at publishing time.

  On a phone the checks come first. Without `publish.reschedule` the plan is read-only.

- **Approving** one time or every waiting time makes exactly one publish job per platform at that
  time, under the post's locks; two people at once, or twice, make one. Refused, with the reason
  shown as the server gives it:
  - the post changed (the time is set aside);
  - the client's own approval is owed;
  - a banned word;
  - the time is too soon or passed;
  - another post is too close;
  - several accounts and none chosen;
  - the campaign or client is archived.

  A failure of ours on one time refuses that time only, and the others stand.

- **Changing** a time makes a new version at a day and time in the client's zone as it is now (a
  time the clocks skip is refused); the old one stays, set aside. The plan locks its buttons while a
  change is open, and unlocks with a note if that time is changed or approved elsewhere meanwhile.
- **Nothing waits unseen.**
  - A waiting time that runs out flags the post with an alert, whether the post's other platforms are
    out or not. A later time, approving, or putting it on the calendar answers the flag.
  - Putting a platform on a day from the calendar sets its waiting time aside.
  - Editing the post, or archiving its campaign, sets its waiting times aside too.
- **The client's setting** "Approve each publishing time first" (Client access, `clients.write`).
  Off: the Publisher's new times are scheduled at once and recorded as approved by the setting.
- **Calendar**: Planned, Suggested, Scheduled, Live, "Not posted (test)" and Failed. Each chip
  draws exactly what its legend sample draws (one shared definition), and the "Test" tag is
  explained. A suggestion is never draggable. Its dialog shows why, who chose it and what its
  confidence rests on, and sends people to the plan to approve it, where the checks are.
- **Results** say where each number comes from (Meta, TikTok, or test numbers), how old the post was
  when it was measured and when that was:
  - Test numbers are labelled on the tiles, the breakdowns, the highlights and every row, with a
    banner saying the totals include them.
  - Results can be narrowed to one campaign, and a campaign's page links to its plan and its results.
  - At phone width every number is visible without a sideways scroll.
- **What we learned** (`/results/insights`):
  - Each learning shows the lift measured against the one claimed, the suggestion and its confidence.
  - It lists the posts it rests on, with the live link only when a post really went out. Test-only
    posts are labelled, and hidden where test results are switched off.
  - "Use in a new Brief" fills the Brief's composer once and never sends by itself.

Database: `0021_schedule_proposals` adds `ScheduleProposal`, its status enum, and
`Client.scheduleApproval` (default on, existing clients included). Rollback is in the migration's
header.

Evidence (2026-11-09, this machine, on the committed code):

- Format, lint and typecheck pass. Unit tests: shared 606, agents 350, providers 344 (7 skipped),
  db 55, API 842, web 977.
- API integration suite: 1,762 passed, 1 skipped, none failed. `schedule-plan.test.ts` has 27 tests
  of the whole flow. Each fix from the reviews has a test that fails with the fix undone (checked
  one by one, 9 of them) and passes with it.
- Migrations match the schema (`migrate diff` empty).
- Browser tests: the whole suite, 87 passed and 7 skipped (the screenshot runs), 9.2 minutes.
  `phase15.publishing-plan.spec.ts` has 8 tests:
  - suggest, change, refuse a stale or too-soon time, and approve;
  - the plan at 390 px and an editor's read-only plan;
  - "Approve all", and a row changed elsewhere under an open form;
  - a change answered after the calendar dialog closed;
  - the calendar chips against their legend;
  - Results' test labels and headers at desktop and phone size;
  - What we learned, and the Brief prefill sending nothing;
  - the setting switched off.
- Independent reviews:
  - The API review found 7 things; its re-review found one gap and two wording points. All are fixed.
    The serious ones: putting a post on the calendar left its suggestion holding a slot; a time that
    ran out left the post waiting unseen; a re-run paid for the Publisher again; one failure of ours
    failed a whole "Approve all" after some had committed.
  - The web review found 16 things, and two re-reviews 5 and 5 more. All are fixed. The serious ones:
    "Nothing was approved" when some were; test numbers unlabelled on the tiles; approving from the
    calendar skipped the checks; the plan could lock until a reload.
- Looked at: desktop and phone screenshots of every state
  (`artifacts/full-experience-2026-11-05/m7-publishing/`).

Not done or not verified:

- **This changes live behaviour once released.** Every client, existing ones included, waits for a
  manager to approve each publishing time; nothing is scheduled until someone does. Posts approved
  before the release but not yet scheduled get suggestions. A manager can switch it off per client.
- Only test publishing was exercised; no real Meta or TikTok account.
- What we learned with real learnings was not seen in a browser (the Analyst needs a week of scored
  posts); unit tests cover the cards. Hidden test evidence where test results are off is tested
  through the API only.
- Not checked: dark mode of the new marks; a screen reader on the Results tables (the header links
  are checked in the page only); the client's public report page at phone width after the table
  change; the plan's own "wasn't changed" toast for a row that left while saving (the dialog's same
  path is tested).
- Queued, Publishing and Cancelled chips keep their word and have no legend entry.
- The live `auto-deploy` merge (34 conflicting files) is still owed before this branch can replace
  live.

## Milestone 8: whole-product acceptance

Status: **done, committed locally; nothing pushed.**

The master plan's last slice: finish Brainstorm, Logo ideas, The Team, Developer and Admin in the
shared visual system, then check the whole product against the 29-screen gallery at desktop and
phone size, with keyboard, screen-reader semantics, Arabic and mixed text, empty, loading and error
states, dark mode and performance, plus a rollback drill, and run every check once.

Acceptance criteria, written on 2026-11-09 before building:

1. **Brainstorm** works on the client in the client bar, like every other client screen: no client
   column of its own. Capturing an idea comes first; saved ideas follow, each can be turned into a
   Brief conversation as today. With no client chosen it shows every client's ideas, each labelled
   with its client, and asks for a client before capturing.
2. **Logo ideas** sits in the shared system. With a client in the bar, its name (and what it does,
   from its profile) fill the form; any business name still works. The three ideas show as three
   directions with the note that they are illustrative marks needing a proper design and rights
   review; a stand-in render says it is one. Choosing one can be taken on in the client's Brief as
   a quick conversation with the request filled in (never sent by itself). No new API: refining a
   mark in place is not built.
3. **The Team** keeps Roster, Map and Teach, and adds the current work from recorded state: the
   campaigns in production, each linking to its Agents and Activity views.
4. **Developer** opens with what is ready and what isn't, in four plain cards (image generation,
   video generation, publishing, analytics) built from the status it already reads, and the note
   that keys live in server settings and never show here.
5. **Admin** stays as it is (members, roles, invites). The gallery's per-client "Project access" is
   deliberately not built: the plan keeps per-client membership out of this release.
6. **All 29 gallery screens** are reached in the app or deliberately mapped to one canonical screen
   with the same task (the table below), and captured at 1440×900 and 390×844 in the light and dark
   appearance, from a browser test that seeds what each screen needs. Every capture is looked at
   against its gallery screen and each real gap is fixed or listed.
7. **Accessibility:** an automated check (axe) finds no serious or critical problems on the 29
   screens at both sizes; every screen is usable by keyboard alone (focus visible, nothing
   trapped, dialogs return focus); interactive elements have names.
8. **Arabic and mixed text:** a client named and briefed in Arabic shows its text in the right
   direction (user text marked `dir="auto"`), with nothing clipped or overlapping, on the screens
   that show client content.
9. **States:** every screen has a real empty state, a loading state and an error state with a way
   to try again; a test checks a representative set with the API failing.
10. **Performance:** load times of the main screens and the JavaScript each one sends are measured
    on a production build and recorded; anything clearly out of line is fixed and measured again.
11. **Rollback drill:** on a throwaway copy, this branch's migrations (0015–0021) are applied over
    the trunk's and then rolled back by their own headers, newest first, leaving the trunk's
    schema exactly (`migrate diff` empty). The steps to roll back a release are written down.
12. Every check runs once on the final code: format, lint, typecheck, every unit suite, the API
    integration suite, the whole browser suite, the migration diff, and a production build.

The 29 gallery screens and where each one is in the app (the acceptance spec visits every row):

| Gallery screen              | In the app                                                                        |
| --------------------------- | --------------------------------------------------------------------------------- |
| Sign in                     | `/login`                                                                          |
| Create client               | `/clients/new`                                                                    |
| Add sources, Review profile | one page, `/clients/<id>/setup`: the materials, then the proposed profile         |
| Home                        | `/home`                                                                           |
| Client projects             | `/clients`                                                                        |
| Client project              | `/clients/<id>`                                                                   |
| Brief chat                  | `/brief?client=<id>`, a new conversation                                          |
| Immediate image             | `/brief/c/<thread>`, a quick conversation with its picture                        |
| Image editor                | the picture's drawer in EnmoLab; a change is asked in its conversation            |
| Campaign brief              | `/brief/<campaign>`                                                               |
| Executable plan             | `/brief/<campaign>?view=plan`                                                     |
| Agent results               | `/brief/<campaign>?view=agents`                                                   |
| Agent in action             | `/brief/<campaign>?view=activity`                                                 |
| EnmoLab                     | `/lab?client=<id>`                                                                |
| Five-video campaign         | EnmoLab's deliverables, Videos                                                    |
| Video revision              | the post's Studio, `/lab/studio/<post>`                                           |
| Video editor                | the Studio's Edit panel                                                           |
| Final approval              | `/approvals`                                                                      |
| Publishing plan             | `/calendar/plan`                                                                  |
| Calendar                    | `/calendar`                                                                       |
| Campaign results            | `/results?client=<id>&campaign=<campaign>`                                        |
| Analyst learning            | `/results/insights`                                                               |
| Project overview            | `/command`, Overview: every client at a glance (a project's next step is on Home) |
| Brainstorm                  | `/brainstorm`                                                                     |
| Logo ideas                  | `/logo`                                                                           |
| The Team                    | `/team`                                                                           |
| Developer                   | `/developer`                                                                      |
| Admin                       | `/admin/users`                                                                    |

Clarified while building:

- **Criterion 2:** no client field says what the business does (the discovery answers are free
  questions, the skill file prose), so Logo ideas fills in only the name.
- **Criterion 3:** a campaign never leaves "in production" in the data, so Current work lists the
  campaigns whose agents have work queued, running, waiting on a render, escalated or stopped by
  the budget, from the task list the Map reads.

What works:

- **The five secondary screens** are in the shared system.
  - **Brainstorm** works on the client in the client bar (no client column), with capture first,
    then the saved ideas, each with its own "Turn into a brief".
  - **Logo ideas** takes the client's name from the bar and shows three directions with the
    rights note and stand-ins labelled. "Take it further in Brief" appears only on a set made for
    that client, and only for people who can start a brief.
  - **The Team** adds "Campaigns with agents at work", with each one's Agents and Activity, and
    the ones that need someone first.
  - **Developer** opens with four readiness cards that say "Set up", never "Ready", and describe
    publishing per platform.
  - **Admin** is aligned with the rest.
- **The 29 gallery screens** are each reached (the map above) and checked by
  `e2e/zz-acceptance.spec.ts`, which seeds what they need through the API, at 1440×900 and
  390×844:
  - no serious or critical axe problem (WCAG 2.1 A and AA in light; colour contrast in dark);
  - nothing scrolls sideways;
  - a keyboard walk through each screen's own controls (each control looks different focused,
    nothing holds the focus, no two controls take turns);
  - three dialogs give the focus back to what opened them;
  - every screen photographed light and dark.

  A gallery comparison of every capture found 16 defects, all fixed. Among them: Results times in
  the viewer's zone, EnmoLab's Videos filter counting pictures, the chat box covering the newest
  message, the Studio showing "All clients", disabled buttons unreadable in dark.

- **Arabic and mixed text:**
  - Names and titles in sentences are isolated (`UserText`, a `bdi dir="auto"`). A name on its own
    line carries `dir="auto"`, so a long Arabic name is shortened from its end, and stays aligned
    in its row. A person's longer words (ideas, captions, messages) carry `dir="auto"`.
  - A long Arabic client name and idea are checked on Clients, the client page, Home, Brief and
    Brainstorm.
- **States:** a screen whose data fails says so in its own content with "Try again". Checked with
  every read failing on Home, Clients, EnmoLab, Calendar, Results, Approvals and Brainstorm; the
  publishing plan, Current work and Developer have it too.
- **Accessibility fixes:** the muted text colour token is darker (light `#5a655d`, dark
  `#949e98`) so small text passes contrast. Tab panels, fields, the Brief composer and starters
  show their focus. Names were fixed so axe 4.14 matches what each control shows: calendar chips,
  Studio places ("Scene 1 · 4s"), the drawer's versions, campaign links. A scroll box the keyboard
  couldn't reach can be reached.
- **The publishing plan** now reads its approved times from the job as it stands
  (`ScheduleProposalDto.publishStatus`, `dryRun`): "Not posted (test)", "Live", "Failed",
  "Cancelled", or "Late" when a job is still waiting 5 minutes after its time.
- **Load times and JavaScript** are measured on the production build and held to a budget (3
  seconds to the screen's heading, 900 KB of JavaScript as sent).
- **Rollback:** `scripts/release/rollback-drill.sh` and
  `docs/plans/2026-11-05-full-experience-rollback.md`.
- **Dependency:** `@axe-core/playwright` 4.14.0 (MPL-2.0, released 2026-10-15), a dev dependency
  of the web app for the acceptance spec. Only its own entries were added to `pnpm-lock.yaml`:
  pnpm's own add would also have merged unrelated copies of the video bundler's build tools, so
  the entries were put in by hand and a frozen install accepts them.

Evidence (2026-11-10, this machine, on the committed code):

- Format, lint and typecheck pass. Unit tests: shared 606, agents 350, providers 344 (7 skipped),
  db 55, API 842, web 1,004. A production build of every package: 4 of 4 tasks.
- API integration suite: 1,762 passed, 1 skipped, none failed. Migrations match the schema.
- Browser tests: the whole suite, 104 passed and 7 skipped (the screenshot runs), 27.6 minutes,
  run after every other spec had filled the database (dozens of clients, alerts, posts waiting).
  - `zz-acceptance` passed in that run: every check reported nothing (axe, keyboard, sideways
    scroll, dialogs, Arabic, error states, load budget).
  - New specs: `phase16.secondary-screens` (the five screens), `phase17.a11y-names` (names and
    focus against axe 4.14), `phase17.contrast` (count badges, with alerts present).
- Load times on the production build: 457–856 ms from the address to each main screen's heading
  (Brief fastest, the campaign page slowest), with 350–565 KB of JavaScript sent per screen
  (1.2–1.9 MB unpacked). Measured locally, not on Hostinger.
- Rollback drill: all seven migrations rolled back by their headers; the schema matches the
  trunk's except the five enum values PostgreSQL can't drop.
- Independent reviews:
  - A gallery comparison of every capture found 16 defects.
  - A code review found 13 problems; its re-review found 4 more, and the whole-suite run another 3.
  - All are fixed, except the gaps listed below. The serious ones:
    - long Arabic names shortened from their beginning;
    - The Team listing finished campaigns as in production;
    - Developer saying "Live" while TikTok was simulated;
    - the bell's count failing contrast;
    - the phone Clients list scrolling sideways with a long name.
  - The review also showed that several of the acceptance spec's own checks couldn't fail; they
    were rewritten until each one failed on the problem it is meant to catch.
- Looked at: the captures of all 29 screens at both sizes, light and dark, and the Arabic ones
  (`artifacts/full-experience-2026-11-05/m8-acceptance/final/`).

Not done or not verified:

- **Gallery features not built:**
  - editing tools in the picture drawer (a change is asked in its conversation);
  - a campaign-level deliverables view;
  - collapsing the campaign chat, which shows each post three times;
  - grouping or filtering the Activity view;
  - "what was ruled out" on Agents;
  - "Show approved" on Approvals;
  - "Why these slots?" in the publishing plan;
  - the calendar's readiness strip;
  - the login page's brand panel;
  - per-client project access in Admin;
  - refining a logo in place.
- **Not seen in a browser:**
  - What we learned with real learnings (only its empty state);
  - The Team's "Needs someone" rows (no way to escalate a task in the browser tests);
  - the amber bell badge.
- No screen reader was used: names and focus are checked with axe and the page's markup only.
  Dark mode is checked for colour contrast and looked at; nothing else in it is automated.
- The rollback drill ran on empty databases, and an older build has never run on the new schema.
- The live `auto-deploy` merge (34 conflicting files) was still owed here; it is done in the
  next section.

## Live merged in (2026-11-10)

Asked for by the owner on 2026-11-10 ("Merge live in"), then: push to the partner's GitHub so the
owners can merge and deploy.

Status: **done; pushed to `salaheddinjarjour-ai/EnmoOs` as `moe/full-experience` for the owners to
merge into the deploy branch.** Nothing deployed.

What came in: production runs `origin/feature/team-tasks` (`0a3a983`): the trunk (`0b8e7fe`), the 46
commits on `live/auto-deploy` (`f44c2c2`) and the Tasks commit. This branch now contains all of it
(0 commits behind):

- `f1f7950` merges `live/auto-deploy`: failed Manager steps kept as alerts with a way into the
  activity; sample-transcript labels and migration `0013_clip_transcript_provider`; the Lab's
  client column counting takes and footage; the brand-kit review keeping what a client already set;
  the questionnaire import fixes; the calendar read three queries deep; the Overview's reads started
  at once; the first live stream replaying from the session's `lastEventId`; font, zod and shimmer
  performance; the Lab editor; the 2026-11-03 release; one ffmpeg decoder thread per input on
  Hostinger; the Hostinger deploy workflow (it runs only for the deploy branch). 40 files
  conflicted and were merged by hand; the commit message says how each was decided.
- `7677f5a` merges the Tasks commit. It was here already (cherry-picked as `a3b4f15`, improved
  since), so the merged tree is the previous one exactly; every line the partner's commit adds was
  checked to be here word for word or changed on purpose since.
- The review fixes (next commit): where the two sides' work met, five things didn't fit, none of
  them inside a resolved conflict. Onboarding read production's sample transcripts as what was
  said (now listed as unreadable, their text never read); live's "See what happened" link caught
  the onboarding questions; calendar chips had lost live's name isolation; two runtime readers
  missed live's held-retry fix; a brand kit's review prompt showed to people who can't apply it.
  Each fix's test fails on the merge without it.

Behaviour that changes on the merged branch (live's): after Create client, the new client's page
opens; the specs follow it.

Evidence (2026-11-10, this machine, on the merge plus the review fixes):

- Format, lint and typecheck pass. Unit tests: shared 612, agents 351, providers 350 (11 skipped),
  db 55, API 851, web 1,065.
- API integration: 1,775 passed, 1 skipped, none failed (the dashboard's read is 11, 12, 2 and 5
  queries deep: this branch's learnings evidence plus live's Manager failures).
- Browser tests: the whole suite twice, on the two merges and again on the fixes: 104 passed, 7
  skipped (screenshot runs), none failed; every acceptance check reported nothing (axe, keyboard,
  sideways scroll, dialogs, Arabic, error states, load budget).
- Migrations: 22, the schema and migrations agree. The rollback drill, now on production's schema
  (with `0013_clip_transcript_provider`), rolls this branch's seven back; only the five enum values
  PostgreSQL can't drop remain.
- A check that nothing was lost: for every file both sides changed, each line either side added is
  in the merge or was replaced on purpose (114 lines, each accounted for: rewritten comments,
  combined code, `<Name>` kept as `UserText`).
- An independent review of both merge commits (5 findings, all fixed) and of the fixes (one style
  point, fixed).

What a release of this branch changes in production (for the owners deploying it):

- Everything in milestones 0 to 8 above, with seven migrations (`0015` to `0021`); the rollback
  steps are in `2026-11-05-full-experience-rollback.md`.
- Every client's posts wait for a person to approve each publishing time (milestone 7, on by
  default for existing clients too); a manager can switch it off per client.
- The Design view in EnmoLab needs the OpenDesign daemon. Production has none configured, so the
  view says Design isn't available there until it is hosted (owner decision still open).
- Without a transcription service, voice notes and footage don't feed a proposed profile.

Not done or not verified:

- CI on the partner's repository doesn't start: every job of the last runs was refused with
  "recent account payments have failed or your spending limit needs to be increased". So the pull
  request's checks can't pass, and the deploy workflow (which waits for CI) won't run by itself
  until the account's billing is fixed. The local runs above mirror CI's steps.
- Nothing has run on Hostinger, Supabase or Redis Cloud; the migrations have never met
  production's data.
- `Name` (live) and `UserText` (this branch) both put a name in a `<bdi>`; both stay for now.
