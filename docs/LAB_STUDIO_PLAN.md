# ENMO Lab Studio: the deliverable is what you open, review, change and approve

Status: built on branch `moe/lab-studio`, 2026-10-27. Owner's request (27 Oct): after the plan is approved,
drafts appear for each deliverable (say 2 posts and 1 video); approving them renders them client-ready; ENMO
Lab shows those 2 posts and 1 video; opening one gives a workspace "like Claude Design" where everything can be
changed directly or by telling the AI exactly what to change, and it re-renders in place.

## What the Lab showed before, and why it missed

The Lab listed **takes**: one `Asset` per shot (scene or slide), with a drawer per take. A finished reel is not a
take: the assembled MP4 lives on the `PostVariant`, approval lives on the `Post`, and the words live in
`Post.copy`. So the thing the owner wants to open, "the 5-second video", had no card anywhere in the Lab, and the
three objects it is made of were reviewed in three places (Lab, Approvals, the brief thread).

## What Claude Design does that we take, and how it fits ENMO

Claude Design (Anthropic Labs, research preview) pairs a chat with a live canvas and offers several ways to refine
one artifact: conversation, comments pinned to elements, direct text edits, generated adjustment controls,
alternatives on request, sharing with view or edit access, and export. The mapping below keeps what fits a
marketing deliverable and leaves out what belongs to a prototyping tool.

| Claude Design                                          | ENMO Lab Studio                                                                                                                                                                                                       |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chat beside a live canvas                              | Canvas: the deliverable at its platform's ratio, as large as the window allows (a reel plays, a carousel swipes, a static stands), platform pills above it. Changes panel on the right.                                |
| Comments pinned to elements, processed together        | Notes pin to a scene, a slide, the image or the caption (the places under the canvas); they queue in the Changes panel; **Send to the team** files them as one change request, so the agents revise once, not five. |
| Direct edits without a model call                      | Edit panel: the caption, each platform's caption, a scene's on-screen text and voice-over, a slide's headline and body, hashtags, CTA, alt text, saved in place (the existing copy editor).                            |
| Alternatives and "a dozen directions"                  | Shot panel: **Another take** of the picked shot (with an optional instruction) renders a new version beside the current one; the versions strip is the options row.                                                   |
| Private, view or edit access                           | **Share with the client**: the existing client review link, from the Studio header. The client's answers show in the Changes panel and the version log.                                                               |
| Export                                                 | **Download**: each platform's video and poster, its frames, the shots. The client zip with everything stays on the Lab.                                                                                               |
| (Approval is not Claude Design's concern)              | **Approve** and **Request changes** in the Studio header, the same approval round as Approvals and the thread.                                                                                                        |
| (No version history, per reviews)                      | **Versions**: the deliverable's log (each agent's step, each request and who made it, approval, live), from the rows that already exist.                                                                              |

Left out on purpose: prototypes, a design-system builder, code handoff, draw-to-annotate. A deliverable here is a
post, not a product screen. Brand colours and fonts stay on the client's brand kit.

## What was built

- **Deliverables tab** (`components/lab/DeliverablesPanel.tsx`, `DeliverableCard.tsx`): the Lab now opens on one
  card per post, newest first, with a shelf per kind (videos, carousels, posts, stories), a "Waiting on you"
  switch, the first platform's cut playing once the Adapter has cut it, the status in plain words
  (`deliverableStatus`), and Approve / Request changes on the card. Takes moved to a **Shots** tab. A link to a
  take or a shot filter still lands on Shots (`impliedTab`), so old links keep working.
