import type { PostStatus } from "@enmo/db";

/*
 * The Manager's report when the team's work settles: what is done, what it needs from the person
 * (three things at most, numbered) and three notes at most. Built from the post rows, not by a
 * model, so it can't say something is ready that isn't.
 */

export const REPORT_MAX_ASKS = 3;
export const REPORT_MAX_NOTES = 3;
const REASON_MAX_CHARS = 120;

export interface ReportPost {
  ref: string;
  status: PostStatus;
  needsAttention: boolean;
  attentionReason: string | null;
}

export interface ReportInput {
  posts: readonly ReportPost[];
  /** Posts that reached approval since the last report. */
  newlyReady: readonly string[];
  /** Posts with an open approval round, new or not. */
  pending: readonly string[];
  /** Pending posts whose visuals are stand-ins, which can't be approved. */
  placeholders: readonly string[];
  /** Tasks waiting behind a stuck one. */
  onHold: number;
}

/** Where a post really is in the team's hands: a revision queued behind a stuck task is not. */
const MAKING: ReadonlySet<PostStatus> = new Set(["DRAFTING", "VISUALIZING", "ADAPTING", "QA"]);

function list(refs: readonly string[]): string {
  if (refs.length <= 1) return refs.join("");
  return `${refs.slice(0, -1).join(", ")} and ${refs.at(-1)}`;
}

function firstSentence(reason: string | null): string {
  const text = (reason ?? "it hit a problem").trim();
  const sentence = /^.+?[.!?](?:\s|$)/su.exec(text)?.[0].trim() ?? text;
  const short =
    sentence.length > REASON_MAX_CHARS ? `${sentence.slice(0, REASON_MAX_CHARS - 1)}…` : sentence;
  return short.replace(/[.!?…]+$/u, "");
}

function isStuck(post: ReportPost): boolean {
  return post.status === "FAILED" || post.needsAttention;
}

/** The report, or null when there is nothing a person would want to hear about. */
export function managerReport(input: ReportInput): string | null {
  const stuck = input.posts.filter(isStuck);
  if (input.newlyReady.length === 0 && stuck.length === 0) return null;

  const stuckRefs = new Set(stuck.map((post) => post.ref));
  const held = new Set(input.placeholders);
  const open = input.pending.filter((ref) => !stuckRefs.has(ref));
  const approvable = open.filter((ref) => !held.has(ref));
  const placeholders = open.filter((ref) => held.has(ref));
  const ready = input.newlyReady.filter((ref) => !stuckRefs.has(ref) && !held.has(ref));
  const drafted = input.newlyReady.filter((ref) => !stuckRefs.has(ref) && held.has(ref));
  const making = input.posts.filter((post) => !isStuck(post) && MAKING.has(post.status));

  const parts: string[] = [];
  if (ready.length > 0) {
    if (ready.length === input.posts.length && ready.length > 1) {
      parts.push(`Done: all ${ready.length} posts are ready for you.`);
    } else {
      parts.push(`Done: ${list(ready)} ${ready.length === 1 ? "is" : "are"} ready for you.`);
    }
  }
  if (drafted.length > 0) {
    parts.push(
      `${list(drafted)} ${drafted.length === 1 ? "is" : "are"} drafted, with stand-in visuals.`,
    );
  }
  const done = parts.join(" ") || "Nothing new is ready yet.";

  const asks: string[] = [];
  if (approvable.length > 0) asks.push(`Approve or change ${list(approvable)}.`);
  if (placeholders.length > 0) {
    asks.push(
      `Request changes on ${list(placeholders)}: the visuals are placeholders, so they can't be approved.`,
    );
  }
  for (const post of stuck) {
    if (asks.length === REPORT_MAX_ASKS - 1 && stuck.indexOf(post) < stuck.length - 1) {
      const rest = stuck.slice(stuck.indexOf(post)).map((row) => row.ref);
      asks.push(`Look at ${list(rest)}: they got stuck.`);
      break;
    }
    if (asks.length >= REPORT_MAX_ASKS) break;
    asks.push(`Look at ${post.ref}: ${firstSentence(post.attentionReason)}.`);
  }

  const notes: string[] = [];
  if (making.length > 0) {
    notes.push(`Still being made: ${list(making.map((post) => post.ref))}.`);
  }
  if (input.onHold > 0) {
    notes.push(
      `${input.onHold} ${input.onHold === 1 ? "step is" : "steps are"} on hold until that is sorted.`,
    );
  }

  return [
    done,
    asks.length > 0
      ? `From you:\n${asks.map((ask, index) => `${index + 1}. ${ask}`).join("\n")}`
      : null,
    notes.length > 0
      ? `Also:\n${notes
          .slice(0, REPORT_MAX_NOTES)
          .map((note) => `- ${note}`)
          .join("\n")}`
      : null,
  ]
    .filter(Boolean)
    .join("\n\n");
}
