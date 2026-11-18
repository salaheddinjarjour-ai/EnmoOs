import { providerStatusOf, type HealthCause, type Issue, type RetryVerdict } from "@enmo/shared";
import { MINUTE_MS } from "../../lib/clock";

/*
 * Playbooks: what a stopped step's records mean, in plain words, and whether pressing Retry can
 * work (Fixer phase 0, no AI). Each is matched in code against the records the step left behind:
 * the reason it was handed to a person, the attempts of the round that stopped with their outcome
 * and the rules they broke, and the version of the instructions each attempt ran on.
 *
 * Three rules they keep:
 *   - A playbook never reads a failure's sentence to decide what it is: sentences are written for
 *     the model and get reworded. It reads outcomes, reasons, rule codes and paths.
 *   - Only the round that stopped says why it stopped. A step retried after a rules failure that
 *     then dies for another reason is judged by that other reason, not by its older attempts.
 *   - "Should pass" is said for one thing only: the model provider failed, and has answered
 *     other work since. A step that changed, or passed somewhere else, or workers that are up
 *     again say nothing about this stop, so those are "may".
 *
 * The explanation gives the reason; the verdict is shown beside it and is not repeated in it.
 * Nothing here is shown to another agent. The words are for people.
 */

export type StopOutcome = "OK" | "INVALID_OUTPUT" | "REFUSED" | "TRUNCATED" | "API_ERROR";

/** One attempt of the stopped step. */
export interface StopRun {
  agent: string;
  action: string;
  /** 1-based within one round; a Retry starts again at 1. */
  attempt: number;
  outcome: StopOutcome;
  /** The version of the step's instructions this attempt ran on. */
  promptVersion: string;
  /** The rules it broke; for an API_ERROR, the provider's error. */
  issues: Issue[];
  createdAt: Date;
}

/** Where a step's instructions stand now. */
export interface StepNow {
  /** The registered prompt plus what the team taught: what the next attempt runs on. */
  version: string;
  /** The registered prompt's own version, without its craft notes: only a release changes it. */
  base: string;
}

export interface StopEvidence {
  task: { agent: string; action: string };
  /** Why it was handed to a person, as its escalation recorded it; null when none was recorded. */
  reason: string | null;
  /** The attempts of the round that stopped (since the step was last queued), newest first. */
  runs: StopRun[];
  /** The attempts of earlier rounds, newest first: how often it has failed this way before. */
  earlier: StopRun[];
  /** Where the newest attempt's step stands now; null when this build has no such step. */
  step: StepNow | null;
  /** When the model provider last answered any agent. */
  providerAnsweredAt: Date | null;
  /** When a call to the model provider last failed, for any agent. */
  providerFailedAt: Date | null;
  /** When the step stopped. */
  stoppedAt: Date | null;
  now: Date;
}

export interface Diagnosis {
  playbook: string;
  cause: HealthCause;
  explanation: string;
  retry: RetryVerdict | null;
  retryNote: string | null;
  /** The server setting at fault, by name, when the cause is one. */
  setting: string | null;
}

/** How recent a provider failure has to be to read as "failing now". */
export const PROVIDER_FAILING_WINDOW_MS = 10 * MINUTE_MS;

function diagnosis(
  playbook: string,
  cause: HealthCause,
  retry: RetryVerdict | null,
  explanation: string,
  setting: string | null = null,
): Diagnosis {
  return { playbook, cause, explanation, retry, retryNote: null, setting };
}

/** The first rule an attempt broke, as a sentence without its trailing stop. */
function firstRule(issues: readonly Issue[]): string | null {
  const message = issues[0]?.message.trim().replace(/[.\s]+$/u, "");
  return message ? message : null;
}

/** What an attempt failed on, whatever its sentences said: its rule codes, else the paths. */
function signature(run: StopRun): string {
  // "" is a rule about the answer as a whole (not valid JSON, say): still the same rule each time.
  const parts = run.issues.map(
    (issue) => issue.code ?? (issue.path === "" ? "(whole)" : issue.path),
  );
  return [...new Set(parts)].sort().join("|");
}

/** The newest attempts that failed the same way of failing (outcome) at the same step. */
function streakOf(runs: readonly StopRun[]): StopRun[] {
  const [last] = runs;
  if (!last) return [];
  const streak: StopRun[] = [];
  for (const run of runs) {
    if (run.outcome !== last.outcome || run.agent !== last.agent || run.action !== last.action) {
      break;
    }
    streak.push(run);
  }
  return streak;
}

const STEP_NAME: Readonly<Record<string, string>> = {
  "VISUAL_DIRECTOR.design": "the motion design",
  "VISUAL_DIRECTOR.designReview": "the review of the motion design",
  "VISUAL_DIRECTOR.review": "the review of the pictures",
};

function stepName(run: Pick<StopRun, "agent" | "action"> | undefined): string {
  return (run && STEP_NAME[`${run.agent}.${run.action}`]) ?? "this step";
}

function capitalised(text: string): string {
  return `${text[0]?.toUpperCase() ?? ""}${text.slice(1)}`;
}

