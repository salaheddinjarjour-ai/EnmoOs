import {
  COPY_LIMITS,
  COPY_SHAPE_BY_POST_TYPE,
  DESIGN_LIMITS,
  PLATFORM_LABEL,
  PLATFORM_LIMITS,
  RULE_CODE,
  cardRoomUnits,
  compileBannedWords,
  normalizeForCopy,
  platformSupportsPostType,
  publishedTextFit,
  scanForBannedWords,
  sceneMinSecForCard,
  typingUnits,
  variantTextOf,
  type AutomatedCheck,
  type BannedWordMatcher,
  type CopyRevision,
  type CopywriterInput,
  type CopywriterOutput,
  type Issue,
  type PostContext,
  type Scene,
  type Script,
  type Slide,
} from "@enmo/shared";

/*
 * Copywriter business rules (DESIGN §C), grouped by rule so the same code feeds the runner's retry
 * loop and the Manager's automated checks. Messages are written for the model to act on.
 */

export const COPY_RULES = [
  "shape",
  "script_timing",
  "slides",
  "captions",
  "platform_captions",
  "hashtags",
  "publish_limits",
  "banned_words",
] as const;
export type CopyRule = (typeof COPY_RULES)[number];

/** Ignored by the banned-word scan: enum values, not prose. */
export const COPY_BANNED_SCAN_IGNORE = ["platform"] as const;

const TOLERANCE = COPY_LIMITS.durationToleranceSec;
const HASHTAG = /^#[\p{L}\p{N}_]+$/u;

const round = (seconds: number) => Math.round(seconds * 100) / 100;

function blank(text: string): boolean {
  return text.trim().length === 0;
}

function shapeIssues(copy: CopywriterOutput, post: PostContext): Issue[] {
  const issues: Issue[] = [];
  const shape = COPY_SHAPE_BY_POST_TYPE[post.type];
  const wantNull = (field: "script" | "slides" | "onScreenText") => {
    if (copy[field] !== null) {
      issues.push({ path: field, message: `A ${post.type} post has no ${field}; set it to null.` });
    }
  };
  switch (shape) {
    case "script":
      if (copy.script === null) {
        issues.push({
          path: "script",
          message: `A ${post.type} post needs a script (scenes, hook and timings).`,
        });
      }
      wantNull("slides");
      wantNull("onScreenText");
      break;
    case "slides":
      if (copy.slides === null) {
        issues.push({
          path: "slides",
          message: `A CAROUSEL post needs ${COPY_LIMITS.slidesMin}–${COPY_LIMITS.slidesMax} slides.`,
        });
      }
      wantNull("script");
      wantNull("onScreenText");
      break;
    case "onScreenText":
      if (copy.onScreenText === null || blank(copy.onScreenText)) {
        issues.push({
          path: "onScreenText",
          message: `A ${post.type} post needs onScreenText: the words on the image.`,
        });
      }
      wantNull("script");
      wantNull("slides");
      break;
  }
  return issues;
}

/** Float slack on seconds a model or a person wrote as decimals. */
const SECONDS_EPSILON = 1e-6;

/** What one card sets of a scene's on-screen text: its first words, up to a card's worth. */
export function firstCardText(overlayText: string): string {
  return overlayText
    .split(/\s+/)
    .filter((word) => normalizeForCopy(word).length > 0)
    .slice(0, DESIGN_LIMITS.wordsPerCardMax)
    .join(" ");
}

/**
 * On-screen text has to be readable in the scene that carries it. The Designer sets it as a card
 * that starts clear of the cut, types a letter a frame, stays its floor and ends clear of the next
 * cut (DESIGN_LIMITS, design-rules). A scene shorter than the first card of its text needs can't
 * show it, so the Copywriter is told here, where a script is cheap to rewrite, how long the scene
 * must be.
 */
