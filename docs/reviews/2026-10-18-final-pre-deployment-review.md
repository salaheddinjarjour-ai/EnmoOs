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

### Stage 4: scheduling and publishing

### Stage 5: monitoring and reporting

### Cross-cutting

## Validation on the final head

## What remains unverified
