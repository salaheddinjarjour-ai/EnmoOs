import { z } from "zod";
import { AdapterOutput } from "./contracts/adapter";
import { CopywriterOutput } from "./contracts/copywriter";
import { ManagerQaOutput } from "./contracts/manager";
import { StrategistOutput } from "./contracts/strategist";
import { VisualDirectOutput } from "./contracts/visual-director";
import { Id, IsoDateTime, NamedRef } from "./dto/common";
import { AgentName, PipelineAction, PLATFORM_LABEL } from "./enums";

/*
 * A campaign's record, for the people watching it: what each agent produced and what happened,
 * in order. Everything here is read from rows the system stored as it worked (tasks and their
 * outputs, plans, approvals, renders). Nothing is written for the reader's benefit: there is no
 * narration, no model reasoning and no estimate of progress, so a quiet campaign shows a short
 * record and not a busy-looking one.
 */

/* ─── What a finished task produced, in a line ───────────────────────── */

export interface OutputSummary {
  title: string;
  detail: string | null;
}

const DETAIL_MAX_CHARS = 220;

/** One line of at most `max` characters, cut with an ellipsis. */
export function oneLine(text: string, max = DETAIL_MAX_CHARS): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length <= max ? line : `${line.slice(0, max - 1).trimEnd()}…`;
}

function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * One line (and an optional second) saying what a finished task's stored output holds. The words
 * are the output's own: a caption's opening, a verdict, a count of what is in it. An output this
 * code can't read (an older shape) gives null, and the record then says only that the task
 * finished.
 */
export function summariseOutput(action: PipelineAction, output: unknown): OutputSummary | null {
  switch (action) {
    case "strategy": {
      const parsed = StrategistOutput.safeParse(output);
      if (!parsed.success) return null;
      const { pillars, angles } = parsed.data;
      return {
        title: `${count(pillars.length, "content pillar")}, ${count(angles.length, "angle")}`,
        detail: oneLine(pillars.map((pillar) => pillar.name).join(" · ")),
      };
    }
    case "write": {
      const parsed = CopywriterOutput.safeParse(output);
      if (!parsed.success) return null;
      const { caption, script, slides } = parsed.data;
      const shape = script
        ? `Script: ${count(script.scenes.length, "scene")}, ${count(Math.round(script.totalDurationSec), "second")}`
        : slides
          ? `Carousel: ${count(slides.length, "slide")}`
          : "Caption";
      return { title: shape, detail: oneLine(caption) || null };
    }
    case "direct": {
      const parsed = VisualDirectOutput.safeParse(output);
      if (!parsed.success) return null;
      const { shots } = parsed.data;
      const videos = shots.filter((shot) => shot.kind === "VIDEO").length;
      const images = shots.length - videos;
      const parts = [
        ...(videos > 0 ? [count(videos, "video shot")] : []),
        ...(images > 0 ? [count(images, "image shot")] : []),
      ];
      return { title: `${parts.join(" and ")} planned`, detail: null };
    }
    case "adapt": {
      const parsed = AdapterOutput.safeParse(output);
      if (!parsed.success) return null;
      const platforms = [...new Set(parsed.data.variants.map((variant) => variant.platform))];
      return {
        title: `${count(parsed.data.variants.length, "platform version")}`,
        detail: platforms.map((platform) => PLATFORM_LABEL[platform]).join(" · ") || null,
      };
    }
    case "qa": {
      const parsed = ManagerQaOutput.safeParse(output);
      if (!parsed.success) return null;
      const { verdict, issues, summaryForReviewer } = parsed.data;
      return {
        // The verdict as stored. What happened to the post next is another record: a post with
        // issues still goes to people once its one automatic revision is used up, and a clean
        // verdict can still be held back by a rule the code checks.
        title:
          verdict === "pass"
            ? "Checked: no issues found"
            : `Checked: found ${count(issues.length, "issue")}`,
        detail: oneLine(summaryForReviewer) || null,
      };
    }
  }
}

/* ─── Agent results ──────────────────────────────────────────────────── */

/** "stopped": the campaign was archived with work of this agent unfinished. */
export const AgentResultState = z.enum([
  "waiting",
  "working",
  "done",
  "needs_attention",
  "stopped",
]);
export type AgentResultState = z.infer<typeof AgentResultState>;

