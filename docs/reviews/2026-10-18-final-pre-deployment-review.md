# Final pre-deployment review (18 October 2026)

The last quality gate before the owners deploy EnmoOS: the application used as a person who manages
work for a client, from the first brief to the published post and its results, with every defect met
on the way fixed on this branch. Branch `moe/final-review`, cut from `moe/client-import` (9d24dd5),
so it holds the UI revision, Phase 2, the style refresh and the client import.

## How the review was run

- The local site (`~/bin/ux-site-up.sh EnmoOs-final`): web on :3000, API on :4000, Postgres
  `enmo_dev`, Redis. Mock visuals and a mock LLM, so no credits are spent; the publisher in dry-run.
- A realistic test client is made through the screens, not by script: a Cairo bakery, "Khobz
  Baladi", Instagram and Facebook, Arabic copy.
- Each stage is walked in the browser at desktop and phone widths, the screens are read as a new
  user would read them, and every control is used. Findings are fixed in this worktree, each with a
  test where behaviour changed, and the screen is looked at again after the fix.

## Acceptance criteria

A stage passes when all of these hold:

1. **Client setup and brief.** A client can be created with its details, platforms, brand and
   requirements, and a brief entered against it. Everything entered is there after a refresh and
   is shown on the client's own screens, never under another client.
2. **Planning and production.** The brief turns into a plan and posts without re-entering anything
   from the brief. Each post shows its stage (draft, producing, ready for review) and what happens
   next.
3. **Review and approval.** Work can be sent for review, revised, rejected and approved. A requester
   cannot approve their own request; the second sign-off rule holds where it applies. Every status
   is readable as a word, not only a colour.
4. **Scheduling and publishing.** Approved posts can be scheduled to a date and platform, the
   calendar shows them, the publisher runs them (dry run) and the result, success or failure, is
   shown on the post and the calendar with a reason.
5. **Monitoring and reporting.** Published work, failures, outstanding approvals and tasks are
   visible from one place, with a way to act on each. Results and reports show the data that exists
   and say plainly when nothing is there yet.
6. **Cross-cutting.** The current client and place are always visible. Navigation between brief,
   content, approvals, calendar and results keeps the client. Forms reject bad input with a message
   at the field. Saving, submitting and failing are visibly signalled. Screens work at 1280 and at
   phone width without horizontal scrolling or hidden controls.
7. **Checks.** Format, lint, typecheck, unit tests, the API integration suite, the e2e suite and the
   production build pass on the final head, and an independent review of the diff finds no high
   findings left.

## Out of scope

- Live publishing (no Meta or TikTok app approval or keys), email, Google Drive, transcription at
  scale: these are the owners' accounts. They are flagged on the screens where they show.
- A redesign. Changes keep the design language of the style refresh.
- Schema changes beyond what a defect strictly needs (none expected).

## Findings log

Each stage below records what was checked, what was wrong, the fix and its commit, and what was
left as is and why. Screenshots are kept outside the repository.

### Stage 1: client setup and brief

Walked as a new account manager (the local admin), with Playwright at 1280×800 and 390×844;
screenshots are in the reviewer's scratch folder (`final-review/s12/shots/w*.png`, cited below).

What was checked and holds:

- **New client** (Clients → New client): an empty name says "Give the client a name" at the field;
  a website without `https://` says "Use the full address, starting with https://"; Africa/Cairo
  from the time-zone list; Instagram and Facebook; an Egyptian-Arabic brand voice; four banned
  words as chips. "Khobz Baladi added" toast, and the card appears with its counts
  (`w2-after-create-1280`).
- **Client page**: the header (name, slug, zone, platforms) stays on every tab (`w2-tab-*`). Brand
  voice; Visual style with a wheat/brown palette, Tajawal for display and body, mood, lighting,
  imagery and "never show" (`w3-visual-saved-1280`); Banned words; Approval chain (step renamed);
  Connections (a Meta ad account id; "1234" is refused at the field with the `act_` format and the
  save button stays disabled, `w3-connections-badid-1280`); Profile (skill file version 1 from the
  "usual sections" template, with history); Discovery (a CSV of 15 answers imported and shown by
  section, blank answers as "No answer", `w3-discovery-1280`). Every save gives a toast ("Visual
  style saved", "Discovery answers saved", "Approval chain saved", "Connections saved", "Skill
  file saved") and the bar returns to "All changes saved".
- **Website scan with the mock providers**: the brand kit uses the real site reader, so an address
  that does not resolve ends under Earlier scans as "Could not read the site · That address could
  not be found", with "Set aside" (`w2-tab-profile-1280`). There is no other way to set a logo, so
  none was set.
- **Accounts**: "No accounts connected yet. Connect Meta or TikTok, or paste a token below"; the
  Meta and TikTok buttons are disabled with the reason (the app credentials are not on the API)
  and point at the manual form. Nothing dead-ends (`w2-tab-accounts-1280`).
- **Persistence and isolation**: everything above is there after a reload and after signing out
  and in; Barada Pack's page shows only its own seven banned words and its own skill file.
- **The Brief**: with Khobz Baladi picked, a six-line Arabic Ramadan brief opens a thread at once:
  the brief, the "Team at work" strip, and the Manager's one clarifying question with "Missing"
  chips and the client named (`w7-thread-1-1280`).
- **Phone width**: the dialog, every tab and the Brief fit 390 with no sideways scroll
  (`w6-390-*`). The client tab strip scrolls sideways; the cut-off label is the only hint that
  more tabs exist (left as is).

What was wrong, and the fix:

1. **The Brief and the Command Center failed for everyone** with "Something went wrong. Try
   again." (`w4-brief-empty-1280`). `GET /v1/campaigns` threw `Campaign … has no chat thread` on
   the first of four imported campaigns (two of Barada Pack's, ENMO's intro reel, OPERA's Opening
   Night) that the import script had written without a `ChatThread`. Fixed in `8928dd2`: the
   list and the detail create the missing thread and log it, the import creates the thread with
   the campaign and repairs campaigns it imported without one, with integration tests in
   `campaigns.test.ts` and `import-client.test.ts`.
2. **A duplicate client name was accepted silently** ("Barada Pack" became `/barada-pack-2`). The
   API de-duplicates slugs on purpose (two businesses may share a name, and tests pin it), so the
   dialog now warns under the name which client already has it, or whose slug it would take and
   what the new slug would be (`w6-dup-name-1280`). `dd9eed1`, unit test `client-name.test.ts`.
3. **A bad hex colour** on the Visual style tab was dropped on blur without a word. The box now
   says "Use a hex colour: # and six digits, like #C8A165." while its text is not a colour, with
   `aria-invalid` (`w6-hex-error-1280`). `dd9eed1`, unit test `visual-style-model.test.ts`.

Left as is, or for another stage:

- Top navigation at exactly 1280: the admin-only "Developer" item runs under the bell and the
  account menu (every 1280 screenshot, e.g. `w2-client-default-1280`). Cross-cutting: `TopNav`
  shows labels from `xl`, and nine items with labels do not fit beside the logo and the controls.
- Discovery answers come only from a CSV; there is no form to type them (by design).
- Mock LLM: the intake reads English, so the Arabic brief's platforms, count and dates were asked
  again. That is the flow working as designed; the real Manager reads Arabic.
- The reviewer's first probe made a junk client "Barada Pack" (`/barada-pack-2`); its row and its
  audit row were deleted from the dev database. Khobz Baladi (client, discovery, skill file,
  campaign, six posts, one Brainstorm note) stays as walkthrough data.

### Stage 2: planning and production

What was checked and holds:

- **Intake to plan**: the answer on the clarify card ("Your answer"; the pinned composer offers
  the same) locks the brief: "Brief locked for Khobz Baladi: 6 posts (2 Reels, 2 carousels and 2
  static posts) on Instagram and Facebook, Feb 17 – Mar 19, 2027", with a brief card (dates, mix,
  platforms, audience, the constraint "Avoid cheap and any superlative claims"). Plan v1 follows,
  "Awaiting approval", with deliverables, expected output, a posting timeline, six planned posts,
  the token estimate, and "Approve plan / Request changes" under "Nothing is generated until the
  plan is approved" (`w8-thread-plan-1280`). Nothing from the brief had to be typed again beyond
  what the mock intake could not read.
