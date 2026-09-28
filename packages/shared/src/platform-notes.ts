import { z } from "zod";
import { Platform } from "./enums";
import { deepFreeze } from "./internal";

/*
 * Platform notes (DESIGN §A "platform-notes"): what each platform's feed currently rewards, as the
 * Strategist reads it next to the client's own learnings. Durable craft heuristics rather than
 * weekly trends; the client's LearningLog is what adapts to its own audience. Re-read on every
 * platform-rules review.
 */

export const PlatformNote = z.object({
  platform: Platform,
  notes: z.array(z.string()),
});
export type PlatformNote = z.infer<typeof PlatformNote>;

export const PLATFORM_NOTES: Readonly<Record<Platform, readonly string[]>> = deepFreeze({
  INSTAGRAM: [
    "Reels reach non-followers; the first second decides whether the viewer stays, so open on motion or the product, not a logo.",
    "Carousels earn saves and shares: a strong first slide that promises something, then pay it off slide by slide.",
    "Captions are cut at about 125 characters: the hook goes in the first line.",
    "Stories are for the people who already follow: behind-the-scenes, polls and timely nudges.",
  ],
  FACEBOOK: [
    "The audience skews older and reads more: clear value and a direct call to action beat trend formats.",
    "Reels travel further than static posts; square and 4:5 stills hold well in the feed.",
    "Posts that invite a reply or a share with someone specific get distribution.",
  ],
  TIKTOK: [
    "The hook has to land almost at once; native, lo-fi energy outperforms polished ads.",
    "Show a person, a process or a reveal; text on screen carries the story with the sound off.",
    "Photo mode carousels work for step-by-step and lists.",
    "Keep it one idea per video; loops and payoffs at the end lift watch time.",
  ],
});

/** The notes for a brief's platforms, in the given order (each platform once). */
export function platformNotesFor(platforms: readonly Platform[]): PlatformNote[] {
  return [...new Set(platforms)].map((platform) => ({
    platform,
    notes: [...PLATFORM_NOTES[platform]],
  }));
}
