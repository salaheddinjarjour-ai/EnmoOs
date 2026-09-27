import {
  COPY_SHAPE_BY_POST_TYPE,
  HookType,
  STRATEGIST_LIMITS,
  compileBannedWords,
  learningAppliesToPost,
  type ContentPillar,
  type StrategistAngle,
  type StrategistInput,
  type StrategistLearning,
  type StrategistOutput,
  type StrategistPost,
} from "@enmo/shared";
import { spreadHookSec } from "./hooks";
import { createRng, hashOf } from "./seed";
import { clip, scrubBannedWords, sentence } from "./text";

/*
 * strategist.plan for MockLlm. Pillars come from the plan's pillar hints; every post keeps its
 * planned angle and gets a hook of a rotating type. Learnings are acted on for real, and a learning
 * is only cited, and listed as applied, where the post changes because of it: a hook-timing
 * learning moves a video's targetHookSec to its side of the threshold (1.0s for "hooks under
 * 1.2s"), a hook-type one sets hookType to the type it favours, and a pillar one puts the post on
 * the pillar it favours (added to the campaign's pillars first). Where several learnings of one
 * kind apply, the posts take them in turn. A hook timing applied in an earlier campaign
 * (recentlyApplied) still holds as context; with none, the hooks follow the default spread on both
 * sides of 1.2s.
 */

const DEFAULT_PILLARS = ["Product hero", "Ritual & moments", "Behind the craft"] as const;

/** Where a hook sits when a learning puts it below a threshold: comfortably under, never past 1.0s. */
const FAST_HOOK_MAX_SEC = 1;
const FAST_HOOK_MARGIN_SEC = 0.2;
const SLOW_HOOK_MARGIN_SEC = 0.3;

const HOOK_LINES: Readonly<Record<HookType, (c: HookContext) => string>> = {
  question: (c) => `What makes the ${c.focus} worth the wait?`,
  bold_claim: (c) => `This is the ${c.focus} everyone will talk about.`,
  curiosity_gap: (c) => `There's one detail in the ${c.focus} nobody notices.`,
  visual_reveal: (c) => `Watch the ${c.focus} come together.`,
  problem_solution: (c) => `Long day? The ${c.focus} fixes that.`,
  social_proof: (c) => `${c.brand} regulars already know the ${c.focus}.`,
  sensory: (c) => `Cold, slow and silky: the ${c.focus}.`,
  how_to: (c) => `Three ways to enjoy the ${c.focus}.`,
};

interface HookContext {
  brand: string;
  focus: string;
}

const round1 = (value: number) => Math.round(value * 10) / 10;
const fold = (text: string) => text.trim().toLocaleLowerCase();

/** The hook timing a hook_sec learning asks for, or null when none fits the allowed range. */
function hookSecFor(learning: StrategistLearning): number | null {
  if (learning.metric !== "hook_sec" || learning.threshold === null) return null;
  const { threshold } = learning;
  const target =
    learning.direction === "lower"
      ? Math.min(FAST_HOOK_MAX_SEC, round1(threshold - FAST_HOOK_MARGIN_SEC))
      : learning.direction === "higher"
        ? Math.min(STRATEGIST_LIMITS.targetHookSecMax, round1(threshold + SLOW_HOOK_MARGIN_SEC))
        : threshold;
  const fits =
    target >= STRATEGIST_LIMITS.targetHookSecMin &&
    target <= STRATEGIST_LIMITS.targetHookSecMax &&
    (learning.direction === "lower"
      ? target < threshold
      : learning.direction === "higher"
        ? target >= threshold
        : target === threshold);
  return fits ? target : null;
}

/** The hook type a hook-type learning favours; null when it names none. */
function hookTypeOf(learning: StrategistLearning): HookType | null {
  if (learning.metric !== "hook_type") return null;
  const parsed = HookType.safeParse(learning.category);
  return parsed.success ? parsed.data : null;
}

/** The pillar a pillar learning favours; null when it names none. */
function pillarNameOf(learning: StrategistLearning): string | null {
  if (learning.metric !== "pillar") return null;
  return learning.category?.trim() || null;
}

/**
 * The campaign's pillars: first those a fresh pillar learning favours for any of the posts (so the
 * posts it applies to can be put on them), then the plan's hints, or the defaults without any.
 */
function pillarsOf(input: StrategistInput): ContentPillar[] {
  const focus = input.brief.productFocus ?? "signature range";
  const learned = input.learnings.unapplied
    .filter((learning) =>
      input.posts.some((post) => learningAppliesToPost(learning.appliesTo, post)),
    )
    .map(pillarNameOf)
    .filter((name): name is string => name !== null);
  const hinted = input.posts
    .map((post) => post.pillarHint?.trim())
    .filter((hint): hint is string => !!hint);
  const seen = new Set<string>();
  const names = [...learned, ...(hinted.length > 0 ? hinted : DEFAULT_PILLARS)]
    .filter((name) => {
      if (seen.has(fold(name))) return false;
      seen.add(fold(name));
      return true;
    })
    .slice(0, STRATEGIST_LIMITS.pillarsMax);
  return names.map((name) => ({
    name: clip(name, STRATEGIST_LIMITS.pillarNameMaxChars),
    description: clip(
      sentence(`${name} for ${input.brand.name}, told through the ${focus}`),
      STRATEGIST_LIMITS.pillarDescriptionMaxChars,
    ),
  }));
}