- **Approval to production**: the plan card turns "Approved · Production started when this plan
  was approved", with who approved it and when; the strip moves to "3 Create · Adapter adapting";
  live progress reads "Strategist ✓ 1/1 — Copywriter ✓ 6/6 — Visual Director ✓ 6/6 — Adapter
  adapting 4/6 — Manager 4/6" with a line per agent. Mock visuals render within seconds; the two
  reels take a few minutes.
- **Stage words and what is next**: each post card says "Waiting for approval", its platforms,
  date, platform cuts (9:16, 4:5, 1:1), copy, the Manager QA verdict, "Round 1 · Your call" and
  Approve / Request changes / Edit; the strip says "4 Approve · You · 6 posts are waiting for
  you"; the pinned bar says "6 posts are waiting for your approval" with "Approve all 6"
  (`w14-1280-postcards`, `w12-thread-top-1280`).
- **Approvals**: the six posts under "Khobz Baladi · Khobz Baladi Campaign", "Round 1 · Account
  manager review (final) · Your call", the step renamed in Stage 1 (`w10-approvals-1280`).
- **ENMO Lab**: "Khobz Baladi · 1 campaign · 6 posts", 22 current takes, each "Ready", labelled
  post · slide · campaign. Barada Pack, read-only: 2 campaigns, 14 posts, 35 takes and 9 footage
  files, coherent with its client page (`w10-lab-kb-1280`, `w10-lab-barada-1280`).
- **Command Center**: the Khobz Baladi tile read "5 to approve · 6 posts" while the last reel was
  still adapting, then "6 to approve"; the client view's pipeline shows "Approval 6"; the tile's
  Brief, Lab and Calendar links keep the client (the Calendar via `?client=`; February 2027 shows
  "Khobz Baladi · 0 publish jobs · 6 planned") (`w10-command-kb-1280`,
  `w12-calendar-kb-feb-1280`).
- **Failures with a reason**: the Command Center lists "Visual Director (direct, p3) couldn't get
  take 1 of s1 rendered by the higgsfield provider (Generation failed)" for ENMO with "Open
  thread". Forcing a refusal here: editing p3's caption to contain أرخص, cheap and guaranteed is
  refused with "Banned words: “أرخص”, “cheap”, “guaranteed”" at the field and "The API refused
  the copy: it still uses banned words" (`w12-banned-word-1280`); the stored copy is unchanged. A
  stuck production could not be forced without restarting the API with `MOCK_LLM_FAULTS`.
- **Brainstorm**: "A notebook for each client's ideas … turn into a brief". A note saved for
  Khobz Baladi, chosen, and "Turn into a brief" opens the Brief for that client with the note in
  the composer (`w13-390-brief-from-brainstorm`).

What was wrong, and the fix (`db6a2f5`):

1. On a campaign in production the Client review, Contract and Media plan panels sat between the
   stage strip and the conversation at every width, pushing the brief and the post cards about
   700 px down at 1280 (`w9-produced-1280`). They now follow the post cards
   (`w12-thread-top-1280`).
2. At 390 the thread scrolled sideways by 15 px: the post-card list had no explicit grid column,
   so a card grew to its intrinsic width. The column is now `minmax(0, 1fr)` and the full preview
   is 128 px wide below `sm` (`w14-390-postcard`).
3. The Command Center's alerts said "All clear. Nothing is waiting on a human" directly under "14
   posts to approve". Now: "All clear. No failures, stuck work or unusual results to act on."

Left as is, or for another stage:

- Two composers while the Manager's question is open (the card's "Your answer" and the pinned
  "Answer the Manager, or add to the brief…"); both work, so left.
