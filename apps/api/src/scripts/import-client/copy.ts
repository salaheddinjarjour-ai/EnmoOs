import {
  COPY_SHAPE_BY_POST_TYPE,
  type CopywriterOutput,
  type Platform,
  type PostType,
} from "@enmo/shared";

/*
 * The copy of an imported post: a delivered caption turned into the CopywriterOutput every post
 * carries (Post.copy), the way clipPostCopy does it for a clip. Pure; the importer validates the
 * result with the same rules a person's edit meets.
 */

export interface ImportedCopyInput {
  type: PostType;
  platforms: readonly Platform[];
  caption: string;
  platformCaptions?: Partial<Record<Platform, string>>;
  hashtags: readonly string[];
  cta?: string;
  altText?: string;
  hook?: string;
  onScreenText?: string;
  slides?: readonly { headline: string; body: string }[];
  /** The video's real length in seconds; required for REEL and TIKTOK. */
  durationSec?: number | null;
}

const roundCentis = (seconds: number) => Math.round(seconds * 100) / 100;

/** The caption's first non-blank line, trimmed to `max` characters. */
export function firstLine(text: string, max = 200): string {
  const line = text.split(/\r?\n/u).find((candidate) => candidate.trim() !== "") ?? "";
  return Array.from(line.trim()).slice(0, max).join("");
}

/** The caption's last non-blank line: where a call to action usually is. */
export function lastLine(text: string, max = 200): string {
  const lines = text.split(/\r?\n/u).filter((candidate) => candidate.trim() !== "");
  return Array.from((lines.at(-1) ?? "").trim())
    .slice(0, max)
    .join("");
}

/** The hook of a post: the one given, else the caption's opening line. */
export function hookOf(input: Pick<ImportedCopyInput, "hook" | "caption">): string {
  return input.hook?.trim() || firstLine(input.caption);
}

export function importedPostCopy(input: ImportedCopyInput): CopywriterOutput {
  const shape = COPY_SHAPE_BY_POST_TYPE[input.type];
  const hook = hookOf(input);
  const base = {
    caption: input.caption,
    hashtags: [...input.hashtags],
    cta: input.cta?.trim() || lastLine(input.caption),
    altText: input.altText?.trim() || hook,
    platformCaptions: [...new Set(input.platforms)].map((platform) => ({
      platform,
      caption: input.platformCaptions?.[platform] ?? input.caption,
    })),
  };

  if (shape === "script") {
    if (input.durationSec == null || !(input.durationSec > 0)) {
      throw new Error("A video post needs the video's length to build its script");
    }
    const total = Math.max(roundCentis(input.durationSec), 0.01);
    return {
      ...base,
      script: {
        totalDurationSec: total,
        hookTimestampSec: 0,
        hookText: hook,
        scenes: [
          {
            index: 0,
            startSec: 0,
            durationSec: total,
            voiceover: hook,
            overlayText: "",
            visualNote: "The finished video, imported as delivered.",
          },
        ],
      },
      slides: null,
      onScreenText: null,
    };
  }
  if (shape === "slides") {
    return {
      ...base,
      script: null,
      slides: (input.slides ?? []).map((slide, index) => ({
        index,
        headline: slide.headline,
        body: slide.body,
      })),
      onScreenText: null,
    };
  }
  return {
    ...base,
    script: null,
    slides: null,
    onScreenText: input.onScreenText?.trim() || hook,
  };
}
