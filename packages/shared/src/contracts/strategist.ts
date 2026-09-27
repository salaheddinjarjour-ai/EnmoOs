import { z } from "zod";
import { compileBannedWords, type BannedWordMatcher } from "../banned-words";
import { Confidence, Platform, PostType } from "../enums";
import { Id, IsoDate } from "../dto/common";
import { PlatformNote } from "../platform-notes";
import { BrandContext, Brief, POST_COUNT_MAX, PostRef } from "./common";
import { COPY_LIMITS, COPY_SHAPE_BY_POST_TYPE } from "./copywriter";
import type { Issue } from "./issues";
import {
  HookType,
  LearningAppliesTo,
  LearningDirection,
  LearningMetric,
  learningAppliesToPost,
} from "./learning";

/*
 * STRATEGIST.plan contract (DESIGN §C "Strategist", §F "Applied learnings"). Once per campaign,
 * before any Copywriter runs, the Strategist turns the approved plan into content pillars and a
 * per-post angle and hook (with a hook timing for videos), informed by the client's unapplied
 * learnings, the Analyst's latest brief and the platform notes. The learnings it acts on come back
 * in appliedLearningIds and are then marked applied, so each insight surfaces once as unapplied;
 * later calls see at most STRATEGIST_LIMITS.recentlyAppliedMax of them as context. Output follows
 * the structured-output rules in ./common.ts; the cross-field rules live in validateStrategist.
 */

export const STRATEGIST_LIMITS = {
  pillarsMin: 1,
  pillarsMax: 5,
  /** Newest first; older unapplied learnings wait for a later campaign. */
  unappliedMax: 20,
  recentlyAppliedMax: 3,
  /** Where a video's hook may be asked to land, in seconds. */
  targetHookSecMin: 0.5,
  targetHookSecMax: COPY_LIMITS.hookMaxSec,
  pillarNameMaxChars: 60,
  pillarDescriptionMaxChars: 300,
  angleMaxChars: 300,
  /** The hook opens the caption, which platforms cut at about 125 characters. */
  hookMaxChars: 150,
  rationaleMaxChars: 500,
} as const;

/* ─── Input ─────────────────────────────────────────────────────────────────────────────────── */

/** One post of the approved plan. */
export const StrategistPost = z.object({
  ref: PostRef,
  type: PostType,
  platforms: z.array(Platform).min(1),
  targetDate: IsoDate,
  /** The angle the approved plan gave the post: sharpen it rather than start over. */
  plannedAngle: z.string(),
  pillarHint: z.string().nullable(),
});
export type StrategistPost = z.infer<typeof StrategistPost>;

/** A LearningLog entry as the Strategist reads it. */
export const StrategistLearning = z.object({
  id: Id,
  takeaway: z.string(),
  recommendation: z.string(),
  metric: LearningMetric,
  direction: LearningDirection,
  threshold: z.number().nullable(),
  /** Recomputed in code from the evidence (score ratio; 1.0 = no difference). */
  computedLift: z.number(),
  confidence: Confidence,
  appliesTo: LearningAppliesTo,
});
export type StrategistLearning = z.infer<typeof StrategistLearning>;

export const StrategistLearnings = z.object({
  /** Not yet acted on; the ones the Strategist uses are marked applied afterwards. */
  unapplied: z.array(StrategistLearning).max(STRATEGIST_LIMITS.unappliedMax),
  /** The most recently applied, newest first: context only, never applied again. */
  recentlyApplied: z.array(StrategistLearning).max(STRATEGIST_LIMITS.recentlyAppliedMax),
});
export type StrategistLearnings = z.infer<typeof StrategistLearnings>;

export const StrategistInput = z.object({
  brief: Brief,
  brand: BrandContext,
  posts: z.array(StrategistPost).min(1).max(POST_COUNT_MAX),
  learnings: StrategistLearnings,
  /** The latest AnalystReport.strategistBrief for the client; null before the first report. */
  analystBrief: z.string().nullable(),
  platformNotes: z.array(PlatformNote),
});
export type StrategistInput = z.infer<typeof StrategistInput>;

/* ─── Output ────────────────────────────────────────────────────────────────────────────────── */

export const ContentPillar = z.object({
  name: z.string().min(1).max(STRATEGIST_LIMITS.pillarNameMaxChars),
  description: z.string().min(1).max(STRATEGIST_LIMITS.pillarDescriptionMaxChars),
});
export type ContentPillar = z.infer<typeof ContentPillar>;

