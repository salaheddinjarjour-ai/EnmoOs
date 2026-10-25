import { CapabilitiesResponse } from "@enmo/shared";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

/*
 * Runtime modes from GET /v1/capabilities (which LLM, visual provider, video engine and publish
 * mode the API runs with, and whether TikTok has audited the app). Command Center's System card
 * lists them so nobody mistakes a dry run for a live post, a placeholder for a render, or a first clip
 * for the whole video, and names the engine when Remotion renders the reels. Not to be confused
 * with RBAC capabilities (useCan in lib/auth).
 */

export const RUNTIME_QUERY_KEY = ["runtime-capabilities"] as const;

export function useRuntimeCapabilities() {
  return useQuery({
    queryKey: RUNTIME_QUERY_KEY,
    queryFn: ({ signal }) => api("/capabilities", { schema: CapabilitiesResponse, signal }),
    staleTime: 5 * 60_000,
  });
}

/**
 * simulated: a stand-in for the real thing (mock agents or visuals, dry-run publishing).
 * limited:   real, but short of the full result (the first clip only; SELF_ONLY on TikTok).
 * provider:  which real service or engine does the work, so a swap is visible.
 */
export type ModeChipKind = "simulated" | "limited" | "provider";

export interface ModeChip {
  id: "llm" | "visual" | "publish" | "video" | "tiktok";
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
      label: "Test agents",
      description: "The agents give fixed test answers; Claude isn't called.",
    });
  }
  if (capabilities.visual.provider === "mock") {
    chips.push({
      id: "visual",
      kind: "simulated",
      label: "Placeholder images",
      description: "Images are placeholders, not Higgsfield renders.",
    });
  }
  if (capabilities.publish.mode === "dry-run") {
    chips.push({
      id: "publish",
      kind: "simulated",
      label: "Dry run",
      description: "Nothing is posted: publishing is checked and simulated.",
    });
  }
  if (capabilities.visual.provider === "higgsfield") {
    chips.push({
      id: "visual",
      kind: "provider",
      label: "Higgsfield",
      description: "Shots are rendered by Higgsfield.",
    });
  }
  if (capabilities.videoAssembly === "remotion") {
    chips.push({
      id: "video",
      kind: "provider",
      label: "Motion · Remotion",
      description:
        "Reels are rendered by Remotion: every scene in order, with transitions, animated overlays in the brand's fonts and an end card.",
    });
  }
  if (capabilities.videoAssembly === "noop") {
    chips.push({
      id: "video",
      kind: "limited",
      label: "First clip only",
      description:
        "This server has no video engine (FFMPEG_PATH or VIDEO_ASSEMBLER=remotion), so a video goes out as its first scene only, and its text overlays only show in previews.",
    });
  }
  if (!capabilities.tiktok.audited) {
    chips.push({
      id: "tiktok",
      kind: "limited",
      label: "TikTok private",
      description:
        "TikTok hasn't approved the app yet (TIKTOK_APP_AUDITED), so TikTok posts are visible to the account only.",
    });
  }
  return chips;
}

/**
 * The one badge narrow screens show in place of the chips: "Simulated" while anything is, else
 * "Limited" while anything falls short, else none (a provider name alone needs no warning).
 */
export function modeSummary(chips: readonly ModeChip[]): "Simulated" | "Limited" | null {
  if (chips.some((chip) => chip.kind === "simulated")) return "Simulated";
  if (chips.some((chip) => chip.kind === "limited")) return "Limited";
  return null;
}