/* ─── the model provider ────────────────────────────────────────────────────────────────────── */

function providerDiagnosis(evidence: StopEvidence): Diagnosis {
  const [last] = evidence.runs;
  // The status travels as a code on the attempt's error (the runner sets it), not in its words.
  const status = providerStatusOf(last?.issues[0]);
  if (status === 401 || status === 403) {
    return diagnosis(
      "provider.key-refused",
      "setting",
      "cannot",
      `The model provider refused the server's key (HTTP ${status}). Nothing passes until ANTHROPIC_API_KEY is corrected in the server's settings and the server is restarted.`,
      "ANTHROPIC_API_KEY",
    );
  }
  if (status === 404) {
    return diagnosis(
      "provider.model-unknown",
      "setting",
      "cannot",
      "The model provider does not know the model this server asks for (HTTP 404). Nothing passes until ANTHROPIC_MODEL names a model the key can use and the server is restarted.",
      "ANTHROPIC_MODEL",
    );
  }
  // A stop from before statuses were kept as codes: the runner escalated with API_ERROR only
  // for a request the provider rejected, so that is what this is, whatever happened since.
  const rejectedBeforeCodes = status === null && evidence.reason === "API_ERROR";
  if (status === 400 || status === 413 || status === 422 || rejectedBeforeCodes) {
    return diagnosis(
      "provider.request-rejected",
      "unknown",
      "unlikely",
      `The model provider rejected the request itself${status === null ? "" : ` (HTTP ${status})`}, not for load. Retry sends the same request. The provider's own words are in the step's message: if they are about the account (its credit, its limits), that is what to fix; otherwise it needs a developer to look at what was sent.`,
    );
  }
  const failedAt = last?.createdAt ?? evidence.stoppedAt;
  const answeredSince =
    failedAt !== null &&
    evidence.providerAnsweredAt !== null &&
    evidence.providerAnsweredAt.getTime() > failedAt.getTime();
  if (answeredSince) {
    return diagnosis(
      "provider.back",
      "work",
      "should_pass",
      "The model provider failed or was overloaded when this ran, and it has answered other work since. Nothing is wrong with this step.",
    );
  }
  const failingNow =
    evidence.providerFailedAt !== null &&
    evidence.now.getTime() - evidence.providerFailedAt.getTime() < PROVIDER_FAILING_WINDOW_MS;
  return failingNow
    ? diagnosis(
        "provider.down-now",
        "work",
        "may_pass",
        "The model provider failed within the last few minutes and has not answered anything since. Nothing is wrong with this step. Wait a little, then Retry.",
      )
    : diagnosis(
        "provider.was-down",
        "work",
        "may_pass",
        "The model provider failed when this ran. Nothing has been asked of it since, so it is not known whether it is back. Nothing is wrong with this step, and Retry will tell.",
      );
}

/* ─── rules ─────────────────────────────────────────────────────────────────────────────────── */

function rulesDiagnosis(evidence: StopEvidence): Diagnosis {
  const [last] = evidence.runs;
  const what = stepName(last);

  // The step is not what it was when it stopped: this stop has not been tried on what it runs on
  // now. That it changed, or passed somewhere else since, says nothing about this stop's input,
  // so the verdict stays "may". A different registered prompt means a release changed the step;
  // the same prompt with other notes means its craft notes changed (the team taught it
  // something, or a release edited them).
  if (last && evidence.step && evidence.step.version !== last.promptVersion) {
    const release = !last.promptVersion.startsWith(evidence.step.base);
    return diagnosis(
      release ? "step.rules-changed" : "step.notes-changed",
      "work",
      "may_pass",
      `${capitalised(what)} changed after it failed: ${release ? "a release changed its rules or instructions" : "its craft notes changed"}. This stop has not been tried on what the step runs on now, and Retry is how to find out.`,
    );
  }

  const streak = streakOf([...evidence.runs, ...evidence.earlier]);
  const newest = streak[0];
  const rule = newest ? firstRule(newest.issues) : null;
  const signatures = new Set(streak.map(signature));
  const sameEveryTime = streak.length >= 3 && signatures.size === 1 && !signatures.has("");
  const rounds = Math.max(1, streak.filter((run) => run.attempt === 1).length);
  if (sameEveryTime && rounds >= 2) {
    return diagnosis(
      "rules.same-failure-again",
      "code",
      "unlikely",
      `${capitalised(what)} has failed the same way ${streak.length} times over ${rounds} rounds${rule ? `: ${rule}` : ""}. Either what it is given cannot meet its rules, or two rules contradict each other. It needs a developer to look.`,
    );
  }
  if (sameEveryTime) {
    return diagnosis(
      "rules.same-failure",
      "work",
      "may_pass",
      `The agent broke the same rule on all ${streak.length} attempts${rule ? `: ${rule}` : ""}. Retry starts it afresh. If it stops the same way again, it will not pass without a change to what it is given.`,
    );
  }
  return diagnosis(
    "rules.broken",
    "work",
    "may_pass",
    `The agent's answers kept breaking its rules, not the same one each time${rule ? ` (last: ${rule})` : ""}. Retry starts it afresh.`,
  );
}

