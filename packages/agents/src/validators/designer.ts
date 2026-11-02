import {
  designBannedMatcher,
  designBannedWordIssues,
  validateCompositionSpec,
  type BannedWordMatcher,
  type DesignInput,
  type DesignOutput,
  type DesignReviewInput,
  type DesignReviewOutput,
  type Issue,
} from "@enmo/shared";

/*
 * Business rules of the Designer contracts (ADR-0005). The rules a spec must pass whoever wrote it
 * (one entry per script scene, cards inside their scenes and clear of the cuts, words that are the
 * copy's own, kashida on Arabic only, cutaways from the copy's numbers, an end card the copy
 * carries, no banned or immodest words) live in @enmo/shared's design-rules, where the Studio's
 * editor and the API's cut route run the same checks with the same messages. What stays here is
 * the agent's own rule: a revision must change something. Messages are written for the model to
 * act on.
 */

export {
  DESIGN_BANNED_SCAN_IGNORE,
  designCopySources,
  designTimingIssues,
  isFromCopy,
  normalizeForCopy,
  typingUnits,
} from "@enmo/shared";

/** A revision that returns the previous spec unchanged. */
function unchangedRevisionIssues(output: DesignOutput, input: DesignInput): Issue[] {
  if (input.feedback === null || input.previousSpec === null) return [];
  return canonical(output) === canonical(input.previousSpec)
    ? [
        {
          path: "scenes",
          message:
            "This is the previous design unchanged; apply the feedback to the cards, cuts, music or end card.",
        },
      ]
    : [];
}

function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (item === null || typeof item !== "object" || Array.isArray(item)) return item;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(item).sort())
      sorted[key] = (item as Record<string, unknown>)[key];
    return sorted;
  });
}

/** The brand's banned words, what its visual style never shows, and ENMO's modest-visuals terms. */
export function designBannedWords(brand: DesignInput["brand"]): BannedWordMatcher {
  return designBannedMatcher({ bannedWords: brand.bannedWords, avoid: brand.visualStyle.avoid });
}

/** VISUAL_DIRECTOR.design business rules; [] when the spec can be rendered. */
export function validateDesign(output: DesignOutput, input: DesignInput): Issue[] {
  return [
    ...validateCompositionSpec(output, input.copy, designBannedWords(input.brand)),
    ...unchangedRevisionIssues(output, input),
  ];
}

/** VISUAL_DIRECTOR.designReview business rules; [] when the verdict can be acted on. */
export function validateDesignReview(
  output: DesignReviewOutput,
  input: DesignReviewInput,
): Issue[] {
  const issues: Issue[] = [];
  if (output.verdict === "revise") {
    if (output.notes === null || output.notes.trim().length === 0) {
      issues.push({
        path: "notes",
        message:
          "A revise verdict needs notes: what the Designer should change, concrete enough to act on.",
      });
    }
    if (output.issues.every((issue) => issue.trim().length === 0)) {
      issues.push({
        path: "issues",
        message: "Say what is wrong with the design: a revise verdict needs at least one issue.",
      });
    }
  } else if (output.notes !== null) {
    issues.push({
      path: "notes",
      message: "An accept verdict asks for no change; set notes to null.",
    });
  }
  const matcher = designBannedWords(input.brand);
  issues.push(
    ...designBannedWordIssues(output.notes, matcher, "notes"),
    ...designBannedWordIssues(output.issues, matcher, "issues"),
  );
  return issues;
}