function overlayRoomIssue(scene: Scene, position: number): Issue | null {
  const text = firstCardText(scene.overlayText);
  if (text.length === 0) return null;
  const needed = sceneMinSecForCard(position, typingUnits(text));
  if (scene.durationSec >= needed - SECONDS_EPSILON) return null;
  const room = cardRoomUnits(position, scene.durationSec);
  const otherwise =
    room >= 1
      ? `cut its on-screen text to ${room} character${room === 1 ? "" : "s"} or fewer (spaces count)`
      : "merge it with a neighbouring scene";
  return {
    path: `script.scenes[${position}].durationSec`,
    code: RULE_CODE.copySceneTooShortForText,
    message: `Scene ${position} lasts ${scene.durationSec}s, too short for its on-screen text to be typed and read: "${text}" needs a scene of at least ${Math.ceil(needed * 100 - 1e-9) / 100}s. Make the scene that long (keep the scenes contiguous and the total right), or ${otherwise}.`,
  };
}

/**
 * The scenes too short for their on-screen text (overlayRoomIssue). It binds what the Copywriter
 * writes: a draft, and every scene a revision changes. It is not one of the COPY_RULES, so it
 * doesn't bind stored copy:
 *   - a scene a revision leaves as it was (same length, same on-screen text) keeps its timing, so
 *     reopening an older reel for its caption doesn't force its script to be rewritten;
 *   - a person's own edit (editedCopyIssues) and the Manager's automated checks don't apply it: a
 *     reel written before the rule would otherwise refuse a caption fix, or be sent back by QA
 *     after its shots are rendered.
 * Nothing breaks when a stored script has such a scene: the Designer leaves it without a card
 * (design-rules sceneHoldsACard).
 */
export function overlayRoomIssues(
  copy: Pick<CopywriterOutput, "script">,
  revision: CopyRevision | null,
): Issue[] {
  const before = revision?.previous.script?.scenes ?? [];
  return (copy.script?.scenes ?? []).flatMap((scene, position) => {
    const was = before[position];
    const unchanged =
      was !== undefined &&
      was.durationSec === scene.durationSec &&
      was.overlayText === scene.overlayText;
    const issue = unchanged ? null : overlayRoomIssue(scene, position);
    return issue ? [issue] : [];
  });
}

function scriptIssues(script: Script): Issue[] {
  const issues: Issue[] = [];
  const { scenes } = script;

  if (script.totalDurationSec > COPY_LIMITS.scriptMaxSec) {
    issues.push({
      path: "script.totalDurationSec",
      message: `The script runs ${script.totalDurationSec}s; keep it to ${COPY_LIMITS.scriptMaxSec}s or less.`,
    });
  }
  if (blank(script.hookText)) {
    issues.push({ path: "script.hookText", message: "Write the hook line the first scene lands." });
  }
  if (scenes.length > COPY_LIMITS.scenesMax) {
    issues.push({
      path: "script.scenes",
      message: `The script has ${scenes.length} scenes; use at most ${COPY_LIMITS.scenesMax} (each scene gets its own shot), merging beats that share a visual.`,
    });
  }

  let expectedStart = 0;
  let total = 0;
  scenes.forEach((scene, i) => {
    if (scene.index !== i) {
      issues.push({
        path: `script.scenes[${i}].index`,
        message: `Scene indexes run 0, 1, 2…; this one should be ${i}.`,
      });
    }
    if (Math.abs(scene.startSec - expectedStart) > TOLERANCE) {
      issues.push({
        path: `script.scenes[${i}].startSec`,
        message:
          i === 0
            ? `The first scene must start at 0s, not ${scene.startSec}s.`
            : `Scene ${i} starts at ${scene.startSec}s but scene ${i - 1} ends at ${round(expectedStart)}s; scenes must be contiguous (±${TOLERANCE}s).`,
      });
    }
    if (blank(scene.voiceover) && blank(scene.overlayText)) {
      issues.push({
        path: `script.scenes[${i}]`,
        message: "Each scene needs voiceover or overlay text.",
      });
    }
    expectedStart = scene.startSec + scene.durationSec;
    total += scene.durationSec;
  });

  if (Math.abs(total - script.totalDurationSec) > TOLERANCE) {
    issues.push({
      path: "script.totalDurationSec",
      message: `The scene durations add up to ${round(total)}s but totalDurationSec is ${script.totalDurationSec}s (±${TOLERANCE}s).`,
    });
  }

  const hookLimit = COPY_LIMITS.hookMaxSec;
  if (script.hookTimestampSec > hookLimit) {
    issues.push({
      path: "script.hookTimestampSec",
      message: `The hook lands at ${script.hookTimestampSec}s; it must land within the first ${hookLimit}s.`,
    });
  }
  const first = scenes[0];
  if (
    first &&
    (script.hookTimestampSec < first.startSec ||
      script.hookTimestampSec > first.startSec + first.durationSec)
  ) {
    issues.push({
      path: "script.hookTimestampSec",
      message: `The hook (${script.hookTimestampSec}s) must land inside the first scene (${first.startSec}s–${round(first.startSec + first.durationSec)}s).`,
    });
  }
  return issues;
}