/** The strategy for one post; it reaches the Copywriter as post.angle, hook, pillar, targetHookSec. */
export const StrategistAngle = z.object({
  postRef: z.string(),
  /** One of the pillars' names. */
  pillar: z.string(),
  angle: z.string().min(1).max(STRATEGIST_LIMITS.angleMaxChars),
  hook: z.string().min(1).max(STRATEGIST_LIMITS.hookMaxChars),
  hookType: HookType,
  /** Videos (REEL, TIKTOK) only: when the hook must have landed, in seconds; null otherwise. */
  targetHookSec: z.number().nullable(),
  rationale: z.string().max(STRATEGIST_LIMITS.rationaleMaxChars),
  /** The input learnings this angle acts on. */
  learningIds: z.array(z.string()),
});
export type StrategistAngle = z.infer<typeof StrategistAngle>;

export const StrategistOutput = z.object({
  pillars: z
    .array(ContentPillar)
    .min(STRATEGIST_LIMITS.pillarsMin)
    .max(STRATEGIST_LIMITS.pillarsMax),
  /** Exactly one per input post. */
  angles: z.array(StrategistAngle),
  /** Every unapplied learning an angle acts on; these are marked applied. */
  appliedLearningIds: z.array(z.string()),
});
export type StrategistOutput = z.infer<typeof StrategistOutput>;

/** The strategy for post `ref`, or null when the output has none for it. */
export function strategyAngleFor(output: StrategistOutput, ref: string): StrategistAngle | null {
  return output.angles.find((angle) => angle.postRef === ref) ?? null;
}

/* ─── Validation ────────────────────────────────────────────────────────────────────────────── */

const fold = (text: string) => text.trim().toLocaleLowerCase();

function bannedWordIssues(output: StrategistOutput, matcher: BannedWordMatcher): Issue[] {
  const issues: Issue[] = [];
  const check = (path: string, text: string) => {
    for (const hit of matcher.find(text)) {
      const as = hit.match.toLowerCase() === hit.term.toLowerCase() ? "" : ` (as "${hit.match}")`;
      issues.push({
        path,
        message: `Uses the banned word "${hit.term}"${as}. Rewrite without it.`,
      });
    }
  };
  output.pillars.forEach((pillar, p) => {
    check(`pillars[${p}].name`, pillar.name);
    check(`pillars[${p}].description`, pillar.description);
  });
  output.angles.forEach((angle, a) => {
    check(`angles[${a}].angle`, angle.angle);
    check(`angles[${a}].hook`, angle.hook);
  });
  return issues;
}

function hookTimingIssue(
  angle: StrategistAngle,
  learning: StrategistLearning,
  path: string,
): Issue | null {
  if (learning.metric !== "hook_sec" || learning.threshold === null) return null;
  const target = angle.targetHookSec;
  const { threshold } = learning;
  const follows =
    target !== null &&
    (learning.direction === "lower"
      ? target < threshold
      : learning.direction === "higher"
        ? target >= threshold
        : target === threshold);
  if (follows) return null;
  const wanted =
    learning.direction === "lower"
      ? `below ${threshold}s`
      : learning.direction === "higher"
        ? `at ${threshold}s or later`
        : `at ${threshold}s`;
  return {
    path: `${path}.targetHookSec`,
    message: `This angle acts on learning ${learning.id}, which puts the hook ${wanted}; set targetHookSec to match (it is ${target ?? "null"}).`,
  };
}

/**
 * STRATEGIST.plan business rules; [] when the strategy can be stored. Distinct pillar names; one
 * angle per input post, on one of the pillars, free of the brand's banned words; targetHookSec
 * only for video posts and within STRATEGIST_LIMITS; learning ids only from the input, each cited
 * only on posts it applies to, a cited hook-timing learning honoured by the angle's targetHookSec;
 * appliedLearningIds exactly the unapplied learnings the angles cite (recently applied ones are
 * context and are never applied again).
 */