- **Studio** at `/lab/studio/<postId>` (`components/studio/*`): canvas, places rail, and four panels:
  - **Changes**: pinned notes plus free text → one `REQUEST_CHANGES` decision on the open round, with the target
    (words / visuals / both) read off the pins and switchable; earlier requests and the client's answer above.
  - **Edit**: the copy editor, when the post is editable.
  - **Shot**: the picked shot's versions, the Visual Director's verdict, the prompt, and Regenerate with an
    instruction (the Lab drawer's own flow).
  - **Versions**: the log (`versionLog`), from the campaign's tasks and the post.
- **The thread ends on the deliverable**: consecutive "Copywriter ✓ 3/3 — copy drafted." lines fold into one
  update that opens on request (`groupBatchLines`), so the post's card is the last thing in view; every post card
  and the post drawer link to the Studio.
- **Intake**: a one-off (one post, or a test, sample or trial) with the client and platform known no longer stops
  to ask for dates; the Manager assumes a week from today and writes the assumption down. The local mock Manager
  does the same, and counts "one insta video" as one Reel.

## Acceptance criteria

1. ENMO Lab opens on Deliverables: one card per post of the picked client, newest first, status in plain words,
   the playable cut or the preview, Approve / Request changes when the viewer may decide. Takes are on Shots.
2. A card opens the Studio: the canvas at the platform's ratio with platform pills; a reel plays and loops.
3. Notes pin to the picked place and queue; Send to the team files them as one change request; the canvas updates
   in place as the agents work, and the Studio says who is working.
4. The Edit panel saves words directly, without any agent call, while the post is editable.
5. Another take renders a new version of the picked shot beside the current one.
6. Versions lists what happened to the deliverable, newest first.
7. Approve, Share with the client and Download sit in the header.
8. The brief thread folds status lines and ends on the post's card, with a link to the Studio.
9. A test brief with no dates locks without a question.
10. Nothing new to deploy: no migration, no dependency, no new API route.

## Limits worth knowing

- A free-text change request needs an open approval round the viewer may decide (the API has no other route into
  a revision). While the agents work, or once a post is approved, the Changes panel says so; an edit or another
  take still reopens the approval. A route for "request changes on an approved post" would be the next API change.
- Scene lengths and overlay positions are the agents' to set: the copy editor keeps timings read-only.
- The Studio shows the video the server made. On a server with no video engine it shows what the Lab shows:
  stills played as a reel in the browser (see `docs/RENDER_WORKER.md` for real renders).

## The editor (roadmap item 1, built 2026-10-29)

The Studio now changes the deliverable itself, not only the words (`docs/ROADMAP_2026-10.md` item 1):

- **Design panel** (a reel): every field of the `CompositionSpec` as a picker: the picked scene's length,
  camera treatment and cut-in, its on-screen text and voiceover, its caption cards (timing, lines, type size,
  the emphasis on a word, how a card comes in and where it sits, stroke, punch, plate), the data cutaway, the
  music bed, the end card and the notes. The rules are `@enmo/shared` design-rules, the Designer's own
  validator moved out of the agents package, so the message a field shows is the one the API would refuse
  with. A caption line typed on the canvas is carried into the scene's on-screen text, so the "runs of the
  copy" rule holds for a person's words too.
- **Timeline** under the canvas: one block per scene, its cards inside, the end card, a playhead that follows
  the Player; a click seeks, the cut point after a scene drags, the picked scene's length nudges by 0.1 s.
  The Player plays the unsaved design live (`VariantPreview live`), so the preview comes before any render.
- **Layout panel** (an image post or a carousel): a template for every frame (headline at the bottom, a
  statement in the centre, a line at the top, a clean image), the picked frame's words and where they sit,
  the crop's focus and zoom, the take it is cut from where more than one may serve, the slide's order and
  text; the canvas shows the frame laid out before the Adapter renders it.
- **Save** (`PUT /posts/:id/cut`, `services/cut.ts`): the copy, the spec and the frames in one write, no
  agent call. The copy is held to what a copy edit is held to, the spec to the composition rules, the frames
  to the Adapter contract with ENMO's modest-visuals terms over every word; nothing is stored when a rule
  breaks (422, the rule at its field's path). What changed is cut again through the Adapter's own plan
  writer: frames as the next version outside any task, the video assembled from the new design, the approval
  held while that renders and the next round opened once the cut is ready. For that, a re-cut's round now
  opens for any post no agent is still owed work on, not only one outside every plan.
- **Versions**: each save is recorded on `PostVariant.overlay.history` (the team's own cut first, so it can
  be restored too; at most 12 kept, no migration), listed in the Versions panel with the current one marked;
  **Restore** saves an earlier version again as the newest (`POST /posts/:id/cut/restore`).
- **Download** lists each platform's new video, poster and frames once the re-render lands.

Limits: a replacement visual is still a Vault regenerate (Shot panel), not an upload; a carousel slide is cut
only from its own take (the Adapter's rule), so "another take" there is a regenerate; a platform the Adapter
never cut can't be laid out from the Studio; the editor was checked on a laptop width, not a phone.

Walking a local site through in the desktop app's browser needs a sign-in without typing the seed admin's
password into a chat: a generated `apps/web/public/dev-login*.html` posts it from the web origin. It must
never be committed: `moe/secret-scan` adds the `.gitignore` rule and a scan that refuses it even when forced.

## Out of scope here (layer 3)

The agents composing the reel's motion design (kinetic type, transitions, music) instead of filling the EnmoReel
template; Kling image-to-video per scene; editable brand kits from the Studio.
