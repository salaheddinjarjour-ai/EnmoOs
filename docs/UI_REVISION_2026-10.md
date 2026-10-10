# UI/UX revision, October 2026

The source is Moe's narrated screen recording `changes_part1.mp4` (8 Oct 2026, 18 min 27 s). It walks through Command Center, The Brief, enmo.marketing, Calendar and Approvals; the timestamps below point into it. The recording stops mid-sentence ("part 1"), so more requests may follow.

**Rule for every item:** reuse what EnmoOS already has and never ship a second copy of a feature. Where an existing screen already does the job, reshape it instead of adding a new one.

Phase 1 is this branch (`moe/ui-revision`): web changes plus small API changes, **with no database migration**. Phase 2 needs new tables, new provider keys or new services; it is designed here, but nothing in it is built until the owners give the go-ahead.

## Phase 1: this branch

### Everywhere
- **R1 (0:55, 4:15, 13:00) Page headings become screen-reader-only.** The top bar already names the screen, so the large title and its description on every screen are hidden from view. The heading stays in the markup for screen readers and tests.
  *Accept:* no screen shows a visible title block under the top bar; each screen still has exactly one `h1`.
- **R2 (2:20–2:40) The top bar is decluttered.** Remove the mode chips (Test agents, Dry run, TikTok private, Mode unknown), the Live dot and the token meter. In their place:
  - quick links in the middle: New brief, ENMO Lab, Approvals with a count of items waiting on you, Calendar;
  - a notification bell (R3);
  - the account menu.

  The modes don't disappear: they move to a System card on Command Center (R5), because "dry run" and "test agents" must stay visible somewhere.
  *Accept:* the top bar shows only the screen name, the quick links, the bell and the account menu.
- **R3 (11:00) Notification bell.** Shows a count badge and a panel listing:
  - open alerts (failed renders, budget, publishing);
  - approvals waiting on you;
  - takes still rendering.

  Each row links to where it is handled. It updates through the existing realtime stream.
  *Accept:* a failed render appears in the bell within one realtime event, and clicking it opens the thread or the Lab.

### Command Center
- **R4 (1:15–1:35) Overview tiles at the top:**
  - active clients;
  - waiting for approval;
  - scheduled in the next 7 days;
  - renders in progress;
  - today's tokens (used, left, reset time).
  *Accept:* each tile matches the API it reads from (`/clients`, `/approvals`, `/calendar`, `/assets?status`, `/budget`), and every tile links to its screen.