export function validateStrategist(input: StrategistInput, output: StrategistOutput): Issue[] {
  const issues: Issue[] = [];
  const posts = new Map(input.posts.map((post) => [post.ref, post]));
  const unapplied = new Map(input.learnings.unapplied.map((learning) => [learning.id, learning]));
  const recent = new Map(
    input.learnings.recentlyApplied.map((learning) => [learning.id, learning]),
  );

  const pillarNames = new Set<string>();
  output.pillars.forEach((pillar, p) => {
    const name = fold(pillar.name);
    if (!name) {
      issues.push({ path: `pillars[${p}].name`, message: "A pillar needs a name." });
    } else if (pillarNames.has(name)) {
      issues.push({
        path: `pillars[${p}].name`,
        message: `There is already a pillar called "${pillar.name}"; give each pillar its own name.`,
      });
    }
    pillarNames.add(name);
  });
  const pillarList = output.pillars.map((pillar) => `"${pillar.name}"`).join(", ");

  const covered = new Set<string>();
  const citedUnapplied = new Set<string>();
  output.angles.forEach((angle, a) => {
    const path = `angles[${a}]`;
    const post = posts.get(angle.postRef);
    if (!post) {
      issues.push({
        path: `${path}.postRef`,
        message: `There is no post "${angle.postRef}" in the plan; use the refs you were given.`,
      });
      return;
    }
    if (covered.has(post.ref)) {
      issues.push({
        path: `${path}.postRef`,
        message: `Post ${post.ref} already has an angle; give each post exactly one.`,
      });
      return;
    }
    covered.add(post.ref);

    if (!pillarNames.has(fold(angle.pillar))) {
      issues.push({
        path: `${path}.pillar`,
        message: `"${angle.pillar}" isn't one of your pillars; use one of: ${pillarList}.`,
      });
    }

    const isVideo = COPY_SHAPE_BY_POST_TYPE[post.type] === "script";
    if (!isVideo && angle.targetHookSec !== null) {
      issues.push({
        path: `${path}.targetHookSec`,
        message: `Post ${post.ref} is a ${post.type} with no video to time; set targetHookSec to null.`,
      });
    } else if (
      angle.targetHookSec !== null &&
      (angle.targetHookSec < STRATEGIST_LIMITS.targetHookSecMin ||
        angle.targetHookSec > STRATEGIST_LIMITS.targetHookSecMax)
    ) {
      issues.push({
        path: `${path}.targetHookSec`,
        message: `A hook can be timed from ${STRATEGIST_LIMITS.targetHookSecMin}s to ${STRATEGIST_LIMITS.targetHookSecMax}s; ${angle.targetHookSec}s is outside that.`,
      });
    }

    const seen = new Set<string>();
    angle.learningIds.forEach((id, l) => {
      const learningPath = `${path}.learningIds[${l}]`;
      const learning = unapplied.get(id) ?? recent.get(id);
      if (!learning) {
        issues.push({
          path: learningPath,
          message: `There is no learning "${id}" in the input; cite only the ids you were given.`,
        });
        return;
      }
      if (seen.has(id)) {
        issues.push({
          path: learningPath,
          message: `Learning ${id} is cited twice on this angle.`,
        });
        return;
      }
      seen.add(id);
      if (!learningAppliesToPost(learning.appliesTo, post)) {
        issues.push({
          path: learningPath,
          message: `Learning ${id} applies to ${learning.appliesTo.postTypes.join("/")} on ${learning.appliesTo.platforms.join("/")}, not to post ${post.ref} (${post.type}); don't cite it here.`,
        });
        return;
      }
      const timing = hookTimingIssue(angle, learning, path);
      if (timing) issues.push(timing);
      if (unapplied.has(id)) citedUnapplied.add(id);
    });
  });

  for (const post of input.posts) {
    if (!covered.has(post.ref)) {
      issues.push({ path: "angles", message: `Post ${post.ref} has no angle; add one for it.` });
    }
  }

  const applied = new Set<string>();
  output.appliedLearningIds.forEach((id, i) => {
    const path = `appliedLearningIds[${i}]`;
    if (applied.has(id)) {
      issues.push({ path, message: `Learning ${id} is listed twice.` });
      return;
    }
    applied.add(id);
    if (recent.has(id)) {
      issues.push({
        path,
        message: `Learning ${id} was applied in an earlier campaign; it is context now, so leave it out of appliedLearningIds.`,
      });
    } else if (!unapplied.has(id)) {
      issues.push({
        path,
        message: `There is no unapplied learning "${id}" in the input; list only ids you were given.`,
      });
    } else if (!citedUnapplied.has(id)) {
      issues.push({
        path,
        message: `No angle acts on learning ${id}; cite it in the learningIds of the angles that use it, or leave it out.`,
      });
    }
  });
  for (const id of citedUnapplied) {
    if (!applied.has(id)) {
      issues.push({
        path: "appliedLearningIds",
        message: `Angles act on learning ${id}; add it to appliedLearningIds.`,
      });
    }
  }

  issues.push(...bannedWordIssues(output, compileBannedWords(input.brand.bannedWords)));
  return issues;
}