function slideIssues(slides: readonly Slide[]): Issue[] {
  const issues: Issue[] = [];
  if (slides.length < COPY_LIMITS.slidesMin || slides.length > COPY_LIMITS.slidesMax) {
    issues.push({
      path: "slides",
      message: `A carousel has ${COPY_LIMITS.slidesMin}–${COPY_LIMITS.slidesMax} slides; this one has ${slides.length}.`,
    });
  }
  slides.forEach((slide, i) => {
    if (slide.index !== i) {
      issues.push({
        path: `slides[${i}].index`,
        message: `Slide indexes run 0, 1, 2…; this one should be ${i}.`,
      });
    }
    if (blank(slide.headline)) {
      issues.push({ path: `slides[${i}].headline`, message: "Every slide needs a headline." });
    }
  });
  return issues;
}

function captionLengthIssue(path: string, caption: string): Issue | null {
  if (blank(caption)) return { path, message: "The caption is empty." };
  if (caption.length > COPY_LIMITS.captionMaxChars) {
    return {
      path,
      message: `The caption is ${caption.length} characters; the limit is ${COPY_LIMITS.captionMaxChars}.`,
    };
  }
  return null;
}

function captionIssues(copy: CopywriterOutput): Issue[] {
  const issues: Issue[] = [];
  const captionIssue = captionLengthIssue("caption", copy.caption);
  if (captionIssue) issues.push(captionIssue);
  if (blank(copy.cta)) issues.push({ path: "cta", message: "Write the call to action." });
  if (blank(copy.altText))
    issues.push({ path: "altText", message: "Write alt text describing the visual." });
  return issues;
}

function platformCaptionIssues(copy: CopywriterOutput, post: PostContext): Issue[] {
  const issues: Issue[] = [];
  const wanted = new Set(post.platforms);
  const seen = new Set<string>();
  copy.platformCaptions.forEach((entry, i) => {
    if (!wanted.has(entry.platform)) {
      issues.push({
        path: `platformCaptions[${i}].platform`,
        message: `This post isn't going to ${PLATFORM_LABEL[entry.platform]}; write captions only for ${post.platforms.map((p) => PLATFORM_LABEL[p]).join(", ")}.`,
      });
    } else if (seen.has(entry.platform)) {
      issues.push({
        path: `platformCaptions[${i}].platform`,
        message: `There is already a ${PLATFORM_LABEL[entry.platform]} caption; write exactly one per platform.`,
      });
    }
    seen.add(entry.platform);
    const lengthIssue = captionLengthIssue(`platformCaptions[${i}].caption`, entry.caption);
    if (lengthIssue) issues.push(lengthIssue);
  });
  for (const platform of wanted) {
    if (!seen.has(platform)) {
      issues.push({
        path: "platformCaptions",
        message: `Add the ${PLATFORM_LABEL[platform]} caption: one per platform.`,
      });
    }
  }
  return issues;
}