- **R5 (2:20–2:40) System card:** the runtime modes formerly in the top bar, in plain words (for example: "Test agents: Claude isn't connected, the agents are simulated").
- **R6 (13:40–14:05) Client status:** one row per client showing posts in production, waiting for approval, scheduled, renders running, failures, and "needs your input" (escalated tasks and the Manager's open questions). Each row links to that client's brief, Lab and calendar.
- **R7 (1:45–1:55) The pipeline collapses.** By default it is one compact line of stage counts. Expanding it shows the full board, and the choice is remembered.
  *Accept:* the board is folded on first visit, and the counts match the board.

### The Brief
- **R8 (4:15) The description is hidden** (R1).
- **R9 (4:25–5:40) Layout like the Claude or ChatGPT desktop app:**
  - a left column of clients, where each client is a project with its briefs (threads) listed newest first;
  - "All briefs" at the top and "+ New client" at the bottom;
  - on the right, a client picker above the composer, then that client's briefs.
  *Accept:* picking a client filters the briefs and preselects that client in the composer, and the choice is kept in the URL.
- **R10 (4:40–5:00) Three ways to start a new client:** import the discovery CSV (exists), a Google Drive link, and a voice note.
  - **Phase 1:** the Drive link and any typed notes go into the first brief message, so the Manager reads them.
  - **Phase 2:** voice notes need upload, storage and speech-to-text (P2-3), so in Phase 1 the option is shown as "coming next".
- **R11 (6:45–8:20) The thread shows a team at work, not a plain chat.** A team panel shows each agent's role and live state (Manager dispatching, Strategist planning, Copywriter writing, Visual Director rendering, Adapter cutting frames, Publisher scheduling, Analyst reading results), driven by the existing progress events.
- **R12 (7:30–7:50) Website requests are turned away.** When a brief asks for website design or development, the Manager answers that ENMO OS doesn't build websites and asks them to contact the ENMO team, then carries on with anything else in the brief. This lives in the Manager's prompt; the composer also shows a short note.
- **R13 (8:20–8:50) The final plan reads as a checklist:**
  - deliverables per platform;
  - the expected output;
  - the posting timeline;
  - "Waiting for your approval", with the existing Approve and Request changes buttons.
- **R14 (11:25–12:00) A brief that needs raw footage points to ENMO Lab.** In Phase 1 that is a link; uploading is Phase 2 (P2-4).

### ENMO Lab (8:50–12:30)
- **R15 The Vault becomes ENMO Lab** (`/lab`, and `/vault` redirects there). It is client-first:
  - pick a client, then see its videos, images and posts grouped by type;
  - each item shows its status (rendering with an estimated time left, ready, failed).
  *Accept:* the Vault's search and filters still work inside a client, and old `/vault?asset=` links still open the take.
- **R16 Every take has a revision chat.** The take's lineage becomes the chat history (each new version is a reply to the instruction that made it), and the box underneath sends the next instruction. This is the existing regenerate-with-instruction API, so the revision happens in place without going back to the brief.
- **R17 Download a take, and "Download all" for a client as a zip.** The zip is built in the browser from the files the API already serves; no new dependency is needed.
- **R18 Render progress:** a progress bar and an estimated time left per rendering take, based on the typical render time for that kind of asset. Wording: "Usually ready in about 2 min".

### Calendar
- **R19 (12:55–13:00) The description is hidden** (R1).
- **R20 (13:00–13:20) Days list client names only** (one chip per client with its post count, not every post). Clicking a chip opens that client's schedule for the day in an overlay, with the existing post details and drag-to-reschedule.

### Approvals
- **R21 (14:05–15:30) A "Plans" tab next to "Posts."** It lists every campaign's plan (latest version, status, what it delivers). Opening a plan shows it in full with a discussion box ("make it longer term", "more videos", "target other countries"). Messages go to the campaign's Manager through the existing thread API, so the Manager revises the plan into a new version. The user doesn't have to dig through The Brief to do this.

### Gaps the recording doesn't cover (filled in Phase 1)
- **G1:** the quick links and the bell need a keyboard path (the existing G-chords cover the screens).
- **G2:** the new screens must show only what each role is allowed to do; reuse `useCan`.
- **G3:** every empty state says what fills it and links to the action (for example, "No renders yet: start a brief").
- **G4:** phone layout. The Brief's client column becomes a picker, the Lab's client column becomes a row of chips, and the Command Center tiles stack.

### Phase 1 as built (9 Oct 2026)
Everything above is built on `moe/ui-revision`. Where the build differs from the plan, or adds to it:

- **API (one small change, no migration):** `GET /assets?inFlight=true` returns the takes still queued or rendering, from every version. The Lab's progress list, the bell and the "Rendering now" tile read it. The shared schemas forbid transforms, which ruled out a comma-separated status list.
- **R3:** the bell also lists the takes rendering now, in their own section. They don't count on the badge, because they don't need anyone.
- **R4:** the tiles are active clients, waiting for you, scheduled in the next 7 days (and planned posts not yet timed), rendering now, and today's tokens. Credits left at the providers is P2-9.
- **R10:** the new-client dialog, opened from The Brief, takes a brand folder link (Google Drive or Dropbox, https only) and notes. Both become the first brief, ready to edit before sending. The voice note shows as "Coming next" (P2-3). The Manager reads the link as text; pulling files in is P2-5.
- **R11:** the team panel covers the whole process, Brief → Plan → Create → Approve → Publish → Learn, from the thread's own events. Once every post is made and approved, "Publish" reads as in progress, because the Publisher's slotting doesn't appear in the progress counts.
- **R12:** the Manager's intake prompt is `manager.intake.v5`, with a word-for-word referral line (`WEBSITE_REFERRAL`). The local mock Manager follows it too, so the rule shows in test mode.
- **R15:** the Lab groups a client's work on shelves (Everything, Videos, Images, Platform frames) rather than stacked sections, so paging and filters keep working. The Vault's client, kind and Variants controls moved to the client column and the shelves.
- **R16:** the drawer keeps the version strip and adds the revision chat under it: each request (the teammate's note verbatim, or the review asking for another take), then the Visual Director's answer. The box under it is the existing Regenerate.
- **R6:** "needs you" counts escalated tasks and briefs where the Manager asked its one question and is still waiting. Per-client "rendering" counts come from the first page of takes in flight (48), so a very busy client can hide another's.
- **R17:** download one take from its drawer, or a client's finished takes and platform frames as one zip, built in the browser with a small zip writer (no new dependency). The zip is held in memory, so it takes the newest files up to 1.5 GB and names the ones it left out. **Production note:** an R2 bucket must allow the web origin in its CORS rules, or the browser can't read the files. Without that, a take offers its own link to open, and the zip names the files it couldn't read.
- **R18:** the estimate assumes about 45 s for an image and 3 min for a video. The bar stops at 95% until the file lands, and says "Taking longer than usual" past the typical time.
- **R20:** the month has "By client" (the default with all clients) and "By post" (drag to reschedule, as before). A chip opens that client's posts for the day; each post opens as before, with "Move to date". The choice is remembered per browser.
- **R21:** a proposed plan opens in full with Approve and Request changes (the Manager answers with a new version). An approved plan is running, and the Manager doesn't re-plan it, so "longer term", "more videos" or "other countries" there starts a follow-up brief for the same client, naming the plan.
- **Removed as duplicates:** the old Vault screen (now ENMO Lab; `/vault` redirects with its query) and the top bar's token meter (now the tokens tile). The sidebar rail, the folded pipeline and the calendar view share one per-browser preference store (`lib/preference`).
- **Independent review (9 Oct):** no high-severity finding. Its four medium findings are fixed: the Brief's client picker answers at once, a new client's draft is used once, the zip has a size budget and no contiguous copy, and the bell fits a phone. So are the low ones that were real defects.

## Phase 2: needs the owners' go-ahead (database, keys or services)
- **P2-1 Brainstorm (15:25–16:40):** a team notebook per client with links (YouTube and Instagram embeds), notes and voice notes, where any teammate can add or comment.
  *Needs:* a `BrainstormItem` table (migration), media upload and link previews.
- **P2-2 Client profile as the "skill" file (5:45–6:00, 18:05):** a living `skill.md` per client, written when the client is created from the brief and updated after each output (tone, likes and dislikes, what worked).
  *Needs:* a `Client.skill` field (migration) and an Analyst step that writes to it.
- **P2-3 Voice-note intake:** upload, storage, and speech-to-text (Whisper or ElevenLabs) into the discovery answers.
  *Needs:* an upload endpoint, storage limits and a speech-to-text key.
- **P2-4 Raw footage in the Lab (11:15–12:05):** upload long footage (for example 20 minutes), transcribe it, pick the takes, and cut it into several 30-second reels with the talking-head pipeline that is prototyped on `moe/talking-head-reel`.
  *Needs:* chunked upload, ffmpeg and Whisper on the worker, and the talking-head composition in the motion package.
- **P2-5 Google Drive ingestion:** read a client's Drive folder (brand kit, logos, footage) into the profile and the Lab.
  *Needs:* a Google OAuth app.
- **P2-6 Post-publishing analytics (16:15–16:50):** platform insights (Meta Graph and Instagram Insights, TikTok) read back after publishing, with the Analyst commenting on timing and performance.
  *Needs:* the Meta app with `instagram_manage_insights` and `read_insights`.
- **P2-7 Client report and archive (16:50–17:30):** a branded PDF report (counts, outputs, brand, plan, schedule) and a zip of all deliverables; 30 days later, files move to ENMO's Google Drive and the logs stay.
  *Needs:* the report renderer, the Drive API and a retention job.
- **P2-8 Contract after the brief (18:20, cut off):** a contract drafted from the approved plan. The recording ends here, so this waits for part 2.
- **P2-9 Credit balances:** Higgsfield, ElevenLabs and Anthropic usage against what's left, shown on the tokens tile.
  *Needs:* each provider's usage or balance API.
- **P2-10 Client approval by link, no login** (from the competitor research below): the client opens a link, sees the post as it will publish, and approves or asks for a change with a comment. It joins the existing approval chain as a step, and comments can be marked internal-only.
  *Needs:* a token table (migration), a public route into approvals (security design and review: high risk), and email or WhatsApp delivery.
- **P2-11 Brand kit from a website:** paste the client's site; the app proposes logo, colours, fonts and a voice summary for a person to confirm. This is the first half of "the Manager creates the client profile" (P2-2 is the second).
  *Needs:* a headless browser on the worker and a fetcher that refuses private addresses.
- **P2-12 Inspiration to brief:** in Brainstorm (P2-1), saved posts and ads can be turned into a brief ("make ours like these three").
  *Needs:* P2-1.

## Reuse before building: open source and competitor ideas (researched 10 Oct 2026)

Checked before any Phase 2 work starts, so nothing gets built that already exists. Licences were read from each repository; competitor features come from vendor pages and reviews, so they are leads to verify in a trial, not facts.

### Open source to build on (permissive licences)
| Project | Licence | Use it for | Notes |
|---|---|---|---|
| tus (`@tus/server`, `@tus/s3-store`) with Uppy on the web | MIT | P2-4 raw-footage upload, P2-3 voice notes | Resumable uploads that survive a dropped connection; the S3 store works with S3-compatible storage, so R2 should fit (test it). Its README shows a Fastify handler. Uppy has React components. |
| WhisperX | BSD-2-Clause | P2-3 and P2-4 transcription | Word-level timestamps; an Arabic alignment model is in its default list. About 8 GB of GPU memory for the large model, or slower on CPU. Speaker labels need a Hugging Face token. |
| `@remotion/captions` (with `@remotion/install-whisper-cpp`) | Remotion's licence, already in use | Word-by-word captions in the reel engine we run | `createTikTokStyleCaptions` pages the words. The docs don't mention right-to-left text, so test Arabic before relying on it. |
| ClipsAI | MIT | P2-4: picking clips from a transcript, reframing to the speaker | Small project (no releases), built for talking-head footage. Read it for the method; don't depend on it. |
| dembrandt | MIT | P2-11 brand kit from a website | Renders the page with Playwright and reads colours, fonts and the logo. A CLI and an MCP server; no documented library API. |
| Langfuse | MIT, except its `ee` folders | Optional: agent traces, prompt versions and evals | ENMO OS already records every agent run; this adds eval datasets. Only worth it once prompts change often. |

**Free platform change that helps P2-1:** since 15 June 2026 Meta's oEmbed endpoints (Instagram, Facebook, Threads) work without an access token or App Review for public posts, and YouTube's oEmbed needs no key. Brainstorm's link previews therefore need no Meta app.

### Open source to keep at arm's length (AGPL)
- **Postiz (AGPL-3.0):** a scheduler with 14 platforms, a public API, webhooks and an MCP server for agents. Its code must not be copied into ENMO OS: AGPL would oblige us to publish ours. If clients need platforms beyond Instagram, Facebook and TikTok (LinkedIn, X, YouTube, Pinterest, Threads), running Postiz as its own service and calling its API is cheaper than building each integration.
- **DocuSeal (AGPL-3.0 with additional terms):** e-signatures for P2-8, the contract. Self-hosted as a separate service; its API and webhooks are in the free edition, while embedding and templates by API are paid. Check Arabic and right-to-left signing first.
- **Mixpost:** the free edition is MIT but limited; approvals, the API and workspaces are in the paid one. Not a base for us.

### Competitor ideas worth adopting
1. **Approval by link, no login** (Cloud Campaign, Sked, Pallyy, Later): agencies name this their biggest time-saver. It is P2-10.
2. **Brand kit from a website** (Blaze, Holo's "Brand DNA"): scan, then confirm. It is P2-11.
3. **Ranked clip candidates** (OpusClip's score, Vizard's speaker tracking): for P2-4, show the proposed clips ranked with the reason for each, and let a person pick before anything renders.
4. **Saved inspiration becomes a brief** (Foreplay's swipe file): P2-12. Meta's Ad Library API only returns ordinary commercial ads in the EU and UK, so saving is by link or screenshot, not by API.
5. **Scheduled, branded client reports with an editable AI summary** (Whatagraph, AgencyAnalytics): shapes P2-7. The Analyst drafts the summary, a person edits it, and it goes out as a PDF and a live link on a schedule.
6. **Product link to a batch of ad variants** (Creatify): later, with the Media Buyer role. Reviews say link-scraped scripts read generic, so the Strategist still writes the hook.
7. **Agents reachable from outside** (Postiz's MCP and CLI): an ENMO OS API or MCP server would let the owners drive it from Claude. Later.

### Suggested order for Phase 2
1. **P2-10** approval by link: the most agency time saved, no new provider.
2. **P2-4** raw footage: the owners asked for it, and the pieces exist (tus, WhisperX, Remotion captions, the talking-head prototype).
3. **P2-11 with P2-2**: a client is set up from its website in one step.
4. **P2-1 with P2-12**: Brainstorm, with keyless previews.
5. **P2-7** reports.

Sources:
[Postiz](https://github.com/gitroomhq/postiz-app) ·
[tus-node-server](https://github.com/tus/tus-node-server) ·
[Uppy](https://github.com/transloadit/uppy) ·
[WhisperX](https://github.com/m-bain/whisperX) ·
[Remotion captions](https://www.remotion.dev/docs/captions/create-tiktok-style-captions) ·
[ClipsAI](https://github.com/ClipsAI/clipsai) ·
[dembrandt](https://github.com/dembrandt/dembrandt) ·
[Langfuse](https://github.com/langfuse/langfuse) ·
[DocuSeal](https://github.com/docusealco/docuseal) ·
[Meta: tokenless oEmbed](https://developers.facebook.com/blog/post/2026/06/15/tokenless-access-to-meta-oembed-apis/) ·
[Cloud Campaign: approvals without login](https://www.cloudcampaign.com/answers/client-approvals-without-login) ·
[Sked: approval without a login](https://skedsocial.com/blog/client-approval-without-a-login) ·
[Blaze: brand kit](https://help.blaze.ai/en/articles/11386914-how-to-create-a-brand-kit) ·
[Holo: Brand DNA](https://docs.tryholo.ai/getting-started/dna) ·
[Vizard: clipping tools compared](https://vizard.ai/blog/9-best-ai-video-clipping-tools-2026) ·
[Foreplay](https://www.foreplay.co/post/how-to-use-foreplay) ·
[Segwise: Meta Ad Library limits](https://segwise.ai/blog/how-to-track-competitor-ads-on-meta-2026-ppc-guide) ·
[Whatagraph: AI reports](https://whatagraph.com/ai-report-generator)
