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
