import { t } from "@/i18n";
import { CapabilitiesResponse } from "@enmo/shared";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { z } from "zod";
import { api, ApiError } from "./api";

/*
 * Runtime modes from GET /v1/capabilities (which LLM, visual provider, transcription service, video
 * engine and publish mode the API runs with, and whether TikTok has audited the app). The System
 * card lists them so nobody mistakes a dry run for a live post, a placeholder for a render, a sample
 * transcript for what was said, or a first clip for the whole video, and names the engine when
 * Remotion renders the reels. Not to be confused with RBAC capabilities (useCan in lib/auth).
 */

export const RUNTIME_QUERY_KEY = ["runtime-capabilities"] as const;

/**
 * The API answers GET /v1/capabilities from memory. Every card shares the one request (the shell
 * makes it at sign-in), so one that hangs behind the proxy would keep them all loading: it is given
 * up after this long, and then fails and is retried like a dropped connection.
 */
export const RUNTIME_TIMEOUT_MS = 10_000;

export async function fetchRuntimeCapabilities(
  signal?: AbortSignal,
  timeoutMs: number = RUNTIME_TIMEOUT_MS,
): Promise<CapabilitiesResponse> {
  // One signal for both the query's cancel and the timeout, without AbortSignal.any (Safari 17.4+).
  const controller = new AbortController();
  const cancel = () => controller.abort(signal?.reason);
  if (signal?.aborted) cancel();
  signal?.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(
    () => controller.abort(new DOMException("No answer in time", "TimeoutError")),
    timeoutMs,
  );
  try {
    return await api("/capabilities", { schema: CapabilitiesResponse, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}

export function useRuntimeCapabilities() {
  return useQuery({
    queryKey: RUNTIME_QUERY_KEY,
    queryFn: ({ signal }) => fetchRuntimeCapabilities(signal),
    staleTime: 5 * 60_000,
  });
}

/**
 * What a card reading the runtime shows. A query whose first attempt failed stays "pending" while
 * TanStack Query waits to retry it, and it holds that retry while the tab is hidden, so waiting for
 * isError left the cards as skeletons; a failed attempt whose retry is held shows as a failure
 * (with Try again). While the retry is running it is still loading, so one dropped request
 * doesn't flash an outage.
 */
export function runtimeView(
  query: Pick<UseQueryResult<unknown>, "data" | "isError" | "failureCount" | "fetchStatus">,
): "loading" | "failed" | "ready" {
  if (query.data !== undefined) return "ready";
  if (query.isError) return "failed";
  return query.failureCount > 0 && query.fetchStatus !== "fetching" ? "failed" : "loading";
}

/** Why the runtime couldn't be read, in a sentence. */
export function runtimeProblem(error: unknown): string {
  if (error instanceof z.ZodError) {
    return t(
      "The API answered in a form this version of the web app can't read. The two may be on different versions: deploy them together.",
    );
  }
  if (error instanceof ApiError && error.status === 0) return error.message;
  if (error instanceof ApiError)
    return t("The API didn't say how it runs (it answered {status}).", { status: error.status });
  return t("The API didn't say how it runs.");
}

/**
 * simulated: a stand-in for the real thing (mock agents, visuals or transcripts, dry-run publishing).
 * limited:   real, but short of the full result (the first clip only; SELF_ONLY on TikTok).
 * provider:  which real service or engine does the work, so a swap is visible.
 */
export type ModeChipKind = "simulated" | "limited" | "provider";

export interface ModeChip {
  id: "llm" | "visual" | "publish" | "transcription" | "video" | "tiktok";
  kind: ModeChipKind;
  label: string;
  description: string;
}

/** The runtime's chips, simulated modes first; none only when everything runs for real. */
export function modeChips(capabilities: CapabilitiesResponse): ModeChip[] {
  const chips: ModeChip[] = [];
  if (capabilities.llm.provider === "mock") {
    chips.push({
      id: "llm",
      kind: "simulated",
      label: t("Test agents"),
      description: "The agents give fixed test answers; Claude isn't called.",
    });
  }
  if (capabilities.visual.provider === "mock") {
    chips.push({
      id: "visual",
      kind: "simulated",
      label: t("Placeholder images"),
      description: t("Images are placeholders, not Higgsfield renders."),
    });
  }
  if (capabilities.publish.mode === "dry-run") {
    chips.push({
      id: "publish",
      kind: "simulated",
      label: t("Dry run"),
      description: t("Nothing is posted: publishing is checked and simulated."),
    });
  }
  if (capabilities.transcription?.provider === "mock") {
    chips.push({
      id: "transcription",
      kind: "simulated",
      label: t("Sample transcripts"),
      description: t(
        "No transcription service is set (TRANSCRIPTION_PROVIDER), so footage and voice notes get sample text, not what was said.",
      ),
    });
  }
  if (capabilities.visual.provider === "higgsfield") {
    chips.push({
      id: "visual",
      kind: "provider",
      label: t("Higgsfield"),
      description: t("Shots are rendered by Higgsfield."),
    });
  }
  if (capabilities.videoAssembly === "remotion") {
    chips.push({
      id: "video",
      kind: "provider",
      label: t("Motion · Remotion"),
      description: t(
        "Reels are rendered by Remotion: every scene in order, with transitions, animated overlays in the brand's fonts and an end card.",
      ),
    });
  }
  if (capabilities.videoAssembly === "noop") {
    chips.push({
      id: "video",
      kind: "limited",
      label: t("First clip only"),
      description: t(
        "This server has no video engine (FFMPEG_PATH or VIDEO_ASSEMBLER=remotion), so a video goes out as its first scene only, and its text overlays only show in previews.",
      ),
    });
  }
  if (!capabilities.tiktok.audited) {
    chips.push({
      id: "tiktok",
      kind: "limited",
      label: t("TikTok private"),
      description: t(
        "TikTok hasn't approved the app yet (TIKTOK_APP_AUDITED), so TikTok posts are visible to the account only.",
      ),
    });
  }
  return chips;
}

/**
 * The one warning that stands for the chips: "simulated" while anything is, else "limited" while
 * anything falls short, else none (a provider name alone needs no warning).
 */
export function modeSummary(chips: readonly ModeChip[]): "simulated" | "limited" | null {
  if (chips.some((chip) => chip.kind === "simulated")) return "simulated";
  if (chips.some((chip) => chip.kind === "limited")) return "limited";
  return null;
}