- The Calendar takes `?client=` where the Brief and the Lab take `?clientId=`; the links work.
- Calendar day chips are 118×20 px (Stage 4).
- The post card at 390 keeps the preview beside about 140 px of copy: readable but tight; a
  stacked layout is Stage 3's call, since the same card serves the queue.
- Mock placeholders ("signature range", "First sip") are content, not flow.
- Another agent's walkthrough data (Audit Co, "Sourdough Loaf Push", users Eyad Editor and Mona
  Manager) was present and left alone.

Checks for stages 1 and 2: `p2-verify types` before each of the three commits (lint and typecheck
16/16 each time); the two changed API integration files (28 tests) and the new web unit tests (8)
pass; `p2-verify unit` on `db6a2f5` is recorded in the stage-1/2 report.

### Stage 3: review and approval

Walked on 20 October on the auditor's client "Audit Co" (chain: "Manager review", one approval,
then "Second sign-off", two approvals; banned word "cheap"), as the local admin, as the audit's
manager "Mona Manager (audit)" for second signatures, and as the client "Nadia" through her review
link on a phone, with Playwright at 1280×800 and 390×844. The read-only audit's list (S3-1 to
S3-14) was the starting point; S3-1 and S3-4 had been fixed by the stage-1/2 writer. The
screenshots of that walk were lost when the Windows temp folder was wiped on 21–24 October; what
each one showed is written out below, and the checks re-run on 24 October have screenshots in
`~/final-review/shots/s34/` (`c1-*`, `c2-*`).

What was checked and holds:

- **The chain**: tiles and the drawer say "Round 5 · step 1 of 2: Manager review · Your call",
  then "step 2 of 2: Second sign-off". After the admin's signature on the two-signature step the
  Approve button is gone for them; the manager's signature approved the post ("p3 approved") and
  the Publisher scheduled it within seconds.
- **The client's page**: "Change my answer" → "Ask for changes" → "Send to the team"; the words
  stay and the card reads "You asked for changes." The team's "What they answered" shows the
  answer as "Asked for changes", and "Dealt with by …" once handled.
- **The queue**: counts ("2 waiting · 1 on you"), the client filter in the address, the batch
  checkbox only on rounds the viewer decides, approve-all's audit note.
- At 390 the queue, the tiles and the drawer fit with no sideways scroll.

What was wrong, and the fix:

