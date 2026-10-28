# ADR-0005: The composition spec: the Designer composes a reel's motion, the engine renders it

**Status:** Proposed
**Date:** 2026-10-28
**Deciders:** Project owner (accepts). Drafted by Claude on branch `moe/motion-design` (layer 3 of
the video work; merges after `moe/render-worker` and `moe/lab-studio`).

## Context

- A brief for a short Instagram video ends, today, in the `EnmoReel` template: every scene's take
  with a slow push, a crossfade, one overlay in one of three styles, and an end card. The owner
  judges output against two hand-made pieces, the ENMO V5 intro reel and the Barada Pack PET video:
  kinetic Arabic captions with kashida, one idea per card, the emphasis word in green or red, hand
  drawn strokes, B-roll under the words, sharp punch-ins, music back-timed so its hit lands on the
  end card, mixed to -14 LUFS, every frame modest. The template cannot reach that bar however good
  the takes are, because nobody decides the motion: the template fills itself.
- The engine for that standard already exists in `packages/motion/src/talking-head/` (captions,
  kinetic cards, typing, cutaways, strokes, brand scenes), driven by a props file a person wrote by
  hand for the Barada video. No agent drives it, and its props name files in a public folder, not
  the takes a post has.
- Everything an agent decides in EnmoOS is a JSON contract: a definition, a frozen prompt, a
  validator with business rules, a MockLlm fixture, and a review before a person sees it (DESIGN
  §C). The Visual Director's takes are reviewed from an image and regenerated at most
  `MAX_VISUAL_REGENERATIONS` times. A composition needs the same treatment or it is prompt prose.
- The Studio (layer 2) opens a post on a canvas that plays the reel live with `@remotion/player`
  from the same props the API renders, so whatever the design is, the Player must play it too.
- `AgentName` is a database enum used in exhaustive maps across the API and the web. A new agent is
  a migration plus every map. `PostVariant.overlay` is a loose JSON object the API already reads
  through `PostVariantOverlay`, which lets unknown keys through.

## Decision

### 1. The Designer is an action of the Visual Director, not a new agent

`VISUAL_DIRECTOR.design` composes; `VISUAL_DIRECTOR.designReview` judges the composition from a
contact sheet. The Visual Director already plans the shots and judges every take, so the motion of
those takes is its craft, and the Team screen shows the two actions under it. No `AgentName`
value, no migration.

### 2. The design is a spec the engine implements, never free-form motion

`CompositionSpec` (`packages/shared/src/contracts/designer.ts`) is the whole design: per script
scene a treatment (hold, push, pull, drift), a cut-in from a fixed list (cut, punch, fade, slide
up, whip left or right), up to three caption cards (one or two lines, letter-by-letter typing or a
whole-line rise, placement, a stroke, a punch-in, a plate), optional emphasis per line (key, kashida
stretch, icon, strike, pop, in the brand accent or the alert red), an optional data cutaway (stats
or chips); then the music bed and the end card. Every choice is an enum with exactly one
implementation in `packages/motion/src/designed/DesignedReel.tsx`. Nothing in the spec is nullable,
so the structured-output format stays far inside the Messages API's limit on union-typed
parameters (the test `unionParameterCount` holds every agent under 16).

A spec is data, so it is stored, diffed, re-rendered and reviewed. The same spec renders on the API
(RemotionAssembler, `EnmoDesigned`) and plays in the Studio (`@remotion/player`), from
`toDesignedProps` in `@enmo/motion/props`, which is pure.

### 3. The words are the copy's

A card's line must be a run of its scene's voiceover or overlay text (or the post's hook or call to
action); a cutaway's title, labels and values must come from the copy too; the end card's contact
must be "" unless the copy carries one. The validator enforces it, so the Designer cannot invent a
claim, a number or a handle, and the banned-word scan it shares with the other agents covers every
caption, cutaway, end card line and note, together with ENMO's standing modest-visuals terms
(`DESIGN_MODESTY_TERMS`) and the brand's own `avoid` list. The Designer puts no new imagery on
screen: every frame is a take the Visual Director accepted, brand type, or a data scene drawn from
the copy. That is how the modest-visuals rule is a validator here and not a sentence in a prompt.