export const AgentResultItem = z.object({
  taskId: Id,
  action: PipelineAction,
  /** The post it is about; null for work on the whole campaign (the strategy). */
  postRef: z.string().nullable(),
  title: z.string(),
  detail: z.string().nullable(),
  finishedAt: IsoDateTime,
});
export type AgentResultItem = z.infer<typeof AgentResultItem>;

export const AgentResultDto = z.object({
  agent: AgentName,
  state: AgentResultState,
  /** Its tasks in the approved plan, revisions and cancelled ones included. */
  total: z.int().nonnegative(),
  done: z.int().nonnegative(),
  /** Tasks an agent is on right now. */
  running: z.int().nonnegative(),
  /** Tasks that failed or were handed to a person. */
  stuck: z.int().nonnegative(),
  /** Tasks held until the day's AI allowance resets. */
  waitingForBudget: z.int().nonnegative(),
  /** Tasks stopped when the campaign was archived. */
  cancelled: z.int().nonnegative(),
  /** What its finished tasks produced, the newest version of each task first by plan order. */
  outputs: z.array(AgentResultItem),
});
export type AgentResultDto = z.infer<typeof AgentResultDto>;

/** What was decided along the way, each from a stored record. */
export const CampaignDecisions = z.object({
  /** Gaps the Manager filled itself when it read the brief (Brief.assumptions). */
  assumptions: z.array(z.string()),
  /**
   * What the Manager's check sent back to a specialist: one entry per revision that was started
   * with the check's feedback (the opening of that feedback). A verdict alone is not listed.
   */
  sentBack: z.array(z.object({ postRef: z.string().nullable(), problem: z.string() })),
  /** Earlier findings about this client recorded as applied in this campaign. */
  learningsApplied: z.int().nonnegative(),
});
export type CampaignDecisions = z.infer<typeof CampaignDecisions>;

/** GET /v1/campaigns/:id/results */
export const CampaignResultsResponse = z.object({
  /** False until a plan is approved: there is no work to show before that. */
  started: z.boolean(),
  agents: z.array(AgentResultDto),
  decisions: CampaignDecisions,
});
export type CampaignResultsResponse = z.infer<typeof CampaignResultsResponse>;

/* ─── Recorded activity ──────────────────────────────────────────────── */

export const ActivityKind = z.enum([
  "brief_started",
  "brief_confirmed",
  "plan_proposed",
  "plan_approved",
  /** A small plan that started on its own: nobody signed it off, and nobody is named. */
  "plan_started",
  "task_started",
  "task_finished",
  "task_stuck",
  /** A render was queued for the image provider. How it ended is in the detail. */
  "render_queued",
  "sent_for_approval",
  "approved",
  "changes_requested",
]);
export type ActivityKind = z.infer<typeof ActivityKind>;

export const ActivityEventDto = z.object({
  /**
   * "<kind>:<row id>". A task's events describe its latest attempt: when a task is run again,
   * its earlier start and hand-over are replaced by the new ones.
   */
  id: z.string(),
  at: IsoDateTime,
  kind: ActivityKind,
  /** The agent whose work it is; null for a person's action. */
  agent: AgentName.nullable(),
  /** The person who did it; null for the system's own steps. */
  actor: NamedRef.nullable(),
  postRef: z.string().nullable(),
  title: z.string(),
  detail: z.string().nullable(),
  /** The task behind a task event, for opening its full record. */
  taskId: Id.nullable(),
  /** How long a finished task ran. */
  durationMs: z.int().nonnegative().nullable(),
  /** A render the test server drew: a stand-in, not a real picture or video. */
  standIn: z.boolean(),
});
export type ActivityEventDto = z.infer<typeof ActivityEventDto>;

export const ACTIVITY_MAX_EVENTS = 400;

/** GET /v1/campaigns/:id/activity — oldest first. */
export const CampaignActivityResponse = z.object({
  events: z.array(ActivityEventDto),
  /** True when the campaign has more recorded events than ACTIVITY_MAX_EVENTS; the newest are kept. */
  truncated: z.boolean(),
});
export type CampaignActivityResponse = z.infer<typeof CampaignActivityResponse>;
