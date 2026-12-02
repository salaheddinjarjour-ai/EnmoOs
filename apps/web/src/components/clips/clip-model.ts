import { t, tMessage } from "@/i18n";
import {
  CLIP_LIMITS,
  type ClipCandidateDto,
  type ClipListResponse,
  type ClipPickState,
} from "@enmo/shared";
import type { BadgeTone } from "@/components/ui/Badge";

/*
 * Pure logic of the clips panel (Phase 2, unit G): how a time is shown and typed, the preview's
 * address, what each clip's status says and allows, and what the last search reports. Nothing here
 * touches the browser, so it is tested on its own.
 */

/** 83_400 ms → "1:23.4"; 3_725_000 ms → "1:02:05.0". */
export function formatClipTime(ms: number): string {
  const tenths = Math.max(0, Math.round(ms / 100));
  const total = Math.floor(tenths / 10);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, "0");
  const fraction = tenths % 10;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}.${fraction}`
    : `${minutes}:${seconds}.${fraction}`;
}

/** What a person types for a time: "1:23.4", "83.4", "83" or "1:02:05"; null when it isn't one. */
export function parseClipTime(text: string): number | null {
  const parts = text.trim().replace(/,/g, ".").split(":");
  if (parts.length === 0 || parts.length > 3) return null;
  if (!parts.every((part) => /^\d+(\.\d+)?$/.test(part))) return null;
  // Only the last part may have a fraction.
  if (parts.slice(0, -1).some((part) => part.includes("."))) return null;
  const seconds = parts.reduce((total, part) => total * 60 + Number(part), 0);
  return Number.isFinite(seconds) ? Math.round(seconds * 1000) : null;
}

/** The recording's address with the media fragment that makes the browser play just this stretch. */
export function previewSrc(url: string, startMs: number, endMs: number): string {
  const base = url.split("#")[0]!;
  return `${base}#t=${(startMs / 1000).toFixed(3)},${(endMs / 1000).toFixed(3)}`;
}

/** "27 s" or "1:05": how long a clip runs. */
export function clipLength(startMs: number, endMs: number): string {
  const seconds = Math.max(0, Math.round((endMs - startMs) / 1000));
  return seconds < 60
    ? t("{seconds} s", { seconds })
    : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** "8.4 / 10". */
export function scoreLabel(score: number): string {
  return t("{score} / 10", { score: (Math.round(score * 10) / 10).toFixed(1) });
}

export function clipBadge(status: ClipCandidateDto["status"]): { label: string; tone: BadgeTone } {
  switch (status) {
    case "PROPOSED":
      return { label: t("Suggested"), tone: "muted" };
    case "SELECTED":
      return { label: t("Kept"), tone: "neutral" };
    case "RENDERING":
      return { label: t("Rendering"), tone: "warning" };
    case "READY":
      return { label: t("Ready"), tone: "positive" };
    case "FAILED":
      return { label: t("Failed##clip"), tone: "negative" };
    case "DISMISSED":
      return { label: t("Dropped"), tone: "muted" };
  }
}

/** What the team may do with a clip in this state. */
export function clipActions(status: ClipCandidateDto["status"]) {
  return {
    trim:
      status === "PROPOSED" || status === "SELECTED" || status === "READY" || status === "FAILED",
    keep: status === "PROPOSED" || status === "FAILED",
    drop: status !== "DISMISSED" && status !== "RENDERING",
    restore: status === "DISMISSED",
  };
}

/** Why a typed start and end can't be saved, in a sentence; null when they can. */
export function trimProblem(
  startMs: number | null,
  endMs: number | null,
  durationMs: number | null,
): string | null {
  if (startMs === null || endMs === null)
    return t("Type the start and end as minutes and seconds, like 1:23.4.");
  if (endMs <= startMs) return t("The clip has to end after it starts.");
  if (endMs - startMs < CLIP_LIMITS.editMinMs) {
    return t("A clip needs at least {count} seconds.", { count: CLIP_LIMITS.editMinMs / 1000 });
  }
  if (endMs - startMs > CLIP_LIMITS.editMaxMs) {
    return t("A clip can be at most {count} seconds.", { count: CLIP_LIMITS.editMaxMs / 1000 });
  }
  if (durationMs !== null && endMs > durationMs + 1000) {
    return t("The recording is {length} long.", { length: formatClipTime(durationMs) });
  }
  return null;
}

/** What the panel says about the last search; null when there is nothing to say. */
export function pickLine(pick: ClipPickState | null, clipCount: number): string | null {
  if (pick?.state === "QUEUED") return t("Waiting to look for clips…");
  if (pick?.state === "RUNNING") return t("Reading the transcript for clips…");
  if (pick?.state === "FAILED") {
    return pick.message ? tMessage(pick.message) : t("Looking for clips failed.");
  }
  if (pick?.state === "DONE" && clipCount === 0) {
    return pick.message ? tMessage(pick.message) : t("No clips found.");
  }
  return null;
}

/** Whether a list is still changing by itself: a search under way or a clip rendering. */
export function isClipListBusy(
  list: Pick<ClipListResponse, "items" | "pick"> | undefined,
): boolean {
  if (!list) return false;
  return (
    list.pick?.state === "QUEUED" ||
    list.pick?.state === "RUNNING" ||
    list.items.some((clip) => clip.status === "RENDERING")
  );
}

/** How many clips "Render" would cut. */
export function keptCount(items: readonly ClipCandidateDto[]): number {
  return items.filter((clip) => clip.status === "SELECTED").length;
}

/*
 * A clip found in a sample transcript (the stand-in's invented sentences) is cut at invented times.
 * The API keeps who wrote the transcript with each clip, so the warning stays after the recording
 * is transcribed again.
 */

/** The line a clip found in a sample transcript carries; null otherwise or when not known. */
export function sampleClipLine(clip: Pick<ClipCandidateDto, "transcriptProvider">): string | null {
  return clip.transcriptProvider === "mock"
    ? t("Found in a sample transcript, so its words and times don't match the recording.")
    : null;
}

/** The line over the clips when any of them was found in a sample transcript. */
export function sampleClipsLine(
  items: readonly Pick<ClipCandidateDto, "transcriptProvider">[],
): string | null {
  const samples = items.filter((clip) => sampleClipLine(clip) !== null).length;
  if (samples === 0) return null;
  return samples === items.length
    ? t(
        "These clips were found in a sample transcript, so their words and times don't match the recording.",
      )
    : t(
        "Some of these clips were found in a sample transcript, so their words and times don't match the recording.",
      );
}
