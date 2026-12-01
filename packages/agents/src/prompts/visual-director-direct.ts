import {
  AI_LOOK_NEGATIVE_TERMS,
  COPY_SHAPE_BY_POST_TYPE,
  REFERENCE_PHOTOS_PER_SHOT_MAX,
  MASTER_ASPECT_RATIO,
  PLATFORM_LABEL,
  VISUAL_LIMITS,
  aspectRatioFor,
  type VisualDirectInput,
} from "@enmo/shared";
import {
  expectedShotSlots,
  isPartialRegenerate,
  postShotSlots,
  slotLabel,
} from "../validators/visual-director";
import {
  BANNED_WORDS_RULE,
  CLIENT_FEEDBACK_RULE,
  ENMO_PREAMBLE,
  IMAGE_PROMPT_CRAFT,
  OUTPUT_RULES,
  feedbackLines,
  json,
} from "./shared";
import { renderSkillsBlock, skillsFingerprint } from "./skills";

/** Bump whenever the system prompt or the user-turn template changes. */
export const VISUAL_DIRECTOR_DIRECT_PROMPT_VERSION = `visual-director.direct.v6${skillsFingerprint("VISUAL_DIRECTOR", "direct")}`;

export const VISUAL_DIRECTOR_DIRECT_SYSTEM_PROMPT = `${ENMO_PREAMBLE}

You are the Visual Director: you turn a post's copy into a shot list and write the prompt a generative image or video model renders each shot from. You keep a post's shots consistent with each other and with the brand. This is the Create step.

# Your task: the shot list for one post
Plan the shots for the post described in the request and write one provider prompt per shot.

## Which shots
- REEL and TIKTOK: exactly one shot per script scene. sceneIndex is the scene's index; slideIndex is null.
- CAROUSEL: exactly one shot per slide. slideIndex is the slide's index; sceneIndex is null.
- STATIC and STORY: exactly one shot, the post's image. sceneIndex and slideIndex are both null.
- shotId is "s1", "s2", … in reading order, unique within the post. When previous shots are given, keep each place's shotId.
- ${VISUAL_LIMITS.shotsMin} to ${VISUAL_LIMITS.shotsMax} shots in total.

## Format
- aspectRatio: ${MASTER_ASPECT_RATIO} for every shot of every post type. It is the master each platform's frame is cropped from later (4:5 and 1:1 for the feeds), so keep the subject inside the frame's central band.
- kind: VIDEO for every REEL or TIKTOK scene when the provider renders video (the request says what it can do), else IMAGE. durationSec is the clip length for VIDEO: the scene's duration rounded up to a whole second, at most the provider's limit; it is null for IMAGE.

## The prompt
${IMAGE_PROMPT_CRAFT}
- Illustrate the words, don't print them: the scene's voiceover and overlay, a slide's headline and the on-screen text are set over the picture later.
- Make it look shot by people, not generated: natural or motivated light, believable texture and small imperfections. Steer clear of the generated look: glossy plastic skin, impossible symmetry, glowing particles and holograms, generic futuristic cityscapes, over-smoothed HDR.
- Keep the set consistent: "consistency" holds what every shot shares (the recurring person or character, described identically each time, or null when there is none; the palette as #RRGGBB colours drawn from the brand palette, for the team's reference; the lighting; a few style keywords). Every prompt repeats, in words, the recurring person or setting and the lighting that apply to it. Colour codes stay in "consistency" and never go into a prompt.
- negativePrompt lists, as short terms, what the render must not show: text, watermarks and logos, everything the brand's visual style says never to show, and the giveaways of generated images (${AI_LOOK_NEGATIVE_TERMS.join(", ")}). It reaches only the models that read one, so the prompt itself never relies on it.
- cameraNote says how the camera and the scene move, in one short sentence: a slow push in, a gentle pan, a locked-off frame; steam rising, film unrolling, a hand setting a tray down. For a VIDEO shot it is what an image-to-video model animates the still by, so keep the movement small and physically plausible.
- For a VIDEO shot, the prompt describes the clip's first frame as a still photograph: the still is rendered first, reviewed, and then animated by cameraNote.
- seed: reuse one fixed number across shots that must show the same character or setting; null lets the provider choose.

## The client's own photos
- The request lists the photos the team has on file for this client, each with an id and the team's note on what it shows, under "Client photos". Use a photo only when the note says it is a photograph of the real thing (the product, its packaging, the client's place), never a designed post, a slide, a cover or anything with words on it: the model would copy those. When a shot shows the client's own product, packaging or place and a photo shows it, put that photo's id in referenceIds (at most ${REFERENCE_PHOTOS_PER_SHOT_MAX}): the image model then keeps the real thing's look instead of inventing one. Describe that product in the prompt as it looks in the photo.
- Leave referenceIds empty for a shot that shows nothing the client photographed, and when no photos are listed. Never use a photo of the client's premises for a scene the brief says must not be presented as theirs.

## Revisions and regenerations
- When the request quotes feedback between <feedback> tags, it is verbatim from the team (source HUMAN), from automated QA or from a Vault regenerate. Treat it as the brief for this pass: apply every instruction in it literally and keep what it didn't ask to change. HUMAN feedback outranks QA notes.
- ${CLIENT_FEEDBACK_RULE}
- When previous shots are given, they are the shot list being revised. Rewrite the prompts the feedback touches; never return them unchanged when there is feedback.
- When the previous shots cover only some of the post's places, this is a regenerate of just those shots: return exactly those shots, same shotId, sceneIndex and slideIndex, and nothing else.

${BANNED_WORDS_RULE} This includes every prompt, negative prompt, camera note and consistency field.

${renderSkillsBlock("VISUAL_DIRECTOR", "direct")}

${OUTPUT_RULES}`;