function hashtagIssues(hashtags: readonly string[]): Issue[] {
  const issues: Issue[] = [];
  if (hashtags.length > COPY_LIMITS.hashtagsMax) {
    issues.push({
      path: "hashtags",
      message: `There are ${hashtags.length} hashtags; use at most ${COPY_LIMITS.hashtagsMax}.`,
    });
  }
  const seen = new Set<string>();
  hashtags.forEach((tag, i) => {
    if (!HASHTAG.test(tag)) {
      issues.push({
        path: `hashtags[${i}]`,
        message: `"${tag}" is not a hashtag: write "#" followed by letters, digits or underscores, with no spaces.`,
      });
    }
    const key = tag.toLowerCase();
    if (seen.has(key)) issues.push({ path: `hashtags[${i}]`, message: `${tag} is listed twice.` });
    seen.add(key);
  });
  return issues;
}

/**
 * What each platform's variant goes out with: its caption, then a blank line and the hashtags
 * (publishedCaption). That text, not the caption alone, has to fit the platform's limits
 * (PLATFORM_LIMITS: Instagram takes 2200 characters and 30 hashtags, inline ones included), or
 * the Publisher can't schedule the post once it is approved.
 */
export function publishLimitIssues(copy: CopywriterOutput, post: PostContext): Issue[] {
  const issues: Issue[] = [];
  for (const platform of new Set(post.platforms)) {
    if (!platformSupportsPostType(platform, post.type)) continue;
    const label = PLATFORM_LABEL[platform];
    const own = copy.platformCaptions.findIndex((entry) => entry.platform === platform);
    const path = own === -1 ? "caption" : `platformCaptions[${own}].caption`;
    const text = variantTextOf(copy, platform);
    const fit = publishedTextFit(platform, text.caption, text.hashtags);
    // A caption or hashtag list already over the Copywriter's own limits has its issue under
    // "captions", "platform_captions" or "hashtags"; these are about what only publishing adds.
    if (fit.length > fit.maxChars && text.caption.length <= COPY_LIMITS.captionMaxChars) {
      issues.push({
        path,
        message: `On ${label} the caption goes out with the hashtags appended after a blank line: ${fit.length} characters, and ${label} takes ${fit.maxChars}. Cut ${fit.length - fit.maxChars} characters from the caption or the hashtags.`,
      });
    }
    if (
      fit.maxHashtags !== null &&
      fit.hashtags > fit.maxHashtags &&
      text.hashtags.length <= COPY_LIMITS.hashtagsMax
    ) {
      issues.push({
        path: "hashtags",
        message: `On ${label} the caption goes out with ${fit.hashtags} hashtags (those written in the caption plus the appended ones), and ${label} takes ${fit.maxHashtags}. Drop ${fit.hashtags - fit.maxHashtags}.`,
      });
    }
  }
  return issues;
}

/** The take of a reel's first scene, as far as firstClipIssues needs it (a QaVisual). */
export interface FirstTake {
  sceneIndex: number | null;
  kind: "IMAGE" | "VIDEO";
  /** The clip's length as rendered; null for a still, or when the provider didn't say. */
  durationSec: number | null;
}

/** Where firstClipIssues reports a first take rendered too short (the Visual Director's shot). */
export const FIRST_TAKE_PATH = "shots[0].durationSec";

/**
 * Without video assembly (the NoopAssembler: no ffmpeg on the host) a reel or TikTok goes out as
 * its first scene's take alone, exactly as it was rendered, so that take has to run at least as
 * long as each of the post's platforms takes a video (PLATFORM_LIMITS videoMinSec), or the post is
 * refused at publish time, after its approval. Checked by the Manager's QA gate when the API has
 * no ffmpeg, on what goes out: the first scene's take as rendered (`takes`, the post's current
 * takes; null before any exist). A take too short needs the Visual Director to render it again
 * (FIRST_TAKE_PATH); when the script's scene 0 is too short as well (or there are no takes yet),
 * the Copywriter lengthens it first ("script.scenes[0].durationSec"), since the take follows it.
 */
