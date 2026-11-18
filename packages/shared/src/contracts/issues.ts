import { z } from "zod";

/**
 * One reason an agent output (or a task graph) was rejected. The runner feeds these back to the
 * model verbatim, AgentEscalation carries them, and AgentRun.validationErrors stores them (for a
 * call that failed, the provider's error is its one issue), so every validator in the system
 * speaks this one shape.
 */
export const Issue = z.object({
  /** JSON path into the checked value, e.g. `nodes[3].deps[0]`; "" for the value as a whole. */
  path: z.string(),
  message: z.string(),
  /**
   * A stable name for the rule that failed (RULE_CODE), on the rules a health playbook refers to.
   * The message is written for the model and gets reworded; the code does not change with it.
   * Optional: most rules have none, and stored issues from before codes existed have none.
   */
  code: z.string().optional(),
});
export type Issue = z.infer<typeof Issue>;

/**
 * Stable names of the rules a health playbook refers to (apps/api services/health/playbooks.ts).
 * A rule gets a code when a playbook needs to recognise it; its message stays free to change.
 */
export const RULE_CODE = {
  /** A caption card changes on the frame of a cut. */
  designCardStartsOnCut: "design.card.starts_on_cut",
  /** A caption card runs into the next cut. */
  designCardPastSceneEnd: "design.card.past_scene_end",
  /** A caption card stays too briefly to type and be read. */
  designCardTooBrief: "design.card.too_brief",
  /** The scene is too short for any card of its words; it must go without cards. */
  designSceneTooShortForCard: "design.scene.too_short_for_card",
  /** A scene with words was given no card. */
  designSceneNeedsCard: "design.scene.needs_card",
  /** The script gives a scene on-screen text it is too short to show. */
  copySceneTooShortForText: "copy.scene.too_short_for_text",
  /** A shot was planned as video on a server whose provider renders none. */
  visualNoVideoProvider: "visual.shot.no_video_provider",
} as const;
export type RuleCode = (typeof RULE_CODE)[keyof typeof RULE_CODE];

/**
 * The code of a model provider's error that came with an HTTP status ("provider.http_401"). The
 * runner sets it on the attempt's error, so what the status was never has to be read out of the
 * error's words.
 */
export function providerErrorCode(status: number): string {
  return `provider.http_${status}`;
}

/** The HTTP status a provider error's code carries; null when the issue has no such code. */
export function providerStatusOf(issue: Pick<Issue, "code"> | undefined): number | null {
  const match = /^provider\.http_(\d{3})$/.exec(issue?.code ?? "");
  return match ? Number(match[1]) : null;
}

/** `["script", "scenes", 2, "startSec"]` → `script.scenes[2].startSec`. */
export function formatIssuePath(path: readonly PropertyKey[]): string {
  let out = "";
  for (const segment of path) {
    if (typeof segment === "number") out += `[${segment}]`;
    else out += out ? `.${String(segment)}` : String(segment);
  }
  return out;
}

/** Prefixes each issue's path, for validators that check a nested part of a larger value. */
export function nestIssues(prefix: string, issues: readonly Issue[]): Issue[] {
  if (!prefix) return [...issues];
  return issues.map((issue) => ({
    path: !issue.path
      ? prefix
      : issue.path.startsWith("[")
        ? prefix + issue.path
        : `${prefix}.${issue.path}`,
    message: issue.message,
  }));
}

/** Zod failures in the shared Issue shape (the runner's retry prompt lists them). */
export function issuesFromZodError(error: z.ZodError): Issue[] {
  return error.issues.map((issue) => ({
    path: formatIssuePath(issue.path),
    message: issue.message,
  }));
}
