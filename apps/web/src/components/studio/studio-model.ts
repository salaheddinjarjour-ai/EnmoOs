import { t, tMessage } from "@/i18n";
import {
  COPY_SHAPE_BY_POST_TYPE,
  type AgentName,
  type AgentTaskDto,
  type CutVersionDto,
  type FeedbackTarget,
  type PipelineAction,
  type PostDto,
} from "@enmo/shared";
import { AGENT_LABEL, PLATFORM_LABEL } from "@/i18n/shared";
import { onlyDryRun } from "@/components/post/publishing";

/*
 * The Studio's view model (docs/LAB_STUDIO_PLAN.md): the places on a deliverable a note can pin
 * to, how pinned notes and free text become one change request for the agents, what the post can
 * take right now, the deliverable's version log and its files, all from the rows that already
 * exist. Pure, so it is unit-tested.
 */

/* ── Places ─────────────────────────────────────────────────────────────────────────────────── */

/** A place on the deliverable a note can pin to, and the shot panel can show. */
export type StudioPlace =
  | { kind: "caption" }
  | { kind: "scene"; index: number }
  | { kind: "slide"; index: number }
  | { kind: "image" };

export function placeKey(place: StudioPlace): string {
  switch (place.kind) {
    case "caption":
      return "caption";
    case "image":
      return "image";
    case "scene":
      return `scene-${place.index}`;
    case "slide":
      return `slide-${place.index}`;
  }
}

export function placeLabel(place: StudioPlace): string {
  switch (place.kind) {
    case "caption":
      return t("Caption");
    case "image":
      return t("The image");
    case "scene":
      return t("Scene {index}", { index: place.index + 1 });
    case "slide":
      return t("Slide {index}", { index: place.index + 1 });
  }
}

/** The places a post has, in reading order: its scenes, its slides or its one image, then the caption. */
export function placesOf(post: Pick<PostDto, "type" | "copy">): StudioPlace[] {
  const shape = COPY_SHAPE_BY_POST_TYPE[post.type];
  const visual: StudioPlace[] =
    shape === "script" && post.copy?.script
      ? post.copy.script.scenes.map((scene) => ({ kind: "scene", index: scene.index }))
      : shape === "slides" && post.copy?.slides
        ? post.copy.slides.map((slide) => ({ kind: "slide", index: slide.index }))
        : [{ kind: "image" }];
  return [...visual, { kind: "caption" }];
}

/** The current take that fills a place: none for the caption, or while the shot isn't planned yet. */
export function takeAt<T extends { sceneIndex: number | null; slideIndex: number | null }>(
  takes: readonly T[],
  place: StudioPlace,
): T | undefined {
  switch (place.kind) {
    case "caption":
      return undefined;
    case "image":
      return takes[0];
    case "scene":
      return takes.find((take) => take.sceneIndex === place.index);
    case "slide":
      return takes.find((take) => take.slideIndex === place.index);
  }
}

/* ── Notes → one change request ─────────────────────────────────────────────────────────────── */

export interface PinnedNote {
  id: string;
  place: StudioPlace;
  text: string;
}

/**
 * What the agents receive: every note with the place it is on, one per line, then the free text.
 * The words themselves are kept as typed; only the place labels are added.
 */
export function composeFeedback(notes: readonly PinnedNote[], text: string): string {
  const pinned = notes.map((note) => `${placeLabel(note.place)}: ${note.text}`).join("\n");
  const free = text.trim().length > 0 ? text : "";
  return [pinned, free].filter((part) => part.length > 0).join("\n\n");
}

const VISUAL_PLACES: ReadonlySet<StudioPlace["kind"]> = new Set(["scene", "slide", "image"]);

/**
 * Who the request goes to, read off where the notes sit: the Visual Director for scenes, slides
 * and the image, the Copywriter for the caption, both when the notes are mixed; `fallback` when
 * there are only words with no pin.
 */