### 4. Timing rules a person would check by eye are rules the validator checks

A card starts at least `cardLeadMinSec` after its scene cuts in and ends at least `cardTailMinSec`
before the next cut or the end card, so a caption change never shares a frame with a cut. A card
stays at least `cardMinSec` plus a frame per letter, so the typing always lands. Cards never
overlap and never leave their scene. The engine places captions at `lower` (bottom edge 520 px from
the bottom of the 1920 px frame, 136 px above the platforms' caption strip) or `middle`, so the
words always end above the thumb zone.

### 5. Music is back-timed, from ENMO's own beds

Three beds (`MUSIC_BEDS`: pulse, warm, drive) are synthesised deterministically by
`packages/motion/scripts/make-music.ts`, measured to -14 LUFS (ITU-R BS.1770-4) with peaks at or
below -1 dBFS, and committed as small AAC files. Each has a loopable body, a riser bar and a hit
with a 2.6 s tail. `designedMusic` loops the body backward from the end card's first frame so the
hit lands exactly there, fades the bed in over the first frames and out to silence over the last;
the end card is longer than the tail, so the reel ends in silence. The Designer picks the bed by
mood; the engine does the arithmetic.

### 6. The pipeline step sits inside the adapt task

After the Visual Director's takes are accepted and before the Adapter cuts, the adapt task (and a
re-cut outside any plan) runs the Designer for a video post, reviews the spec from a contact sheet
of its frames (one per card, once its letters have landed, plus the settled end card; rendered by
the Remotion engine when the server has one, drawn from the spec as a placeholder otherwise), and
iterates at most `MAX_DESIGN_ITERATIONS` (2) times with the reviewer's notes, as the take loop does
with `MAX_VISUAL_REGENERATIONS`. A design still weak after that escalates the task to people, signed
by the Visual Director, like weak takes. The accepted spec is stored on each video variant's
`overlay.design` (additive JSON, no migration) with its basis, the review that accepted it and the
music bed's copy in Storage; `video.assemble` renders `EnmoDesigned` from it and records
`composition: "EnmoDesigned"` on the stored video. A change request on the post, QA's issues or a
pinned Studio note reach the adapt task as feedback and the Designer receives it verbatim with its
previous spec, as the other agents do. A variant whose design changed is cut again, so its video is
rendered again.

## Alternatives considered

- **A new `DESIGNER` agent.** Honest naming, but a database enum change and a touch on every
  exhaustive `Record<AgentName, …>` in the API and the web for a role the Visual Director already
  owns. Rejected for this layer; it can be split out later without changing the spec.
- **Free-form motion (the model writes Remotion props or code).** No validator could hold it to
  the brand or the timing rules, nothing would play in the Studio without a render, and a weak
  result could not be diffed against the last one. Rejected.
- **A separate pipeline action (`design`) in the task graph.** Cleaner in the Versions log, but a
  new `PipelineAction` touches planning, revision routing, post statuses and every pipeline test for
  a step that has no output of its own to approve. Rejected for now; the adapt task is where the
  takes are accepted and the frames are not yet cut, which is exactly where the design belongs.

## Consequences

- The Designer's output is checkable: `validateDesign` refuses invented words, a card on a cut, a
  kashida on a Latin word, a banned or immodest term. Tests assert each rule.
- The Remotion engine gains a second composition and a `renderStills` method; ffmpeg and noop
  ignore the design (`composition: null`) and the web Player plays the spec live, so a server with
  no browser still shows the design in the Studio.
- One more LLM call pair per video post (design and review) and a short stills render where an
  engine exists. The design review's image goes through `toReviewImage` like a take's.
- Open for the owner: whether the Designer should also drive Kling image-to-video per scene (the
  spec has a place for it, the `treatment` enum, but no engine yet); whether the beds should be
  replaced by licensed music once a client asks for a known track; whether `DESIGNER` becomes an
  agent of its own once the Team screen needs to show it apart.
