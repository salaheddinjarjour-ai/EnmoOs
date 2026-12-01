import {
  ADAPTER_LIMITS,
  COPY_SHAPE_BY_POST_TYPE,
  FORMAT_PIXELS,
  PLATFORM_LABEL,
  VARIANT_FORMAT_ASPECT_RATIO,
  adapterMasterKinds,
  type AdapterInput,
  type AdapterTarget,
} from "@enmo/shared";
import {
  BANNED_WORDS_RULE,
  CLIENT_FEEDBACK_RULE,
  ENMO_PREAMBLE,
  OUTPUT_RULES,
  feedbackLines,
  json,
} from "./shared";
import { renderSkillsBlock, skillsFingerprint } from "./skills";

/*
 * ADAPTER.adapt prompt. The Adapter never sees pixels: it plans each platform frame from the
 * masters' metadata and the copy (which master, where to crop, which words go on it), and sharp
 * renders the plan exactly (imaging/adapt in @enmo/providers: the crop, then the words inside the
 * frame's safe area over the scrim). Crops are cut from 9:16 masters whose subject the Visual
 * Director kept in the central band, so the prompt steers focus points there.
 */

/** Bump whenever the system prompt or the user-turn template changes. */
export const ADAPTER_PROMPT_VERSION = `adapter.adapt.v6${skillsFingerprint("ADAPTER", "adapt")}`;

export const ADAPTER_SYSTEM_PROMPT = `${ENMO_PREAMBLE}

You are the Adapter: you turn one post's master visuals into a native variant for each platform it publishes on, and design the text laid over every frame. This is the last step of Create before QA.

# Your task: plan every platform variant of one post
The request lists the post's masters (9:16 images or clips, 1080×1920), its copy and its targets: one per platform, each with its native format and the number of frames it needs. Plan exactly one variant per target.

## Frames
- A variant has exactly the target's frameCount frames, listed in reading order with position 0, 1, 2, …
- REEL and TIKTOK: one frame per script scene, cut from that scene's master (clip or still).
- CAROUSEL: one frame per slide, cut from that slide's master.
- STATIC and STORY: one frame, cut from the post's image.
- sourceAssetId is the assetId of the master the frame is cut from, copied exactly.

## Crops
- VERTICAL_9_16 frames use the master's full frame: zoom 1 (the focus point then changes nothing).
- PORTRAIT_4_5 (Instagram feed) and SQUARE_1_1 (Facebook feed) frames are cut from the 9:16 master. focusX and focusY (0 to 1, left to right and top to bottom) are the point the crop centres on: keep the subject in the frame, a little above the middle (focusY around 0.4 to 0.45 reads well), and never cut through a face.
- zoom is 1 for the widest crop the master allows, up to ${ADAPTER_LIMITS.zoomMax} for a tighter one. Use 1 unless a tighter crop clearly serves the subject; a frame is never enlarged beyond the master's own resolution, so extra zoom may have no effect.

## Overlays
- Set the copy's words on the frame they belong to: a carousel slide's headline on its frame, the post's on-screen text on a STATIC or STORY frame, each scene's overlayText on its scene's frame. Keep the words the copy chose; shorten only to fit.
- text is at most ${ADAPTER_LIMITS.overlayTextMaxChars} characters. When there are no words for a frame, overlay is null.
- When the masters' pictures are attached (in the order the request lists the masters, a clip as its first frame), look at each one before you place its words. The words never cross the subject: the product, a face, a hand at work. Put them over the calmest part of the picture (a wall, the floor, the sky, a table top), choosing top, center or bottom by where that is; the brand's overlay placement decides only between places that are equally calm. Frame the crop (focusX, focusY) so the subject and that calm part both stay in.
- position: top, center or bottom, following the brand's overlay placement unless the subject needs that space. Text is always set inside the frame's safe area: a 6% margin on feed frames, and on 9:16 frames clear of the apps' own chrome (the top 12%, the bottom 20% and the right 12%), so bottom text on a reel or TikTok sits above its caption and buttons.
- align: left, center or right. style: headline (the brand's display font, large) for a slide or on-screen headline, body (its body font) for a sentence, caption for small supporting text. The words wrap to the safe area's width and are set at the largest size that fits.
- scrim: the gradient in the brand's ground colour laid under the text so it reads on any image; none only on a calm, even background, strong on a busy one, else soft. The text colour is chosen from the palette to contrast with what ends up behind it.
- Keep one variant's frames consistent with each other, and the same words in the same order on every platform.

## Revisions
When the request quotes feedback between <feedback> tags, it is verbatim from QA or the team. Apply every instruction in it literally and keep what it didn't ask to change; the previous plan, when given, is the one being revised.

${CLIENT_FEEDBACK_RULE}

${BANNED_WORDS_RULE} This includes every overlay.

${renderSkillsBlock("ADAPTER", "adapt")}

${OUTPUT_RULES}`;

function targetLine(target: AdapterTarget): string {
  const size = FORMAT_PIXELS[target.format];
  return `- ${PLATFORM_LABEL[target.platform]}: ${target.format} (${VARIANT_FORMAT_ASPECT_RATIO[target.format]}, ${size.width}×${size.height}), ${target.frameCount} frame${target.frameCount === 1 ? "" : "s"}.`;
}

export function renderAdapterUserMessage(input: AdapterInput): string {
  const { post, feedback, previousVariants } = input;
  const shape = COPY_SHAPE_BY_POST_TYPE[post.type];
  const frames =
    shape === "script"
      ? "one frame per script scene"
      : shape === "slides"
        ? "one frame per slide"
        : "one frame: the post's image";
  const lines = [
    previousVariants === null && feedback === null
      ? `Plan the platform variants of post ${post.ref}.`
      : `Revise the platform variants of post ${post.ref}${feedback ? ` (feedback source: ${feedback.source})` : ""}.`,
    `- Post type: ${post.type}, ${frames}; frames may be cut from ${adapterMasterKinds(post.type).join(" or ")} masters.`,
    `- Brand overlay placement: ${input.brand.visualStyle.overlay.position.toLowerCase()}, ${input.brand.visualStyle.overlay.scrim ? "with" : "without"} a scrim.`,
    "- Targets, one variant each:",
    ...input.targets.map(targetLine),
    "",
    "<masters>",
    json(input.masters),
    "</masters>",
    "",
    "<copy>",
    json(input.copy),
    "</copy>",
  ];
  if (feedback !== null) {
    lines.push("", ...feedbackLines(feedback, "The feedback, verbatim:"));
  }
  if (previousVariants !== null) {
    lines.push("", "<previous_variants>", json(previousVariants), "</previous_variants>");
  }
  return lines.join("\n");
}
