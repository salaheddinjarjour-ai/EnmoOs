# EnmoOS roadmap, October 2026: the workspace the owners asked for

Written 2026-10-28 from the owner's brief, after layers 1–3 (the render worker, the Lab Studio and the
motion Designer) were built. Each item has the scope we are building to, what already exists, and the
acceptance criteria a pull request must meet. Item 3 is the frame the others sit in; item 4 is a rule every
screen follows rather than a separate build.

## Order and parallel work

| #   | Item                            | Risk     | Starts from                 | Can run alongside   |
| --- | ------------------------------- | -------- | --------------------------- | ------------------- |
| 5   | Agent connection map            | Low      | the trunk                   | 2, 6                |
| 6   | Uploadable skills and knowledge | Standard | the trunk                   | 2, 5                |
| 2   | Client onboarding agent         | Standard | the trunk                   | 5, 6                |
| 1   | The editor in ENMO Lab          | Standard | the release with layers 2+3 | 2, 5, 6 (own files) |
| 4   | Less text                       | Low      | after 1, 5, 6 land          | —                   |

File ownership, so sessions never touch the same files: 1 owns `apps/web/src/components/studio/**`, the
composition-spec helpers in `packages/motion` and `packages/shared`, and the API route that saves a spec;
2 owns the onboarding action in `packages/agents`, its API routes and `apps/web/src/components/clients/**`;
5 owns `apps/web/src/components/team/map/**` and one activity endpoint; 6 owns the skills table and routes,
`packages/agents/src/prompts/skills.ts` and `apps/web/src/components/team/teach/**`. 5 and 6 both add an
entry to the Team screen: one line each, resolved at merge.

## 1. A fully functional editor in ENMO Lab

**Goal.** Open any generated deliverable in the Studio and change everything about it — words, visuals,
layout, scenes and timing — then save, re-render in place and export the new version, without an agent
call unless the user asks for one.

**Exists.** The Studio (`/lab/studio/<postId>`) with the Changes, Edit, Shot and Versions panels; the
`CompositionSpec` the Visual Director designs (every choice an enum the engine implements, validated against
the copy) stored on the platform variant; `EnmoDesigned`, which renders the spec in the API and plays the
same props in the web Player; Regenerate for a shot; the Download menu; re-cut of a variant when its design
changes.

**Build.** A Design panel and a timeline under the canvas:

- Scenes: order, start and duration on a timeline strip (drag the cut points); the Player previews the edit
  live before any render.
- Text: each scene's caption words and the end card's lines, edited in place on the canvas; the validator's
  rule that captions are runs of the scene's words is kept by editing the copy's scene text together.
- Layout and style: caption placement, size and emphasis, cutaway type, transitions, brand scenes, music bed
  and the hit timing — every enum in the spec, as pickers with previews.
- Visuals: for a scene or image slot, pick another take, upload a replacement, or ask for a regenerate (the
  existing flow).
- Image posts and carousels: template, text blocks, slide order and per-slide image slot.
- Save writes the spec through the validator (errors shown on the field, nothing saved on failure), re-cuts
  the variant in place, and adds a Versions entry; a previous version can be restored; Export downloads the
  updated render per platform.

**Acceptance.**

- [x] Every field of the `CompositionSpec` is editable in the Studio; an invalid spec is refused with the
      validator's message and nothing is saved. (Design panel; `phase7.studio-cut` "refuses a spec",
      422 with the rule at its field's path, humanEditCount and the spec unchanged.)
- [x] Scene timing and caption text are edited from the canvas and timeline, with a live preview before the
      render. (The Player plays the unsaved spec; the timeline's cut points and length control;
      caption lines over the canvas.)
- [x] Save re-renders the platform cut in place, shows in Versions, and a previous version restores.
      (`PUT /posts/:id/cut`, `POST /posts/:id/cut/restore`; frames cut again with no task, the video
      assembled from the new design, round N+1 opened; versions on `PostVariant.overlay.history`.)