/* ─── reasons a hand-off names itself ───────────────────────────────────────────────────────── */

type Playbook = (evidence: StopEvidence) => Diagnosis;

/**
 * Hand-offs the orchestrator names itself. These decide on their own: whatever the step's
 * attempts did before, this is why it stands stopped now.
 */
const HAND_OFF_PLAYBOOKS: Readonly<Record<string, Playbook>> = {
  INVALID_INPUT: () =>
    diagnosis(
      "input.rejected",
      "code",
      "cannot",
      "The app built a request that this step's own rules reject before the model is even called. Retry rebuilds the same request from the same records. This is a fault in the code and needs a release.",
    ),
  STUCK: () =>
    // Two stalls in a row are not a one-off, and work running elsewhere says little about this
    // step's queue: never more than "may".
    diagnosis(
      "step.stalled",
      "work",
      "may_pass",
      "The step stalled twice with no worker running it. That is what a restart in the middle of it looks like, and also what a queue that no worker is reading looks like. Nothing is wrong with the work itself. If Retry stalls too, the workers are the cause, and an Admin can see what is waiting under Developer, Health.",
    ),
  WEAK_TAKES: () =>
    diagnosis(
      "visuals.weak-takes",
      "work",
      "may_pass",
      "The reviewer rejected every take of at least one shot. Keep the best takes to send the post on as it is, or Retry to have the shots made again.",
    ),
  WEAK_DESIGN: () =>
    diagnosis(
      "design.weak",
      "work",
      "may_pass",
      "The motion design was still weak after its revisions. Retry composes it again from the start.",
    ),
  BANNED_WORDS: () =>
    diagnosis(
      "copy.banned-words",
      "work",
      "may_pass",
      "The result used words the client has banned. Retry writes it again. If it keeps happening, the brief or the client's banned words need a look.",
    ),
  VIDEO_ASSEMBLY_FAILED: () =>
    diagnosis(
      "video.assembly-failed",
      "unknown",
      "may_pass",
      "Joining the video's scenes failed on this server. If it was a one-off (the server was busy or restarting), Retry passes. If it fails again, the video engine on this server is the cause, and an Admin can read why under Developer, Health.",
    ),
  FRAME_RENDER_FAILED: () =>
    diagnosis(
      "frames.render-failed",
      "unknown",
      "may_pass",
      "Drawing one of the post's frames failed on this server. If it was a one-off, Retry passes. If it fails again it is a fault to report.",
    ),
  NO_MASTERS: () =>
    diagnosis(
      "variants.no-masters",
      "work",
      "may_pass",
      "The post has no finished pictures to cut its platform versions from. Retry once its pictures are ready.",
    ),
};

const FAILED_JOB = diagnosis(
  "step.job-failed",
  "unknown",
  "may_pass",
  "The step ended in an error, not on one of its rules; its message says what. If the cause was passing (an outage, a restart), Retry passes. If it stops the same way again, it will not pass without a change.",
);

/** The outcomes the runner escalates with, when the escalation's reason is one. */
function outcomeOfReason(reason: string | null): StopOutcome | null {
  return reason === "API_ERROR" ||
    reason === "REFUSED" ||
    reason === "TRUNCATED" ||
    reason === "INVALID_OUTPUT"
    ? reason
    : null;
}

/** What it costs to press Retry, when that should be known first. */
function retryNoteOf(task: StopEvidence["task"]): string | null {
  return task.agent === "VISUAL_DIRECTOR" && task.action === "direct"
    ? "Retry has every shot of this post made again, which uses the image provider again."
    : null;
}

/** The playbook for a stopped step, or null when none knows this failure. */
export function diagnoseStop(evidence: StopEvidence): Diagnosis | null {
  const found = match(evidence);
  if (!found) return null;
  return found.retry === null ? found : { ...found, retryNote: retryNoteOf(evidence.task) };
}

function match(evidence: StopEvidence): Diagnosis | null {
  const { reason } = evidence;
  const handOff = reason === null ? undefined : HAND_OFF_PLAYBOOKS[reason];
  if (handOff) return handOff(evidence);

  // Otherwise the round's newest attempt says how it failed; with none, the reason does.
  const [last] = evidence.runs;
  const outcome = last && last.outcome !== "OK" ? last.outcome : outcomeOfReason(reason);
  switch (outcome) {
    case "API_ERROR":
      return providerDiagnosis(evidence);
    case "REFUSED":
      return diagnosis(
        "model.refused",
        "work",
        "unlikely",
        "The model refused to answer this request. Retry sends the same request. What it was given (the brief, the script) has to change first.",
      );
    case "TRUNCATED":
      return diagnosis(
        "model.cut-off",
        "code",
        "unlikely",
        "The answer was cut off at the step's output limit. The same work produces an answer of the same length, so the limit for this step has to be raised in code.",
      );
    case "INVALID_OUTPUT":
      return rulesDiagnosis(evidence);
    case "OK":
    case null:
      // No attempt of this round failed: the job itself ended in an error, or nothing is known.
      return reason === "FAILED" ? FAILED_JOB : null;
  }
}
