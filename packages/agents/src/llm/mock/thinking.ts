import {
  PLATFORM_LABEL,
  type AdapterInput,
  type AdapterOutput,
  type AnalystInput,
  type AnalystOutput,
  type CopywriterInput,
  type CopywriterOutput,
  type DesignInput,
  type DesignOutput,
  type DesignReviewInput,
  type DesignReviewOutput,
  type ManagerIntakeInput,
  type ManagerIntakeOutput,
  type ManagerOnboardInput,
  type ManagerOnboardOutput,
  type ManagerPlanInput,
  type ManagerPlanOutput,
  type ManagerProfileInput,
  type ManagerProfileOutput,
  type ManagerQaInput,
  type ManagerQaOutput,
  type Platform,
  type PostType,
  type PublisherInput,
  type StrategistInput,
  type StrategistOutput,
  type VisualDirectInput,
  type VisualDirectOutput,
  type VisualReviewInput,
  type VisualReviewOutput,
} from "@enmo/shared";

/*
 * MockLlm's stand-in for Claude's summarized thinking: a few first-person sentences per agent,
 * built from the call's input and the reply the fixture produced, so the activity drawer shows
 * what the agent weighed even without an API key. Deterministic like the fixtures. Outputs are
 * read defensively: a fault (invalid, banned, truncated) may have produced a broken reply.
 */

const TYPE_LABEL: Readonly<Record<PostType, string>> = {
  REEL: "reel",
  TIKTOK: "TikTok",
  CAROUSEL: "carousel",
  STATIC: "single image",
  STORY: "story",
};