export function inferTarget(
  notes: readonly PinnedNote[],
  fallback: FeedbackTarget = "COPY",
): FeedbackTarget {
  const visual = notes.some((note) => VISUAL_PLACES.has(note.place.kind));
  const copy = notes.some((note) => note.place.kind === "caption");
  if (visual && copy) return "BOTH";
  if (visual) return "VISUAL";
  if (copy) return "COPY";
  return fallback;
}

/* ── What the post can take right now ───────────────────────────────────────────────────────── */

export type StudioMode =
  /** A round is open and the viewer may decide: notes go to the team, Approve is on the table. */
  | { kind: "review" }
  /** A round is open on someone else's step. */
  | { kind: "waiting"; on: string }
  /** The agents are at work on it. */
  | { kind: "working"; line: string }
  /** A saved cut is being rendered again (frames cut, a video assembled); the round follows. */
  | { kind: "rendering" }
  /** Approved or scheduled: an edit or another take reopens the approval. */
  | { kind: "approved" }
  /** Publishing, live or scored: read-only. */
  | { kind: "out"; notPosted: boolean }
  /** Failed, or escalated to a person. */
  | { kind: "attention"; reason: string };

type ModePost = Pick<
  PostDto,
  "id" | "status" | "currentApproval" | "failed" | "needsAttention" | "attentionReason"
> &
  Partial<Pick<PostDto, "type" | "variants" | "publishing">>;

const IN_FLIGHT: ReadonlySet<AgentTaskDto["status"]> = new Set(["QUEUED", "RUNNING", "WAITING"]);

/** What each agent is doing while its task runs: the words of the progress lines, as sentences. */
const WORKING_LINE: Readonly<Record<AgentName, string>> = {
  MANAGER: t("Manager is reviewing…"),
  STRATEGIST: t("Strategist is planning…"),
  COPYWRITER: t("Copywriter is writing…"),
  VISUAL_DIRECTOR: t("Visual Director is rendering…"),
  ADAPTER: t("Adapter is adapting…"),
  ANALYST: t("Analyst is analysing…"),
  PUBLISHER: t("Publisher is scheduling…"),
  MEDIA_BUYER: t("Media Buyer is planning the budget…"),
};

/** "Copywriter is writing…", from the post's first task in flight; a plain line without one. */
export function workingLine(postId: string, tasks: readonly AgentTaskDto[]): string {
  const task = tasks.find(
    (candidate) => candidate.postId === postId && IN_FLIGHT.has(candidate.status),
  );
  return task ? WORKING_LINE[task.agent] : t("The team is on it…");
}

/**
 * Whether the post's cut is still rendering: a frame queued or rendering, or a video variant
 * whose frames are cut but whose video isn't assembled from them yet.
 */
export function cutRendering(post: Partial<Pick<PostDto, "type" | "variants">>): boolean {
  const video = post.type !== undefined && COPY_SHAPE_BY_POST_TYPE[post.type] === "script";
  return (post.variants ?? []).some(
    (variant) =>
      variant.frames.some((frame) => frame.status === "QUEUED" || frame.status === "RENDERING") ||
      (video && variant.frames.length > 0 && variant.video === null),
  );
}

export function studioMode(post: ModePost, tasks: readonly AgentTaskDto[]): StudioMode {
  if (post.failed || post.needsAttention) {
    return {
      kind: "attention",
      reason: post.attentionReason
        ? tMessage(post.attentionReason)
        : t("Something here needs a person."),
    };
  }
  switch (post.status) {
    case "PENDING_APPROVAL": {
      const round = post.currentApproval;
      if (round?.status === "PENDING") {
        return round.canDecide
          ? { kind: "review" }
          : {
              kind: "waiting",
              on: round.stepName ? tMessage(round.stepName) : t("the next approver"),
            };
      }
      if (cutRendering(post)) return { kind: "rendering" };
      return { kind: "working", line: workingLine(post.id, tasks) };
    }
    case "APPROVED":
    case "SCHEDULED":
      return { kind: "approved" };
    case "PUBLISHING":
    case "LIVE":
    case "SCORED":
      return { kind: "out", notPosted: onlyDryRun(post.publishing ?? []) };
    case "IDEA":
    case "DRAFTING":
    case "VISUALIZING":
    case "ADAPTING":
    case "QA":
    case "CHANGES_REQUESTED":
    case "FAILED":
      return { kind: "working", line: workingLine(post.id, tasks) };
  }
}