export function firstClipIssues(
  copy: CopywriterOutput,
  post: PostContext,
  takes: readonly FirstTake[] | null,
): Issue[] {
  const first = copy.script?.scenes[0];
  if (!first || (post.type !== "REEL" && post.type !== "TIKTOK")) return [];
  const platforms = [...new Set(post.platforms)].filter((platform) =>
    platformSupportsPostType(platform, post.type),
  );
  const needed = Math.max(0, ...platforms.map((platform) => PLATFORM_LIMITS[platform].videoMinSec));
  const strictest = platforms
    .filter((platform) => PLATFORM_LIMITS[platform].videoMinSec === needed)
    .map((platform) => PLATFORM_LABEL[platform]);
  const takesThat = `${strictest.join(" and ")} take${strictest.length === 1 ? "s" : ""} videos of ${needed}s or more.`;
  const noun = post.type === "TIKTOK" ? "TikTok" : "reel";

  const take = takes?.find((candidate) => candidate.sceneIndex === 0) ?? takes?.[0];
  const rendered = take?.kind === "VIDEO" ? take.durationSec : null;
  const takeShort = rendered !== null && rendered < needed;
  if (takes !== null && takes.length > 0 && !takeShort) return [];

  const issues: Issue[] = [];
  if (first.durationSec < needed) {
    issues.push({
      path: "script.scenes[0].durationSec",
      message: `Without video assembly the ${noun} goes out as its first scene's clip alone, which runs ${first.durationSec}s; ${takesThat}`,
    });
  }
  if (takeShort) {
    issues.push({
      path: FIRST_TAKE_PATH,
      message: `Without video assembly the ${noun} goes out as its first scene's take alone, rendered at ${rendered}s; ${takesThat}`,
    });
  }
  return issues;
}

function bannedWordIssues(copy: CopywriterOutput, matcher: BannedWordMatcher): Issue[] {
  return scanForBannedWords(copy, matcher, { ignoreKeys: COPY_BANNED_SCAN_IGNORE }).map((hit) => ({
    path: hit.path,
    message: `Uses the banned word "${hit.term}"${hit.match.toLowerCase() === hit.term.toLowerCase() ? "" : ` (as "${hit.match}")`}. Rewrite without it.`,
  }));
}

/** Float rounding only: the hook lands inside the strategy's timing or it doesn't. */
const HOOK_TARGET_EPSILON_SEC = 1e-9;

type HookTiming = Pick<PostContext, "targetHookSec" | "minHookSec">;

/** Whether a hook at `hookSec` keeps to the strategy: by targetHookSec, and not before minHookSec. */
function hookInTiming(hookSec: number, timing: HookTiming): boolean {
  const { targetHookSec: target, minHookSec: floor } = timing;
  return (
    (target === null || hookSec <= target + HOOK_TARGET_EPSILON_SEC) &&
    (floor === null || hookSec >= floor - HOOK_TARGET_EPSILON_SEC)
  );
}

/** "at 1s or earlier", "between 2s and 2.3s", "at 2s or later". */
function timingWanted({ targetHookSec: target, minHookSec: floor }: HookTiming): string {
  if (floor === null) return `at ${target}s or earlier`;
  if (target === null) return `at ${floor}s or later`;
  return floor >= target ? `at ${target}s` : `between ${floor}s and ${target}s`;
}

/**
 * The strategy's hook timing, held without slack at both ends: post.targetHookSec is the second
 * the hook must have landed by (a learning that puts the hook below 1.2s is about hooks below
 * 1.2s, so landing at 1.25s would undo it), and post.minHookSec, when a learning favours later
 * hooks, the second it may not land before (landing at 0.8s would undo "hooks at 2s or later"). It
 * binds what the Copywriter writes on its own (drafts, QA revisions), never a person's call: a
 * revision a human asked for may move the hook, and a revision of copy already off the timing (a
 * person's edit or request put it there) keeps their timing. Human edits (editedCopyIssues) and the
 * Manager's automated checks don't apply it either.
 */
