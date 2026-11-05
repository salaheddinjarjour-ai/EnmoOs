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