/** Why the notes can't be sent right now, or null when they can. */
export function modeNotice(mode: StudioMode, agentsCanRevise: boolean): string | null {
  if (!agentsCanRevise) {
    return t(
      "This post was made from a clip, so no agent can revise it: edit its caption by hand.",
    );
  }
  switch (mode.kind) {
    case "review":
      return null;
    case "waiting":
      return t(
        "Waiting on {on}. You can still edit the words or ask for another take, which reopens the approval.",
        { on: mode.on },
      );
    case "working":
      return t("{line} Notes can go once it is back for review.", { line: mode.line });
    case "rendering":
      return t("Rendering the new cut. Notes can go once it is back for review.");
    case "approved":
      return t(
        "Approved. An edit, or another take of a shot, reopens the approval with your change.",
      );
    case "out":
      return mode.notPosted
        ? t(
            "This post finished a test run: nothing was posted to any account, and it can't be changed here any more.",
          )
        : t("This post has gone out, so it can't be changed here any more.");
    case "attention":
      return t("Needs a person first: {reason}", { reason: mode.reason });
  }
}

/* ── Version log ────────────────────────────────────────────────────────────────────────────── */

export interface VersionEntry {
  id: string;
  /** ISO time, for the order and the stamp. */
  at: string;
  kind: "asked" | "done" | "stuck" | "approved" | "live" | "cut";
  title: string;
  /** The request's words, or the error, when there is one. */
  detail: string | null;
  /** A recorded cut version (the Studio's editor): what Restore puts back. */
  cut?: CutVersionDto;
}

/** An agent's finished step: what it did, and for which revision when it wasn't the first time. */
function doneTitle(action: PipelineAction, agent: string, revision: number): string {
  const values = { agent, revision };
  switch (action) {
    case "strategy":
      return revision > 0
        ? t("{agent} set the angle (revision {revision})", values)
        : t("{agent} set the angle", values);
    case "write":
      return revision > 0
        ? t("{agent} wrote the copy (revision {revision})", values)
        : t("{agent} wrote the copy", values);
    case "direct":
      return revision > 0
        ? t("{agent} directed the shots (revision {revision})", values)
        : t("{agent} directed the shots", values);
    case "adapt":
      return revision > 0
        ? t("{agent} cut it for each platform (revision {revision})", values)
        : t("{agent} cut it for each platform", values);
    case "qa":
      return revision > 0
        ? t("{agent} checked it (revision {revision})", values)
        : t("{agent} checked it", values);
  }
}

type LogPost = Pick<PostDto, "id" | "approvedAt" | "liveAt"> &
  Partial<Pick<PostDto, "variants" | "publishing">>;

/** The cut's recorded versions (every variant records the same ones), newest first. */
export function cutVersionsOf(post: Partial<Pick<PostDto, "variants">>): CutVersionDto[] {
  return (post.variants ?? []).find((variant) => variant.history.length > 0)?.history ?? [];
}

function cutTitle(version: CutVersionDto): string {
  if (version.source === "agent") return t("The team's cut");
  // The label is the person's own name for it, or the API's ("Restored version 2").
  return `${version.by?.name ?? t("The team")}: ${tMessage(version.label)}`;
}

/**
 * What happened to the deliverable, newest first, from the rows that already exist: each agent
 * task that finished (or stopped), each request the team or the client made (once, however many
 * tasks carried it), and when it was approved and went live.
 */