- [x] Works for a reel, an image post and a carousel; export per platform from Download. (Layout
      panel: template, words, crop, source take, slide order; `phase7.studio-cut` "lays a carousel's
      frames out again"; Download lists each platform's new video, poster and frames.)
- [x] One Playwright test edits a caption and a scene length on a mock-rendered reel and sees the new cut.
      (`apps/web/e2e/phase7.studio-editor.spec.ts`, which also restores the team's version.)

## 2. An agent for client onboarding and importing

**Goal.** Adding or importing a client fills its profile from what the client gave us — files, decks,
spreadsheets, videos, a website — and the agent asks only the questions the material cannot answer.

**Exists.** The discovery questionnaire (CSV import keeps every answer on the client and drafts a profile),
the brand-kit read from a website, the Footage shelf (PDF, images, video; transcripts through the
transcription provider), the import-client script with manifests for past deliveries, and the client
profile fields (voice, banned words, visual style, approval chain, platforms, time zone).

**Build.** An onboarding action, run when a client is created and whenever files land on a new client's
shelf:

- Reads the website and every shelf file (PDF, DOCX, PPTX, XLSX/CSV as text; images through vision; videos
  through transcripts) and extracts the business, products and services, audience, goals, tone and voice,
  banned words, colours, fonts and logo, content themes and competitors.
- Proposes the profile: each field with its source (file and page, or URL) for the PM to accept or edit
  before any other agent uses it; never overwrites a PM's edit (the import script's rule).
- Asks at most five focused questions, in one message in the client's thread, for the gaps; answers fill
  the fields.
- A mock fixture so the e2e runs without keys.

**Acceptance.**

- [ ] A client created with a URL and three files has a proposed profile within minutes, every field tagged
      with its source, accepted or edited by the PM before use.
- [ ] Gaps become one message with at most five questions; the answers fill the profile.
- [ ] PDF, DOCX, PPTX, XLSX/CSV, images, videos and a URL are all read; unreadable files are listed, not
      silently skipped.
- [ ] Adding files later proposes updates and never changes a field the PM edited.
- [ ] Client material stays in the private bucket; nothing from it reaches another client.

## 3. One creative and marketing workspace (the frame)

**Goal.** Command is where the user talks to the brief, develops ideas, creates videos, animations, posts
and carousels, plans campaigns, publishes and schedules, monitors and tracks. ENMO Lab is where every
generated asset is reviewed and edited, with full control.

**Exists.** The conversational brief, brainstorming, posts, reels, carousels and stories, the campaign plan
and calendar, approvals, scheduling and publishing (dry-run on live until the owners connect the platform
accounts), results, alerts, and the Lab's Deliverables and Studio.

**Build.** No separate build: items 1, 4, 5 and 6 land inside Command and the Lab. Real publishing needs the
owners' Meta and TikTok accounts connected in Integrations.

**Acceptance.** One Playwright run walks brief → plan → drafts → render → edit in the Studio → approve →
schedule → results in mock mode without leaving Command and the Lab.

## 4. A simple interface with less text

**Rule.** Coordination happens in the background; the screen shows one line of status and the next action,
and details open on request.

- The thread shows decisions and deliverables; agent progress is one compact row per step (the folded
  updates from the Studio release, extended to every agent line).
- A card carries at most three lines of text; an empty state is one sentence; a page has at most one
  explanatory paragraph.
- Every new screen in items 1, 2, 5 and 6 follows this from the start; the existing screens get one pass
  after those land, reviewed by the owner on screenshots.

## 5. An interactive agent connection map

**Goal.** A fun, optional screen that shows how the agents work together, which are active right now, and
how tasks move between them — from real activity, never a drawing.

**Exists.** `AGENT_PROFILES` (eight agents, their steps and actions), the agent tasks and runs with status
and realtime events, the Team roster at `/team`.

**Build.** A map under the Team section: agents as nodes, handoffs as edges from the pipeline order; a node
pulses while one of its tasks runs and the edge animates when the task hands off; clicking a node opens its
live tasks and expertise; a filter by client or campaign; a replay of the last brief's run. Reduced motion
respected. One summary endpoint for current activity, no new tables.

**Acceptance.**

- [ ] The eight agents and their real handoff edges, derived from the pipeline definition.
- [ ] Within two seconds of a task starting, its node shows active; on finish, the edge to the next agent
      animates.
- [ ] Clicking a node shows its live tasks and skills; one Playwright test sees an active node during a
      mock brief.
- [ ] Smooth on a laptop; honours `prefers-reduced-motion`.

## 6. Uploadable skills and knowledge in the Team tab

**Goal.** Teach the team from the Team tab: upload documents or paste text, and the right agents gain or
update skills, with a short summary of what changed.

**Exists.** The house skills in `packages/shared/src/agent-skills.ts`, rendered into every prompt with a
fingerprint that versions each run; the Team screen that shows them; the knowledge layer under
`docs/knowledge/` (sources and constraints). Client-specific knowledge already lives on the client.

**Build.**

- A skills table (agent, title, body, source upload, status, version, who added it) merged over the static
  notes when prompts are built; the fingerprint keeps versioning runs.
- "Teach the team" in the Team tab: drop files (PDF, DOCX, MD, TXT) or paste text. A triage action reads
  the material, compares it with each agent's current skills and proposes, per agent: add a skill, update
  one (shown as a diff) or ignore. Material about one client is routed to that client's skill file instead
  and the summary says so.
- Auto-assign, on by default: the proposals apply at once and a summary lists which agents got what, with
  undo of the whole upload. Manual: the user picks the agents and add-versus-update before anything changes.

**Acceptance.**

- [ ] An upload in the Team tab ends in a one-paragraph summary naming each agent and what was added or
      updated, visible on the agent's card.
- [ ] Auto-assign is the default; manual mode changes nothing until the user confirms.
- [ ] The next run of an affected agent carries the new note (its prompt version changes).
- [ ] Undo restores the previous notes exactly.
- [ ] Migration logged; mock fixture for the triage so the e2e runs without keys.