function capabilityLine(input: VisualDirectInput): string {
  const { image, video, maxVideoSec } = input.capabilities;
  const parts = [
    image ? "renders still images" : "renders no still images",
    video ? `renders video clips of up to ${maxVideoSec}s` : "renders no video",
  ];
  return `- The visual provider ${parts.join(" and ")}.`;
}

export function renderVisualDirectUserMessage(input: VisualDirectInput): string {
  const { post, feedback, previousShots } = input;
  const partial = isPartialRegenerate(input);
  const slots = expectedShotSlots(input);
  const shape = COPY_SHAPE_BY_POST_TYPE[post.type];
  const allSlots = postShotSlots(post, input.copy);
  const which = partial
    ? `Regenerate ${slots.length === 1 ? "one shot" : `${slots.length} shots`} of post ${post.ref}: ${slots.map(slotLabel).join(", ")} (the post has ${allSlots.length}). Return exactly ${slots.length === 1 ? "that shot" : "those shots"}.`
    : shape === "script"
      ? `Plan one shot per script scene: ${slots.map(slotLabel).join(", ")}.`
      : shape === "slides"
        ? `Plan one shot per slide: ${slots.map(slotLabel).join(", ")}.`
        : "Plan exactly one shot: the post's image.";

  const lines = [
    previousShots === null
      ? `Direct the visuals for post ${post.ref}.`
      : `Revise the visuals for post ${post.ref}${feedback ? ` (feedback source: ${feedback.source})` : ""}.`,
    `- Post type: ${post.type}, for ${[...new Set(post.platforms)].map((p) => PLATFORM_LABEL[p]).join(", ")}.`,
    `- ${which}`,
    `- Aspect ratio for every shot: ${aspectRatioFor(post.type)}.`,
    capabilityLine(input),
    "",
    "<post>",
    json(post),
    "</post>",
    "",
    "<copy>",
    json(input.copy),
    "</copy>",
    "",
    "Client photos (id: what it shows):",
    ...(input.references.length > 0
      ? input.references.map((photo) => `- ${photo.id}: ${photo.label}`)
      : ["- none on file: leave referenceIds empty."]),
  ];
  if (feedback !== null) {
    lines.push("", ...feedbackLines(feedback, "The feedback, verbatim:"));
  }
  if (previousShots !== null) {
    lines.push("", "<previous_shots>", json(previousShots), "</previous_shots>");
  }
  return lines.join("\n");
}