interface PostStrategy {
  angle: StrategistAngle;
  applied: string[];
}

/** How many posts have taken a hook-type or pillar learning so far: the next takes the next one. */
interface Turns {
  hookType: number;
  pillar: number;
}

/** The learning this post takes from `candidates`, in turn across the posts. */
function takeTurn(
  candidates: readonly StrategistLearning[],
  turns: Turns,
  kind: keyof Turns,
): StrategistLearning | undefined {
  if (candidates.length === 0) return undefined;
  const learning = candidates[turns[kind] % candidates.length];
  turns[kind] += 1;
  return learning;
}

function strategyFor(
  input: StrategistInput,
  post: StrategistPost,
  index: number,
  pillars: readonly ContentPillar[],
  hookOffset: number,
  turns: Turns,
): PostStrategy {
  const isVideo = COPY_SHAPE_BY_POST_TYPE[post.type] === "script";
  const applies = (learning: StrategistLearning) => learningAppliesToPost(learning.appliesTo, post);
  const unapplied = input.learnings.unapplied.filter(applies);
  const recent = input.learnings.recentlyApplied.filter(applies);

  // A fresh hook-timing learning wins; one applied in an earlier campaign still holds as context.
  const timing = (learnings: readonly StrategistLearning[]) =>
    learnings
      .map((learning) => ({ learning, sec: hookSecFor(learning) }))
      .find((entry) => entry.sec !== null);
  const freshTiming = isVideo ? timing(unapplied) : undefined;
  const heldTiming = isVideo && !freshTiming ? timing(recent) : undefined;
  const hookTiming = freshTiming ?? heldTiming;

  const pillarNamed = (name: string | null) =>
    name === null ? undefined : pillars.find((pillar) => fold(pillar.name) === fold(name));
  const hookTypeLearning = takeTurn(
    unapplied.filter((learning) => hookTypeOf(learning) !== null),
    turns,
    "hookType",
  );
  const pillarLearning = takeTurn(
    unapplied.filter((learning) => pillarNamed(pillarNameOf(learning)) !== undefined),
    turns,
    "pillar",
  );

  const hookType =
    (hookTypeLearning && hookTypeOf(hookTypeLearning)) ??
    HookType.options[(hookOffset + index) % HookType.options.length]!;
  const pillar =
    (pillarLearning && pillarNamed(pillarNameOf(pillarLearning))) ??
    pillars.find((candidate) => candidate.name === post.pillarHint?.trim()) ??
    pillars[index % pillars.length]!;
  const targetHookSec = isVideo ? (hookTiming?.sec ?? spreadHookSec(post.ref)) : null;

  // Only the learnings that changed this post; every other one waits for a post it can change.
  const acted = [freshTiming?.learning, hookTypeLearning, pillarLearning].filter(
    (learning): learning is StrategistLearning => learning !== undefined,
  );
  const cited = [...acted, ...(heldTiming ? [heldTiming.learning] : [])];
  const rationale =
    cited.length > 0
      ? `Acts on ${cited.map((learning) => learning.takeaway.replace(/\.$/, "")).join("; ")}.`
      : isVideo
        ? `No learning covers this yet: the hook lands at ${targetHookSec}s so the campaign tests timings on both sides of 1.2s.`
        : "No learning covers this yet: a clear hook and the planned angle.";

  return {
    angle: {
      postRef: post.ref,
      pillar: pillar.name,
      angle: clip(post.plannedAngle.trim() || pillar.name, STRATEGIST_LIMITS.angleMaxChars),
      hook: clip(
        HOOK_LINES[hookType]({
          brand: input.brand.name,
          focus: input.brief.productFocus ?? "signature range",
        }),
        STRATEGIST_LIMITS.hookMaxChars,
      ),
      hookType,
      targetHookSec,
      rationale: clip(rationale, STRATEGIST_LIMITS.rationaleMaxChars),
      learningIds: cited.map((learning) => learning.id),
    },
    applied: acted.map((learning) => learning.id),
  };
}

/** One campaign's strategy work, however often it is retried. */
export function strategistSubject(input: StrategistInput): unknown {
  return {
    clientId: input.brief.clientId,
    title: input.brief.title,
    window: input.brief.window,
    posts: input.posts.map((post) => post.ref),
  };
}

export function mockStrategy(input: StrategistInput): StrategistOutput {
  const rng = createRng(hashOf(strategistSubject(input)));
  const hookOffset = rng.int(0, HookType.options.length - 1);
  const pillars = pillarsOf(input);
  const turns: Turns = { hookType: 0, pillar: 0 };
  const strategies = input.posts.map((post, index) =>
    strategyFor(input, post, index, pillars, hookOffset, turns),
  );
  const applied = new Set(strategies.flatMap((strategy) => strategy.applied));
  const draft: StrategistOutput = {
    pillars,
    angles: strategies.map((strategy) => strategy.angle),
    // In input order, so the same learnings always come back the same way.
    appliedLearningIds: input.learnings.unapplied
      .map((learning) => learning.id)
      .filter((id) => applied.has(id)),
  };
  return scrubBannedWords(draft, compileBannedWords(input.brand.bannedWords), [
    "postRef",
    "hookType",
    "rationale",
    "learningIds",
    "appliedLearningIds",
  ]);
}