1. **Editing the caption changed nothing that goes out** (S3-2). The Instagram and Facebook
   captions, which the client's review page shows and the Publisher sends, kept the old words. A
   change of the main caption is now carried into every platform caption that still followed it
   (the same words, or the same words plus the platform's own line), as you type and again when
   the API stores the edit; a platform caption edited by hand stops following, and a hint under
   "Caption" says the platform captions are what go out. Seen: typing in "Caption" updated the
   Instagram caption with its own last line kept, while a hand-edited Facebook caption stayed as
   typed, and both were stored that way. `2a366b4`; `carryCaptionEdit` (shared unit) and
   `PATCH /posts/:id/copy` (`posts.test.ts`).
2. **A client's change request on a scheduled post dead-ended** (S3-3). For a client without the
   approval switch, the team's "Request changes" on the client's answer was refused ("no approval
   round open") and the post stayed scheduled. Sending it on now holds the post first: its jobs
   are cancelled, its approval opens again, the client's words go to the agents as the client's,
   and the thread says "p3 was taken off the schedule: the client asked for changes, and the team
   sent their note on to the agents." Only an approver of the chain's first step may send it on.
   Walked on p3, scheduled for 6 Nov: Nadia asked for changes (still scheduled) → "Sent on: p3
   will be reworked with the client's words" → both jobs cancelled, round 3 reopened, the agents'
   rework back in approval as round 4 within a minute. `eb2b396`; `client-reviews.test.ts`.
3. **Approve-all said the wrong thing** (S3-5): "Approve 2 posts?" and then "0 posts approved"
   when only the viewer's step was approved. Now "Approve your step on 1 post?" and "Your step
   approved on 1 post · It waits on the next signature of the chain." `2a366b4`;
   `approvals-model.test.ts`.
4. **A signature on a two-signature step said nothing about the second** (S3-6). The toast reads
   "You signed p3 · 1 of 2 approvals on this step; one more approver is needed before it moves
   on." and the tile "You signed · 1 of 2 · one more approver needed". `2a366b4`.
5. **"Save copy" from an approvals tile made the drawer vanish with no word** (S3-7): the tile was
   keyed by the round the save closed. Tiles are keyed by the post and the "saved" toast comes
   from the mutation hook: "p3 copy saved · Approval round 5 is open for it; the earlier round is
   closed.", with the drawer still open. `2a366b4`.
6. **Review links** (S3-9, S3-10). An empty "Who is it for?" silently made a link labelled "No
   name given"; "Revoke" acted at once with no confirmation or toast. The label is required ("Say
   who the link is for, so the team can tell the links apart later.", no link made), making a link
   toasts ("Review link made for … Copy it now: the address is shown this once."), and revoking
   asks first ("Anyone who has it is shut out at once …") then toasts, in the thread and on the
   Client access tab. The client-approval switch on that tab saved without a word unless it held a
   post; it now toasts either way. `5d5a8e8`; `dto.test.ts`, `access-model.test.ts`.
7. **The editor warned about the new round only once something was typed** (S3-12), and the Plans
   tab was described as posts waiting for sign-off (S3-11). The editor opens with "Round 4 is open
   on this post, at step 1 of 2. Saving closes it, approvals already given with it, and opens a
   new round."; the Plans tab reads "Campaign plans waiting for approval, across all clients, and
   running ones you can ask more of." (re-checked 24 Oct, `c1-approvals-plans-1280`). `2a366b4`.
8. **The approval chain editor** (S3-13, S3-14): "Add step" made an Admin-only step, and the move
   and remove buttons were 28 px. A new step starts with the previous step's roles (Admin and
   Manager on Audit Co); the buttons are 36 px. `9654e29`; `approval-chain-editor-model.test.ts`.

**Open owner decision: S3-8, a requester approving their own request.** Acceptance criterion 3
says a requester cannot approve their own request; today that holds for media plans only. The
admin who briefed a campaign can approve its plan and sign every chain step of its posts; only the
second signature of a two-signature step must come from someone else. The owners decided not to
enforce it now. Enforcing it later needs a rule in `packages/shared/src/approval-chain.ts` (chain
steps) and `apps/api/src/services/task-graphs.ts` (plans), and a decision on who the "requester"
is for a post the agents made.

Left as is, or for another stage:

- The bell row for p3 after the send-on read "p3 was taken off the schedule: the client hasn't
  approved this version yet" and stayed while the post was already back in approval; the thread
  note and the stored alert carry the real reason. It comes from the dashboard's alert model
  (`services/dashboard/alerts.ts`, `holdMessage`), the cross-cutting writer's area.
- An EDITOR can still open "Edit" on a post in approval, and the save closes the round (S3-12, by
  design: every role holds `posts.editCopy`); the notice now says so before anything is typed.

### Stage 4: scheduling and publishing

Walked on 20 October on Audit Co (p3 from the stage-3 approval through the Publisher's slot to a
dry-run publish; p2 for the banned-word hold) and on OPERA (test client), whose four posts came in
through the client import standing approved with no approval round and no variants, as Barada
Pack's fourteen did. Slots were brought forward with a one-line update of one job's
`scheduledFor` in the dev database, as the audit did, because the dev API runs without the e2e
clock hook and the real slots were weeks away. Re-checked on 24 October (`c1-*`, `c2-*`).

What was checked and holds:

- **Approval to schedule**: the second signature approved p3 and the Publisher put it on its
  planned day within seconds (Instagram Fri 6 Nov 11:00, Facebook 09:00, Africa/Cairo), with the
  slot reason in the thread; the month shows both chips and "Up next" lists them.
- **Dry-run publish**: p3's Instagram slot came → PUBLISHED with a `dryrun.enmo.marketing` link,
  the post PUBLISHING while Facebook waited, Results listing "Sourdough Loaf Push · p3 ·
  Instagram"; OPERA's p2 the same, the post LIVE (later SCORED). The month shows "14:04 · LIVE ·
  DRY" chips that open the live post.
- **The calendar**: the ghost dialog's "Schedule on date" and the toast "Scheduled on Instagram ·
  Thu 22 Oct, 11:00 (Asia/Riyadh)"; the one-client month with `?client=` in the address; the
  phone agenda grouped by day.

What was wrong, and the fix:

1. **Imported posts could not be scheduled at all** (S4-1). "Schedule" on a calendar ghost
   answered "Only an approved post can be scheduled; this one is approved": `schedule()` required
   the latest approval round to be APPROVED, and the import writes none. Behind it the next
   refusal would have been "The Publisher hasn't prepared this post for Instagram yet; try again
   in a minute", for ever, since the Publisher makes variants only when it schedules an approved
   round. **Owner decision: an APPROVED post with no round counts as approved and may be scheduled
   and published.** `schedule()` now takes it and makes the platform's variant from its copy as
   the Publisher would; the publish guard takes it too, with no content hash to hold it to (there
   is none). A post whose latest round isn't approved is refused for that reason ("This post's
   latest approval round is cancelled, not approved, so it can't be scheduled"). Walked on OPERA
   p2: ghost → Schedule on 22 Oct → toast, chip, Up next; slot brought forward → PUBLISHED in dry
   run, post LIVE. `44b537b`; `publish-jobs.test.ts` (a post with no round and no variant is
   scheduled; the round-status message), `guards.test.ts`.
2. **A past day was refused as "no free slot left"** (S4-5). On schedule and on move the API now
   says "2026-10-19 has already passed for this client (it is 2026-10-20 in Africa/Cairo); pick
   today or a later day" (seen from the running API). `44b537b`; `publish-jobs.test.ts`.
3. **The pill said "Scheduled" for an approved post nothing had scheduled** (S4-4). APPROVED has
   its own word, "Approved": OPERA's three unscheduled posts carry it and the ghost dialog reads
   "PLANNED · Approved" (re-checked 24 Oct, `c1-opera-ghost-dialog-1280`). `44b537b`;
   `status.test.ts`; the web's optimistic approval follows it, `151dbcd`.
4. **The banned-word hold's revision note was machine text** (S4-3): it read
   `script.scenes[0].voiceover: Uses the banned term "" ("")`. It now names the word and where
   the post uses it. Walked on p2: a word from its copy banned after approval, the Instagram slot
   came, both jobs cancelled ("Cancelled at publish time: the content uses the client's banned
   words"), the post back with the Copywriter, whose task carries: "The client has banned
   "sourdough", and the post uses it in slide 1's body, slide 1's headline, slide 2's body, slide
   4's body, the alt text, the caption, the Instagram caption and the Facebook caption. Rewrite
   those without it; the whole post is checked again before it goes out." (The mock Copywriter
   deletes the banned word from all it echoes, its own note included, so the reworked caption
   shows empty quotes; a real Copywriter reads the note as stored.) `c47bdf4`;
   `banned-note.test.ts` and the e2e `phase4.publish-safety` assertion on the note.
5. **Calendar rows, chips and the event dialog** (S4-8, S4-9, S4-10). The day dialog's rows read
   "09:00 Audit Co DRY" with nothing to tell two posts apart; the phone agenda's rows were 20 px
   tall; "DRY" was clipped to "DR" in the month grid. The day dialog and the agenda use a 44 px
   chip that names the platform and the post ("PLANNED · Instagram · Cold, slow and silky: the
   sourdough loaf."); the month chip's gaps are tightened so "18:05 · LIVE · DRY" fits; at 390
   every agenda row is 44 px and the page doesn't scroll sideways (`c1-agenda-390`). `eac78b1`.
   The event dialog's close button is 36 px (`16056d0`, cross-cutting), and at 390 its "Waiting
   for approval" pill ran past the dialog's content; the facts now stack below `sm`
   (`c2-ghost-dialog-390`, `c2-ghost-dialog-1280`). `0059c30`.

Left as is, or for another stage:

- **S4-2** (a publish-time banned-word cancel raised no alert) and **S4-6** (hold alerts labelled
  "Failed"): the dashboard's alert model, addressed by the cross-cutting writer in `eb05e4c`; not
  re-walked here beyond the bell row noted under Stage 3.
- **S4-7**, **S4-11**: "no connected account" against "dry run", a FAILED job with its Retry and
  Cancel, and live publishing need the owners' accounts; the dry-run publisher cannot fail.
- The ghost dialog's explanation ("the Publisher found no free slot for it inside the campaign
  window, or its publish there was cancelled") is written for the Publisher's own posts; for an
  imported post neither happened. Wording only; left.
- The Publisher's re-drive of approved-but-unscheduled posts (`publish-service.ts`) still skips
  posts with no round, so imported posts are placed by hand from the calendar, as the owners'
  decision describes.

Walkthrough data changed in stages 3 and 4 (nothing of Barada Pack or ENMO): Audit Co's
client-approval switch is off; a review link "Nadia (s34 check)" was made and revoked; p3 went
back on Nadia's change request, was approved again and went out on Instagram (dry run), its
Facebook job cancelled by a test banned word; p2 was approved, scheduled and cancelled by a test
banned word and is back in approval (round 6); both test words were taken off again (the list is
"cheap"). OPERA's p2 was scheduled and published in dry run.

Checks for stages 3 and 4: `p2-verify types` before the commits (lint and typecheck 16/16, then
15/16 on 24 October with the only error in the other writer's temporary
`apps/web/.s5x-hop.mjs`); the touched unit suites pass; the API integration files `posts`,
`client-reviews` and `publish-jobs` and the e2e `phase4.publish-safety` pass on this review's own
test database. `p2-verify unit` on `151dbcd` with the other writer's work in progress in the tree:
shared 468, agents 272, db 48, providers 328 (7 skipped), API unit 714, web 627 of 628; the one
failure (`brainstorm-model.test.ts`, the hand-off to the Brief) is in that work in progress
(`lib/brief-handoff.ts`, uncommitted).

### Stage 5: monitoring and reporting

Walked on 20 and 24 October with Playwright at 1280×800 and 390×844: Command Center → a client's
tab → Results → a report → its public link, on Audit Co and Khobz Baladi, with the bell open on
every screen. ENMO was only read, except "Run analysis now" on its tab (as the audit did), which
found too little to analyse; its refresh of metrics and baselines is what the Monday run does.
Screenshots are in the reviewer's folder (`final-review/s5x/shots/`, cited below).

What was checked and holds:

- **Command Center**: the hero tiles, "Clients at a glance" with a word per state and the
  Brief / Lab / Calendar shortcuts, the per-client tabs with Alerts, Growth, the weekly score
  chart and its table, Learnings and the folded pipeline. No sideways scroll at 390.
- **Results** (ENMO, Audit Co): totals, by platform and type, "Doing best", "Needs a look", every
  post, ranges kept in the address, the client's time zone stated.
- **Reports**: "Building the report", the editor (Title, Summary, Save, Mark ready, Back to draft,
  Build again), "Mark the report ready first" before a link can be made, the link shown once
  ("Report link made for Nadia, Audit Co owner (October report) · Copy it now: the address is
  shown this once"), and the public page signed out at 390: no sideways scroll, "Print or save as
  PDF", the honest "Numbers for 1 of 1 posts were not in yet" (`r-public-report-390`).

What was wrong, and the fix:

1. **The bell counted good news and old news as needing attention** (S5-1): "19 need attention"
   in red included four "Beating its usual" rows and a two-week-old render failure nothing could
   clear. The badge now counts approvals waiting on you, client asks, declined agreements and the
   alerts that ask for something; good news is listed but not counted; alerts older than two
   weeks sit under "Older than 2 weeks · not counted"; any alert can be dismissed from this
   browser; the badge is red, amber or green by the strongest thing it counts; a held post that
   is also waiting on your approval counts once. `eb05e4c`, `1fd7e1f`; `bell-model.test.ts`.
2. **Held posts were "Failed", with a doubled ref, or raised nothing** (S4-6, S4-2). Alerts have
   a "Held" kind (amber): one per post whose jobs the client's answer or the publish guard
   (banned words, changed content, withdrawn approval) cancelled, until a re-approval schedules it
   again, worded from the post's own note ("p2 was taken off the schedule: …", not "p2: p2 …"). A
   publish-time banned-word cancel now shows in the bell, the Alerts panel and the client row:
   on Audit Co, "Held · p2 was held back at publish time: the content uses the client's banned
   words. Its approval is open again." and, for the post that went out on Instagram with Facebook
   held back, "Held · p3: The post uses the client's banned words: "written"." (it read "Failed").
   Once the team sends a client's change request on, the alert says where the post is now
   ("… the client asked for changes. It's back with the agents …") instead of "the client hasn't
   approved this version yet". This reads what publishing already writes (job status and cancel
   reason, post status and note); `publishing/outcomes.ts` is unchanged. `eb05e4c`, `1fd7e1f`;
   `dashboard.test.ts` (held alerts, the send-on wording, the query count).
3. **"All quiet" for clients with nothing scheduled** (S5-2): Barada Pack and OPERA had every post
   approved and none scheduled. The client rows now say "N held" and "N approved, not scheduled"
   (linking to that client's calendar), so Barada Pack reads "14 approved, not scheduled" and
   OPERA "3 approved, not scheduled". `16056d0`; `command-model.test.ts`.
4. **Alerts at 390 were a column a dozen characters wide** (S5-3): each alert now stacks (kind,
   message, time and the way out); the message is 324 px wide at 390 (`c-alerts-auditco-390`).
   The kind words and colours are shared with the bell (X-7). `eb05e4c`.
5. **"Run analysis now" said "the week of 5 Oct" and "2026-10-05" in one toast, with no reason**
   (S5-4). It now reads "Nothing to analyse for the week of 12–18 Oct · Only 1 post went live that
   week; the Analyst needs at least 4 scored posts, and a post is scored a day or more after it
   goes live. The Analyst reads the last full week, Monday to Sunday, once its posts have had time
   to be scored." `16056d0`; `learning-model.test.ts`.
6. **Report toasts** (X-9): "Mark ready" and "Back to draft" gave no toast because the editor
   re-keys itself on the saved report and dropped its callbacks. They now say "Marked ready ·
   Make the link for Audit Co below and send it." and "Back to draft · The link shows the client
   nothing until it is ready again." (seen 24 Oct). `16056d0`.
7. **The public report said "Views 0, Reach 0" under "no figures to report", with ISO dates**: sums
   over posts none of which has numbers yet read "-" on the report page, the report editor, the
   Results tiles and the per-platform rows; the plain summary of an unmeasured period says
   "between 19 Sep and 18 Oct 2026" or "in October 2026", in the title's words. `c6fb99f`;
   `results-model.test.ts` (web and API), `reports.test.ts`. The "-" was not seen on screen:
   Audit Co's post was scored before the check, so its live Results show real numbers.
8. **Tap targets at 390** (S5-6): Results post links are 36 px rows (233–256×36 measured).
   `16056d0`.

Left as is, or for another stage:

- Dismissing an alert is this browser's only (localStorage): the API keeps an alert open exactly
  as long as its cause, and a shared dismissal needs a table (no schema change in this review).
- The Analyst's report summary is written from ISO dates in its input; the mock repeats them. A
  real model may too; left for the owners to judge on a real report.
- The Approvals page description says "across all clients" even with one client picked (the
  approvals screen; wording only).
- The public report's browser tab reads "Report"; the page itself carries the client and period.

### Cross-cutting

Checked at 1280 and 390 on 24 October by clicking the top-bar pills and the phone drawer, not by
reading links (`hop-*`, `c-*`).

1. **The client now travels with the navigation** (X-1, high). From Audit Co's Brief the pills open
   `/lab?client=…`, `/calendar?client=…`, `/approvals?client=…`, `/results?client=…`,
   `/brainstorm?client=…` and back to `/brief?client=…`, and each screen shows Audit Co picked
   (the Lab's header "Audit Co · 1 campaign · 3 posts"); the same at 390 through the drawer for
   Khobz Baladi; from a campaign thread (whose address names no client) the Calendar opens on the
   thread's client; the "g then a" chord carries it too; from the Command Center (every client)
   the pills stay bare, so "All clients" stays a choice. `lib/current-client.ts` reads the client
   from the address, a client's own page, or the open thread. `b5078e8`; `nav.test.ts` (navHref
   per screen), `client-param.test.ts`.
2. **One parameter name** (X-5): every screen reads `?client=` first and the older `?clientId=` as
   an alias (`lib/client-param.ts`), and the Brief, the Lab and every link into them write
   `?client=`. Approvals, the last screen still writing `?clientId=` when its own filter changed,
   writes `?client=` too, and its description names the picked client ("for Audit Co") instead of
   "across all clients". `b5078e8`, `27049c1` (the Brainstorm hand-off test), `2ea0fc1` and the
   `phase4` e2e expectation in the commit after it.
3. **Admin → Users scrolled the page sideways** (X-2): below 640 px both tables stack as cards with
   a label per value; at 390 the page no longer scrolls sideways. `16056d0`.
4. **Tab rows cut with no sign** (X-3, S5-5): a row that scrolls fades at its cut edge and brings
   the active tab into view; Developer "Updates" and the client page's "Connections" are fully
   visible at 390 with the fade on the hidden side (`c-tabs-390-client`). `16056d0`.
5. **Two status vocabularies** (X-4): the publish line, calendar chips and event dialog said
   "SCHEDULED", "LIVE", "PLANNED", "DRY RUN" beside sentence-case pills. They now say Not
   scheduled, Planned, Scheduled, Queued, Publishing, Live, Failed, Cancelled and "Dry run"
   ("Dry" on a chip); a card reads "Instagram · Live · Dry run · View live post" beside "Results
   in" (`c-x4-card-1280`). `9eb141e`; `publishing.test.ts`, `calendar-model.test.ts`, and the
   `phase4`/`phase5` e2e expectations.
6. **Page titles** (X-6): a thread's tab reads "Sourdough Loaf Push · ENMO OS", a client's "Audit
   Co · ENMO OS", and the Admin item opens a page titled "Admin". `16056d0`.
7. **One wording per alert** (X-7): the bell and the Alerts panel share one label and colour per
   kind ("Beating its usual" in both). `eb05e4c`.
8. **Tap targets at 390** (X-8): client-row shortcuts 36 px tall (43×36, 37×36, 68×36), the
   dialog close button 36×36, carousel slide dots 28×36 in the drawer. "Open the thread" in the
   client answers is 36 px tall by its class but could not be opened on screen by the script.
   `16056d0`, `682d8ef`.
9. **Quiet state changes** (X-9): see Stage 5, item 6; the review-link toasts are Stage 3's
   (`5d5a8e8`), and "Report link made for …" was seen.
10. **Appearance** (X-10): `docs/DESIGN.md` says light is the default, dark is a per-browser
    choice, and the system's dark mode is not followed on purpose. No behaviour change. `16056d0`.

Checks for stage 5 and cross-cutting: `p2-verify types` before each commit (lint and typecheck
16/16 each time); the touched web unit suites, `results-model.test.ts` (API unit) and the API
integration files `dashboard` (18) and `reports` (24) pass on this review's own test database.
`p2-verify unit` on `682d8ef`: lint and typecheck 16/16; shared 468, agents 272, db 48,
providers 328 (7 skipped), web 630, API unit 715, all passing (the hand-off failure the stage 3-4
run saw is fixed in `27049c1`). The e2e suite and the production build were not run by this
writer.

## Validation on the final head

### Fixes after the independent review

An agent that wrote none of this code reviewed `9d24dd5..2ea0fc1` (one high, two medium, eight
low findings), and the CI mirror on `2ea0fc1` failed four API test files and one shared test.
Each fix below has a test that failed without it.

- **H1, an edit to a scheduled imported post went out unapproved.** Imported posts stand approved
  with no approval round, and the publish guard let a post with no round through, so an edit (or a
  new Vault take) after scheduling was published with nobody approving it. Scheduling such a post
  now records the scheduler's approval as round 1 over what goes out (their decision, linked to
  the schedule's audit row); every later edit, take or re-cut reopens approval and takes it off the
  calendar like any approved post. A later platform of the same post is covered by that round.
  The guard again refuses a post with no round, and also refuses a post whose own status is back
  in approval, whatever its rounds say. `237fbe3`.
- **M1, share-link tests out of date.** The label became required, so five share-link tests
  failed and two "wrong kind of link" checks passed without testing anything. Every payload now
  carries a label, the 400 cases check the per-kind target rule's own message, and the review
  links in the report and contract tests must be created (201) first. `37e1f43`.
- **The copy-edit test** expected one banned-word hit and got two: the edited caption is carried
  into the Instagram caption that followed it (`2a366b4`), and that is what goes out, so both are
  flagged. The expectation changed, not the code. `a5b7c7b`.
- **The intake "two turns at once" test** passed here and on the base commit, three runs each,
  with no code change; the intake code is untouched on this branch. Its failure ordered the
  Manager's brief before messages written earlier, which only a clock stepping back explains, and
  this WSL machine logs "Time jumped backwards" several times an hour, once minutes before the CI
  run. Left as an environment flake.
- **The banned-word cost test** took 5.3 s while the CI mirror and the site loaded the machine; it
  takes about 0.4 s idle on this head and on the base. Its 5 s bound is unchanged.
- **M2, a dismissed bell alert never came back.** Dismissals are now kept per occurrence (the
  alert's id and when it was raised), forgotten once the alert is gone, and stored per user, so an
  alert that returns is shown and counted again. Checked in the browser. `70f35d4`.
- **L1** "Sale" → "Offer" no longer turns a hand-written "Sales open Monday" into "Offers open
  Monday": only a whole main caption is carried. `b32ac78`.
- **L2** The "sent their note on" alert and thread note are written only after the client's words
  were really sent on; if that fails, the post's note says the words are still to be sent.
  **L3** A post held back at publish time raises a "Held" alert on the post, not a "Failed" one on
  its job, so the Alerts panel no longer shows both. `bfdd061`.
- **L4** The import's thread repair no longer stops on a thread the API added meanwhile.
  `509268d`.
- **L5** A stale or archived `?client=` is dropped: the navigation carries only active clients,
  and Approvals and Results drop it from the address and show every client's queue or the first
  client's results (seen in the browser before and after). `cb5ee74`.
- **L6** Not a defect: moving from a client's page to Approvals, then Calendar, then back, the tab
  title was each page's own; nothing overwrote it. No change.
- **L7** The Command Center counts a post held for its client once, as held, not also as approved
  and unscheduled. `b86ee41`.
- **L8** The alerts list reads a post's ref as text, not as a pattern. `e8fcc40`.

`p2-verify all` on `cb5ee74` passed: lint and typecheck 16/16; shared 469, agents 272, db 48,
providers 328 (7 skipped), web 638, API unit 718, API integration 1440 (1 skipped).

A second independent review of `fa6f2dc..d170f89` found H1 closed and raised the points below,
and the CI mirror on `d170f89` failed one e2e test.

- **The scheduler's approval covered edits and skipped the client's chain** (medium). An editor
  could edit an imported post's caption and a manager then schedule it, which approved the edited
  caption in the manager's name at the chain's last step, even for an "Owner sign-off, admins
  only" chain; an edit landing while the scheduling waited for the post was approved the same way
  (reproduced). Now any edit or new take of an imported post that stands approved with no round
  sends it back to approval: round 1 opens pending on the client's chain. A re-cut already held it
  for its own round, and now also takes anything still scheduled off the calendar. So the
  scheduler's approval only ever covers the post exactly as imported, and skips the chain only
  for that, by owner decision; scheduling refuses a post edited meanwhile. `30dd913`.
- **Agent-made posts** (low): scheduling one platform before the Publisher had prepared the post
  built its variant early, and the Publisher then never scheduled the other platforms. Variants
  are made by scheduling only for an imported post (all its platforms at once); a post with a
  round waits for the Publisher as before. `30dd913`.
- **Approval pass rate** (low): the scheduler's round 1 counted as a first-round pass. Rounds whose
  decision is linked to the schedule's audit row are left out of it and of the review rounds
  behind hours saved. `30dd913`.
- **An imported post live on one platform became "scored" and done**, so its other platforms
  could never be scheduled. With every platform's variant made when the post is first scheduled,
  it stays live until the rest go out or are dropped, and they can still be scheduled (tested). A
  post scheduled under the earlier versions of this branch with one variant only could still hit
  it; none exists in the local data. `30dd913`.
- **The reel revision e2e test** read the revision's tasks by creation time, which are written a
  millisecond or less apart; two of them swapped (a shared millisecond, or the clock stepping
  back). Not a regression: it fails before anything is published, and it passed 8 runs of 8. The
  next full run tripped the same way in another test of that file (LAYOUT revision; 5 of 5 on
  its own), so every task-order assertion there now reads the tasks in the order they run.
  `d9eb7c8`, `161b442`. Other e2e files still list tasks by creation time.
- **A link to a client made a moment ago lost its filter**: the clients list is cached for 30 s.
  A client missing from it is now fetched again once before it is dropped (reproduced and checked
  in the browser). `97b3f6c`.
- **Not changed**: account alerts take their time from the last token check, so a dismissal of
  one returns after the next daily check. That time also keeps a lasting account problem counted
  on the bell (alerts older than two weeks stop counting), so a fixed time would hide an expired
  account; left as is.

Checks: `p2-verify types` before each commit (lint and typecheck 16/16 each time). `p2-verify
all` on `161b442` (every fix committed): lint and typecheck 16/16; shared 469, agents 272, db 48,
providers 328 (7 skipped), web 639, API unit 718, API integration 69 files and 1447 tests (1
skipped), all passing. The browser e2e suite and the production build were not run after these
fixes.

### The final head

A third independent read of `d170f89..f9c24c2` found every path that changes what an imported post
would publish covered, the scheduling/edit race safe either way, agent-made posts scheduling and
publishing exactly as on `9d24dd5`, and no blocker. Its low points are listed under "Known limits"
below.

The browser e2e suite, run for the first time in this review on `f9c24c2`, failed two tests:

- **Client settings saved without saying so.** Saving the brand voice, visual style, banned words
  or approval chain showed no toast. The client hooks waited for the client list to refetch before
  the form's own success callback; since the navigation reads that list on every page (`b5078e8`),
  the wait was a real round trip, the saved client re-rendered first, and the form (keyed on the
  saved values) remounted and dropped its callback. The list now refreshes in the background.
  `9761024` (phase1 failed on every run before it and passes after).
- **A banned word flagged in two captions** after the main caption's edit carried into the
  Instagram caption (`2a366b4`): the spec expected one match. Expectation only. `bd99e4e`.

A full run after those two fixes failed one more test once ("a brief gets one consolidated
question…"): the client's answer was stored with an earlier time than the brief it answered, so
the Manager read it as older than its own question. The kernel log shows six "Time jumped
backwards" events in the two hours before; the same test had passed minutes earlier and passed in
the next full run. An environment flake of this WSL machine, recorded below.

Checks on `bd99e4e` (the head before this doc commit):

- CI mirror of `.github/workflows/ci.yml` (`~/bin/ci-local.sh`) on `f9c24c2`: lint and typecheck,
  format, migrate, test, build, Cloudflare build and API smoke all exit 0. Tests: shared 469,
  agents 272, motion 20, providers 328 (7 skipped), web 639, db 48, API 2165 (1 skipped; unit,
  integration and the API's own e2e).
- After the two e2e fixes (one web hook, one spec): lint and typecheck 16/16, web unit 639,
  `pnpm format:check`, `turbo run build` and the Cloudflare build pass on `bd99e4e`.
- Browser e2e (`~/bin/e2e-dir.sh`, own ports and database, `TZ=UTC`) on `bd99e4e`: 35 of 35 passed.
- GitHub Actions does not start on this repository (startup_failure since 28 September, an account
  or repository setting the owner must fix), so no check can show on the pull request yet.

The base moved while this branch was pushed: `moe/client-import` gained six commits up to `79b5121`
(Hostinger packaging and its Node proxy). No file is changed on both sides. Checks on a local merge
of the two (`c0c4bd5`, not pushed), which is what the pull request would produce:

- CI mirror: all seven steps exit 0. Tests: shared 469, agents 272, motion 20, providers 328
  (7 skipped), web 645 (the six more are the base's proxy tests), db 48, API 2165 (1 skipped).
- Browser e2e: 35 of 35 passed.
- `node scripts/hostinger-package.mjs` builds the API and the Node-target web app and stages both
  uploads; it stops at its last step because this machine has no `zip` command. Zipped another way,
  the API upload is about 2.0 MB and the web upload about 2.6 MB (limit 10 MB), with no env file and
  no `node_modules` in either.

## What remains unverified

Needs the owners' accounts, or a real failure:

- Live publishing to Meta and TikTok, OAuth, token-expiry alerts and the "several accounts
  connected, none chosen" refusal. Every publish here was a dry run.
- A FAILED publish job and its Retry and Cancel controls on screen: the dry-run publisher cannot
  fail, and the guards cancel rather than fail. They were read in the code and tested in the API,
  not seen.
- "No connected account" as a live deployment shows it (dry run reads the same either way).
- Email: none is sent by design; invite and review links are copied by hand.
- The Analyst and Copywriter on a real model (the mock LLM echoes notes; e.g. a reworked caption
  can show empty quotes where the mock deleted the banned word), and the weekly Analyst on real
  numbers.

Open owner decision:

- **S3-8, self-approval.** The person who briefs a campaign can approve its plan and sign every
  chain step of its posts; only a second signature on a two-signature step must come from someone
  else. Not enforced, by decision (see Stage 3).

Known limits (low, from the third read and the runs):

- Imported posts skip the client's approval chain only as they were delivered; whoever schedules
  one is recorded as approving it, and that round is left out of the approval pass rate. Imported
  posts still lower the pass rate slightly, since their first real review is round 2.
- An imported post with a platform the team never schedules (for example one with no account) stays
  "Live" for its other platforms; only the calendar's planned slots show the gap.
- Re-running the client import on an already scheduled post can swap its media take; nothing
  unapproved goes out (the guard compares the approved content and reopens approval at the slot),
  but the change surfaces only at the slot. Re-run the import only on posts not yet scheduled.
- After a client hold is released, the Publisher's re-drive may schedule every platform of an
  imported post itself (as dry runs where there is no account).
- The race test between scheduling and an edit gives up waiting after 3 seconds, and the case where
  the scheduling wins is not tested on its own.
- Bell dismissals are per browser and per user; account alerts take their time from the last token
  check, so a dismissed account alert returns after the next check.
- Several API and e2e tests still order a post's tasks by creation time; on a machine whose clock
  steps back (this WSL one does) they, and the intake's "newest turn wins" rule, can misread order.
  Production hosts with a steady clock are not expected to see it; worth a look if one does.
- Posts scheduled under the earlier commits of this branch (`44b537b`..`d170f89`) with one variant
  could hit a permanent "try again" for their other platforms. None exists outside this machine's
  test data, and the branch was never deployed.
