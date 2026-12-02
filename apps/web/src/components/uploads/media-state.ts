import { t } from "@/i18n";

/*
 * What a video or audio player says to the person while a private file starts: nothing until they
 * press play, a loading note while it starts, buffers or seeks, and a plain sentence when the file
 * can't be read (it was removed, or the server can't reach it). The file comes from the API, so a
 * failure is a 404 or a 5xx on the element's own request; the browser reports it as an `error`.
 */

export type MediaPhase = "idle" | "loading" | "ready" | "failed";

export type MediaEvent =
  "play" | "waiting" | "seeking" | "canplay" | "playing" | "seeked" | "pause" | "error";

/** Where the player goes on a media event. A failed player stays failed until it is retried. */
export function nextMediaPhase(phase: MediaPhase, event: MediaEvent): MediaPhase {
  if (event === "error") return "failed";
  if (phase === "failed") return "failed";
  switch (event) {
    case "play":
    case "waiting":
    case "seeking":
      return "loading";
    case "canplay":
    case "playing":
    case "seeked":
    case "pause":
      return "ready";
  }
}

/** Where a player starts: loading when it plays by itself, quiet otherwise. */
export function initialMediaPhase(autoPlay: boolean): MediaPhase {
  return autoPlay ? "loading" : "idle";
}

export type MediaNoun = "recording" | "clip";

/** The sentence shown in place of a player whose file can't be read. */
export function mediaUnavailableMessage(noun: MediaNoun): string {
  return noun === "clip"
    ? t("This clip can't be opened. It may have been removed.")
    : t("This recording can't be opened. It may have been removed.");
}

export function mediaLoadingMessage(noun: MediaNoun): string {
  return noun === "clip" ? t("Loading the clip…") : t("Loading the recording…");
}