export function hookTargetIssues(
  copy: CopywriterOutput,
  input: Pick<CopywriterInput, "post" | "revision">,
): Issue[] {
  const { post, revision } = input;
  const hook = copy.script?.hookTimestampSec;
  if ((post.targetHookSec === null && post.minHookSec === null) || hook === undefined) return [];
  // A teammate asked for this revision, or sent a client's comment on: a person's call, not QA's.
  if (revision && revision.feedback.source !== "QA") return [];
  const previous = revision?.previous.script?.hookTimestampSec;
  if (previous !== undefined && !hookInTiming(previous, post)) return [];
  // A hook past the 3s limit already has its issue under script_timing.
  if (hookInTiming(hook, post) || hook > COPY_LIMITS.hookMaxSec) return [];
  const early = post.minHookSec !== null && hook < post.minHookSec;
  return [
    {
      path: "script.hookTimestampSec",
      message: early
        ? `The hook lands at ${hook}s; the strategy calls for it ${timingWanted(post)}, since the client's posts did better with later hooks. Land it ${timingWanted(post)}.`
        : `The hook lands at ${hook}s; the strategy calls for it by ${post.targetHookSec}s. Land it ${timingWanted(post)}.`,
    },
  ];
}

function revisionIssues(copy: CopywriterOutput, revision: CopyRevision | null): Issue[] {
  if (!revision || JSON.stringify(copy) !== JSON.stringify(revision.previous)) return [];
  return [
    { path: "", message: "This is the previous copy unchanged; apply the reviewer's feedback." },
  ];
}

type ContentRule = Exclude<CopyRule, "banned_words">;
const CONTENT_RULES = COPY_RULES.filter((rule): rule is ContentRule => rule !== "banned_words");

/** Every rule but banned words: what the copy must look like for this post. */
function contentIssuesByRule(
  copy: CopywriterOutput,
  post: PostContext,
): Record<ContentRule, Issue[]> {
  return {
    shape: shapeIssues(copy, post),
    script_timing: copy.script ? scriptIssues(copy.script) : [],
    slides: copy.slides ? slideIssues(copy.slides) : [],
    captions: captionIssues(copy),
    platform_captions: platformCaptionIssues(copy, post),
    hashtags: hashtagIssues(copy.hashtags),
    publish_limits: publishLimitIssues(copy, post),
  };
}

/** Issues per rule group; every group is present (empty when it passes). */
export function copyIssuesByRule(
  copy: CopywriterOutput,
  context: Pick<CopywriterInput, "post" | "brand">,
): Record<CopyRule, Issue[]> {
  const matcher = compileBannedWords(context.brand.bannedWords);
  return {
    ...contentIssuesByRule(copy, context.post),
    banned_words: bannedWordIssues(copy, matcher),
  };
}

/**
 * The Copywriter contract for a human edit (PATCH /posts/:id/copy): the same rules as
 * validateCopy, so stored copy always honours it, except banned words, which the API reports
 * with their offsets, and the agent's own obligations (the strategy's hook timing, the
 * unchanged-revision check): a person may time the hook as they see fit.
 */
export function editedCopyIssues(copy: CopywriterOutput, post: PostContext): Issue[] {
  const byRule = contentIssuesByRule(copy, post);
  return CONTENT_RULES.flatMap((rule) => byRule[rule]);
}

/** COPYWRITER.write business rules; [] when the copy can move on. */
export function validateCopy(copy: CopywriterOutput, input: CopywriterInput): Issue[] {
  const byRule = copyIssuesByRule(copy, input);
  return [
    ...COPY_RULES.flatMap((rule) => byRule[rule]),
    ...overlayRoomIssues(copy, input.revision),
    ...hookTargetIssues(copy, input),
    ...revisionIssues(copy, input.revision),
  ];
}

/** The same rules as AutomatedCheck rows for manager.qa (one per rule group). */
export function automatedCopyChecks(
  copy: CopywriterOutput,
  context: Pick<CopywriterInput, "post" | "brand">,
): AutomatedCheck[] {
  const byRule = copyIssuesByRule(copy, context);
  return COPY_RULES.map((name) => {
    const issues = byRule[name];
    return {
      name,
      passed: issues.length === 0,
      detail:
        issues.length === 0
          ? null
          : issues.map((issue) => `${issue.path || "copy"}: ${issue.message}`).join("; "),
    };
  });
}