function list(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

const platforms = (values: readonly Platform[]) => list(values.map((p) => PLATFORM_LABEL[p]));
const quote = (text: string, max = 90) =>
  `“${text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text}”`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const lines = (...parts: (string | null | false | undefined)[]) =>
  parts.filter((part): part is string => Boolean(part)).join("\n\n");

export function narrateIntake(input: ManagerIntakeInput, output: object): string {
  const result = (output as Partial<ManagerIntakeOutput>).result;
  const client =
    input.brand?.name ?? input.clients.find((c) => c.id === input.selectedClientId)?.name;
  const opening = `Reading the brief${client ? ` for ${client}` : ""}. I need a client, the posts and their types, the platforms, the dates, the goal and what to push.`;
  if (result?.kind === "clarify") {
    return lines(
      opening,
      `The brief doesn't give me ${list(result.missing.map((gap) => GAP_LABEL[gap] ?? gap))}.`,
      "I can only ask once, so I'll ask for all of it in one question and fill the rest in as written assumptions.",
    );
  }
  if (result?.kind === "brief") {
    const { brief } = result;
    const mix = brief.postMix.map((item) => plural(item.count, TYPE_LABEL[item.type]));
    return lines(
      opening,
      `I have what I need: ${plural(brief.postCount, "post")} (${list(mix)}) on ${platforms(brief.platforms)}, ${brief.window.start} to ${brief.window.end}.`,
      brief.productFocus ? `What to push: ${brief.productFocus}.` : null,
      brief.assumptions.length > 0
        ? `I'm assuming ${brief.assumptions.length === 1 ? "one thing" : `${brief.assumptions.length} things`} the brief doesn't say, and I'll write ${brief.assumptions.length === 1 ? "it" : "them"} on the brief card.`
        : null,
    );
  }
  return opening;
}

const GAP_LABEL: Readonly<Record<string, string>> = {
  client: "the client",
  platforms: "the platforms",
  postCount: "how many posts",
  postMix: "which post types",
  window: "the dates",
  objective: "the goal",
  productFocus: "what to push",
};

export function narratePlan(input: ManagerPlanInput, output: object): string {
  const plan = output as Partial<ManagerPlanOutput>;
  const { brief } = input;
  return lines(
    `Planning ${plural(brief.postCount, "post")} for ${input.brand.name} between ${brief.window.start} and ${brief.window.end}.`,
    input.changeRequest
      ? `The change request says ${quote(input.changeRequest)}, so I'm reworking the plan around it.`
      : null,
    input.busyDates.length > 0
      ? `${plural(input.busyDates.length, "day")} already ${input.busyDates.length === 1 ? "has" : "have"} posts, so I'll spread these around ${input.busyDates.length === 1 ? "it" : "them"}.`
      : "Spreading the posts out so no two land on the same day.",
    `Each post goes ${list(input.enabledActions.map((action) => ACTION_LABEL[action] ?? action))}.`,
    plan.posts?.[0] ? `First up: ${plan.posts[0].ref}, ${quote(plan.posts[0].angle, 70)}.` : null,
  );
}

const ACTION_LABEL: Readonly<Record<string, string>> = {
  strategy: "through the Strategist",
  write: "to the Copywriter",
  direct: "to the Visual Director",
  adapt: "to the Adapter",
  qa: "back to me for a check",
};

export function narrateProfile(input: ManagerProfileInput, output: object): string {
  const profile = output as Partial<ManagerProfileOutput>;
  const { site } = input;
  return lines(
    `Reading what the scan of ${site.pageUrl} found for ${input.brand.name}: ${plural(site.colors.length, "colour")}, ${plural(site.fonts.length, "font")}, ${plural(site.headings.length, "heading")}.`,
    "Picking palette slots only from the colours the site really uses, and fonts only from the ones we ship.",
    profile.voiceSummary ? `The voice in a line: ${quote(profile.voiceSummary, 100)}` : null,
  );
}

export function narrateOnboard(input: ManagerOnboardInput, output: object): string {
  const proposal = output as Partial<ManagerOnboardOutput>;
  const files = input.documents.length;
  const pagesRead = input.documents.reduce((sum, document) => sum + document.pages.length, 0);
  const questions = proposal.questions?.length ?? 0;
  return lines(
    `Reading what the team put on ${input.brand.name}'s shelf: ${plural(files, "file")}, ${plural(pagesRead, "page")}${input.website ? `, and the website ${input.website.pageUrl}` : ""}.`,
    "Taking only what the material says, and noting the page each line came from.",
    proposal.audience?.value
      ? `The audience, in their words: ${quote(proposal.audience.value, 100)}`
      : null,
    questions > 0
      ? `${plural(questions, "question")} for the team about what the material leaves open.`
      : "The material answered everything; no questions.",
  );
}

export function narrateQa(input: ManagerQaInput, output: object): string {
  const qa = output as Partial<ManagerQaOutput>;
  const passed = input.automatedChecks.filter((check) => check.passed).length;
  return lines(
    `Checking ${input.post.ref}, a ${TYPE_LABEL[input.post.type]}, against the brief and ${input.brand.name}'s voice.`,
    input.automatedChecks.length > 0
      ? `${passed} of ${input.automatedChecks.length} automated checks passed.`
      : null,
    qa.verdict === "revise" && qa.issues?.[0]
      ? `One thing doesn't hold up: ${qa.issues[0].problem} I'm sending it back with a note.`
      : "It's on brief and on voice, so it can go to the approval queue.",
  );
}

export function narrateStrategy(input: StrategistInput, output: object): string {
  const strategy = output as Partial<StrategistOutput>;
  const { unapplied } = input.learnings;
  const applied = strategy.appliedLearningIds ?? [];
  const pillarNames = (strategy.pillars ?? []).map((pillar) => pillar.name);
  return lines(
    `Setting the strategy for ${plural(input.posts.length, "post")} for ${input.brand.name}.`,
    unapplied.length > 0
      ? `There ${unapplied.length === 1 ? "is one learning" : `are ${unapplied.length} learnings`} I haven't used yet${unapplied[0] ? `, starting with ${quote(unapplied[0].takeaway, 80)}` : ""}.`
      : "No new learnings to apply, so I'll spread the hooks to learn from this campaign.",
    applied.length > 0
      ? `Applying ${plural(applied.length, "learning")} to the posts it fits.`
      : null,
    pillarNames.length > 0 ? `Pillars: ${list(pillarNames)}.` : null,
  );
}

export function narrateCopy(input: CopywriterInput, output: object): string {
  const copy = output as Partial<CopywriterOutput>;
  const { post, brand } = input;
  const script = copy.script ?? null;
  const slides = copy.slides ?? null;
  return lines(
    `Writing ${post.ref}, a ${TYPE_LABEL[post.type]} for ${platforms(post.platforms)}.`,
    post.angle ? `The angle is ${quote(post.angle)}.` : null,
    post.targetHookSec !== null
      ? `The hook has to land by ${post.targetHookSec}s, so it goes in the opening scene.`
      : null,
    input.revision
      ? `This is a revision. The note says ${quote(input.revision.feedback?.verbatim ?? "", 120)}, so I'll change that and keep what worked.`
      : null,
    script
      ? `${plural(script.scenes.length, "scene")}, ${script.totalDurationSec}s in all; the hook lands at ${script.hookTimestampSec}s.`
      : null,
    slides ? `${plural(slides.length, "slide")}, one idea each.` : null,
    `Keeping the caption to ${(copy.caption ?? "").length} characters with ${plural(copy.hashtags?.length ?? 0, "hashtag")}${brand.bannedWords.length > 0 ? `, and staying clear of ${list(brand.bannedWords.slice(0, 4).map((word) => `“${word}”`))}` : ""}.`,
  );
}

export function narrateDirect(input: VisualDirectInput, output: object): string {
  const direction = output as Partial<VisualDirectOutput>;
  const shots = direction.shots ?? [];
  const videos = shots.filter((shot) => shot.kind === "VIDEO").length;
  const { visualStyle } = input.brand;
  return lines(
    `Directing the visuals for ${input.post.ref}, a ${TYPE_LABEL[input.post.type]}.`,
    shots.length > 0
      ? `${plural(shots.length, "shot")}${videos > 0 ? `, ${videos} of them video` : ""}, one per ${input.copy.script ? "scene" : input.copy.slides ? "slide" : "post"}.`
      : null,
    visualStyle.lighting ? `Lighting from the brand: ${visualStyle.lighting}.` : null,
    visualStyle.avoid.length > 0 ? `Never showing ${list(visualStyle.avoid.slice(0, 3))}.` : null,
    input.feedback
      ? `The note says ${quote(input.feedback.verbatim, 120)}, so the new shots change that.`
      : null,
  );
}

export function narrateReview(input: VisualReviewInput, output: object): string {
  const review = output as Partial<VisualReviewOutput>;
  return lines(
    `Looking at take ${input.attempt} of shot ${input.shot.shotId}${input.render.placeholder ? " (a placeholder render)" : ""}.`,
    review.verdict === "regenerate"
      ? `It scores ${review.score ?? "low"}: ${review.issues?.[0] ?? "it misses the brief"}. Asking for another take.`
      : `It scores ${review.score ?? "well"}: on brief and on brand. Keeping it.`,
  );
}

export function narrateDesign(input: DesignInput, output: object): string {
  const design = output as Partial<DesignOutput>;
  const scenes = design.scenes ?? [];
  const cards = scenes.reduce((sum, scene) => sum + (scene.cards?.length ?? 0), 0);
  const { script } = input.copy;
  return lines(
    `Composing the motion for ${input.post.ref}, a ${TYPE_LABEL[input.post.type]} of ${plural(script.scenes.length, "scene")} over ${script.totalDurationSec}s${input.language.arabic ? ", in Arabic" : ""}.`,
    "Every card is one idea from the copy, the key word in the accent, and nothing changes on the frame of a cut.",
    cards > 0
      ? `${plural(cards, "card")} in all${design.music?.bed ? `, on the ${design.music.bed} bed` : ""}.`
      : null,
    input.feedback
      ? `The note says ${quote(input.feedback.verbatim, 120)}, so the design changes that.`
      : null,
    input.reviewNotes
      ? `The review said ${quote(input.reviewNotes, 120)}; composition ${input.attempt} of ${input.maxAttempts} applies it.`
      : null,
  );
}

export function narrateDesignReview(input: DesignReviewInput, output: object): string {
  const review = output as Partial<DesignReviewOutput>;
  return lines(
    `Reading the contact sheet of composition ${input.attempt}: ${plural(input.sheet.tiles.length, "tile")}${input.sheet.placeholder ? ", drawn from the spec (no engine here)" : ""}.`,
    review.verdict === "revise"
      ? `It scores ${review.score ?? "low"}: ${review.issues?.[0] ?? "a card lands on a cut"}. Asking for another composition.`
      : `It scores ${review.score ?? "well"}: the words are the copy's, readable and clear of the cuts. Keeping it.`,
  );
}

export function narrateAdapt(input: AdapterInput, output: object): string {
  const adapted = output as Partial<AdapterOutput>;
  const frames = (adapted.variants ?? []).reduce((sum, variant) => sum + variant.frames.length, 0);
  const targets = input.targets.map((target) => PLATFORM_LABEL[target.platform]);
  const position = input.brand.visualStyle.overlay.position.toLowerCase();
  return lines(
    `Cutting ${input.post.ref} for ${list(targets)}, each at its own size.`,
    frames > 0 ? `${plural(frames, "frame")} in all.` : null,
    `Text goes at the ${position}${input.brand.visualStyle.overlay.scrim ? " on a soft scrim so it stays readable" : ""}.`,
  );
}

export function narrateSchedule(input: PublisherInput): string {
  return lines(
    `Scheduling ${plural(input.items.length, "post version")} for ${input.campaign.name} in ${input.timezone}.`,
    "For each one I'm choosing from the optimizer's top five slots, keeping the posts spread out.",
  );
}

export function narrateAnalysis(input: AnalystInput, output: object): string {
  const analysis = output as Partial<AnalystOutput>;
  const learnings = analysis.learnings ?? [];
  return lines(
    `Reviewing ${plural(input.posts.length, "scored post")} for ${input.client.name}, week of ${input.weekOf}.`,
    "Comparing groups: how fast the hook lands, the hook type, the pillar, the post type, the time of day, caption length, hashtags and scenes.",
    learnings[0]
      ? `${plural(learnings.length, "finding")}. The strongest: ${quote(learnings[0].takeaway, 100)}`
      : "Nothing stands out strongly enough to call a learning this week.",
  );
}