export function versionLog(post: LogPost, tasks: readonly AgentTaskDto[]): VersionEntry[] {
  const entries: VersionEntry[] = [];
  const asked = new Set<string>();
  for (const task of tasks) {
    if (task.postId !== post.id) continue;
    const { feedback } = task;
    if (feedback && (feedback.source === "HUMAN" || feedback.source === "CLIENT")) {
      const key = feedback.decisionId ?? `${task.revision}:${feedback.verbatim}`;
      if (!asked.has(key)) {
        asked.add(key);
        entries.push({
          id: `asked-${task.id}`,
          at: task.createdAt,
          kind: "asked",
          title:
            feedback.source === "CLIENT"
              ? t("The client asked for changes")
              : t("Changes requested"),
          detail: feedback.verbatim,
        });
      }
    }
    const agent = AGENT_LABEL[task.agent];
    if (task.status === "SUCCEEDED" && task.finishedAt) {
      entries.push({
        id: `done-${task.id}`,
        at: task.finishedAt,
        kind: "done",
        title: doneTitle(task.action, agent, task.revision),
        detail: null,
      });
    } else if (task.status === "ESCALATED" || task.status === "FAILED") {
      entries.push({
        id: `stuck-${task.id}`,
        at: task.finishedAt ?? task.updatedAt,
        kind: "stuck",
        title:
          task.revision > 0
            ? t("{agent} needs a person (revision {revision})", {
                agent,
                revision: task.revision,
              })
            : t("{agent} needs a person", { agent }),
        detail: task.error ? tMessage(task.error) : null,
      });
    }
  }
  if (post.approvedAt) {
    entries.push({
      id: "approved",
      at: post.approvedAt,
      kind: "approved",
      title: t("Approved"),
      detail: null,
    });
  }
  if (post.liveAt) {
    entries.push({
      id: "live",
      at: post.liveAt,
      kind: "live",
      title: onlyDryRun(post.publishing ?? []) ? t("Test run finished, not posted") : t("Live"),
      detail: null,
    });
  }
  for (const version of cutVersionsOf(post)) {
    entries.push({
      id: `cut-${version.id}`,
      at: version.at,
      kind: "cut",
      title: cutTitle(version),
      detail: null,
      cut: version,
    });
  }
  return entries.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

/* ── Files ──────────────────────────────────────────────────────────────────────────────────── */

export interface StudioFile {
  label: string;
  url: string;
}

/** What can be saved from the deliverable: each platform's video and poster, its frames, and the shots. */
export function downloadsOf(post: Pick<PostDto, "variants" | "currentAssets">): StudioFile[] {
  const files: StudioFile[] = [];
  for (const variant of post.variants) {
    const platform = PLATFORM_LABEL[variant.platform];
    if (variant.video?.url)
      files.push({ label: t("{platform} video", { platform }), url: variant.video.url });
    if (variant.video?.posterUrl)
      files.push({ label: t("{platform} poster", { platform }), url: variant.video.posterUrl });
    const ready = variant.frames.filter((frame) => frame.status === "READY" && frame.url);
    ready.forEach((frame, index) => {
      files.push({
        label:
          ready.length === 1
            ? t("{platform} frame", { platform })
            : t("{platform} frame {index}", { platform, index: index + 1 }),
        url: frame.url!,
      });
    });
  }
  for (const take of post.currentAssets) {
    const url = take.url ?? take.posterUrl;
    if (take.status === "READY" && url) {
      files.push({
        label: take.shotId
          ? t("Shot {shotId} v{version}", { shotId: take.shotId, version: take.version })
          : t("Shot v{version}", { version: take.version }),
        url,
      });
    }
  }
  // One entry per URL: a noop video is its first clip, which is also a shot.
  const seen = new Set<string>();
  return files.filter((file) => (seen.has(file.url) ? false : (seen.add(file.url), true)));
}
