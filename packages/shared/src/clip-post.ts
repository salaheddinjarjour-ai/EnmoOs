import { PLATFORM_LABEL, type CampaignStatus, type Platform } from "./enums";
import { COPY_LIMITS, type CopywriterOutput } from "./contracts/copywriter";
import { PLATFORM_LIMITS } from "./platform-rules";

/*
 * A finished clip becomes a post (Phase 2, unit G). The post is an ordinary REEL: it opens an
 * approval round like any other, waits for the client when the client requires it, is scheduled
 * and published by the Publisher. These are the few facts that make one different, shared by the
 * API (which creates it) and the web (which asks for it).
 */

/** Asset.provider of the clip's copy in the public asset space: a cut recording, not a render. */
export const CLIP_ASSET_PROVIDER = "clip";

/** Asset.shotId of that copy: it fills the one scene of the post's script. */
export const CLIP_SHOT_ID = "clip";

/**
 * The campaigns a clip may become a post in: those whose plan is approved, so the posts they hold
 * are numbered and in production. A campaign still being briefed or planned would number its posts
 * (p1, p2, …) when the plan is approved, and an archived one takes nothing more.
 */
export const CLIP_POST_CAMPAIGN_STATUSES: readonly CampaignStatus[] = ["PRODUCING", "ACTIVE"];

export function campaignTakesClipPost(status: CampaignStatus): boolean {
  return CLIP_POST_CAMPAIGN_STATUSES.includes(status);
}

/** The call to action of a clip post: the caption carries the real one, the contract needs a line. */
export const CLIP_POST_CTA = "Watch the clip";

/** What reviewers read next to the post: no agent has looked at it. */
export const CLIP_POST_REVIEW_NOTE =
  "Made by hand from a clip of the client's footage. No agent wrote or checked it: the video is the finished clip as it was cut, and the caption is a teammate's.";

/** What the approval screen says in place of "Request changes" on such a post. */
export const CLIP_POST_CHANGES_NOTE =
  "No agent can rewrite a post made from a clip. To change it, edit the caption yourself: saving the edit sends the post back to approval.";

export interface ClipPostCopyInput {
  caption: string;
  platforms: readonly Platform[];
  /** The line the clip opens on (ClipCandidate.hook). */
  hook: string;
  title: string;
  /** The rendered clip's real length. */
  durationSec: number;
}

const roundCentis = (seconds: number) => Math.round(seconds * 100) / 100;

/**
 * The copy of a clip post: the caption the teammate wrote on every platform, and a script of one
 * scene, as long as the clip, whose words are the clip's opening line. That is what the Copywriter
 * contract asks of a reel, so the post can be edited, approved and published like any other.
 */
export function clipPostCopy(input: ClipPostCopyInput): CopywriterOutput {
  const total = Math.max(roundCentis(input.durationSec), 0.01);
  const line = input.hook.trim() || input.title.trim() || "Short clip";
  return {
    caption: input.caption,
    hashtags: [],
    cta: CLIP_POST_CTA,
    altText: `Short video: ${input.title.trim() || line}`,
    platformCaptions: input.platforms.map((platform) => ({ platform, caption: input.caption })),
    script: {
      totalDurationSec: total,
      hookTimestampSec: 0,
      hookText: line,
      scenes: [
        {
          index: 0,
          startSec: 0,
          durationSec: total,
          voiceover: line,
          overlayText: "",
          visualNote: "The finished clip, as it was cut from the recording.",
        },
      ],
    },
    slides: null,
    onScreenText: null,
  };
}

/** How long a platform's reels may be, e.g. "3 to 90 seconds". */
function lengthRange(platform: Platform): string {
  const { videoMinSec, videoMaxSec } = PLATFORM_LIMITS[platform];
  return `${videoMinSec} to ${videoMaxSec} seconds`;
}

/**
 * The first platform that won't take a video of this length, said in a sentence; null when every
 * one does. The script itself is held to the Copywriter's own ceiling.
 */
export function clipLengthProblem(
  platforms: readonly Platform[],
  durationSec: number,
): string | null {
  if (durationSec > COPY_LIMITS.scriptMaxSec) {
    return `A post's video can run at most ${COPY_LIMITS.scriptMaxSec} seconds; this clip runs ${Math.round(durationSec)}.`;
  }
  for (const platform of platforms) {
    const { videoMinSec, videoMaxSec } = PLATFORM_LIMITS[platform];
    if (durationSec < videoMinSec || durationSec > videoMaxSec) {
      return `${PLATFORM_LABEL[platform]} takes videos of ${lengthRange(platform)}; this clip runs ${Math.round(durationSec * 10) / 10} seconds.`;
    }
  }
  return null;
}
