import type { AgentTask, ApprovalRequest, DbClient, DbTransaction, Post } from "@enmo/db";
import {
  ACTION_AGENT,
  type BannedWordHit,
  type Feedback,
  type FeedbackTarget,
  type PerPostAction,
  type PipelineAction,
  type QaIssue,
} from "@enmo/shared";
import { cancelOpenRounds } from "./approval-round";
import type { EventBatch } from "./events";
import { requireTransition } from "./post-status";
import { cancelScheduledForPost, type PublishCancelReason } from "./publishing";

/*
 * Routing feedback back to the agents (DESIGN §D "Request Changes"). A human's REQUEST_CHANGES or
 * a QA "revise" appends a revision subgraph to the post's graph: one task per action to redo,
 * nodeKey "<planned node>.r<N>" (N = the post's new revision), chained, ending in QA, which opens
 * the next approval round. The first task carries the feedback byte-for-byte; the agent input is
 * built from it (AgentTask.feedback → CopywriterInput.revision.feedback). The Visual Director's
 * `direct` and the Adapter's `adapt` carry it too when they aren't first: a visual note ("the
 * headline hides the cup") must reach whichever of them acts on it verbatim as well
 * (AgentTask.feedback → VisualDirectInput.feedback, AdapterInput.feedback).
 *
 * The post's takes follow its copy: one per scene or slide. A COPY revision whose new copy adds or
 * drops one gets a direct.rN spliced in after its write (spliceDirectAfter), and a human copy edit
 * that does the same goes back through the Visual Director (routeVisualRevision), so no round opens
 * on visuals that no longer match the copy. Likewise the Adapter's frames carry the copy's words:
 * an edit that changes them goes back through the Adapter (routeLayoutRevision).
 */

/**
 * What a revision re-runs: a reviewer's target (FeedbackTarget), or LAYOUT for the Adapter alone
 * (QA issues only it can fix, or a copy edit that changed the words on the frames).
 */
export type RevisionTarget = FeedbackTarget | "LAYOUT";

const REDO_BY_TARGET: Readonly<Record<RevisionTarget, readonly PerPostAction[]>> = {
  COPY: ["write", "adapt", "qa"],
  VISUAL: ["direct", "adapt", "qa"],
  BOTH: ["write", "direct", "adapt", "qa"],
  LAYOUT: ["adapt", "qa"],
};

/** Specialists that take a revision's feedback wherever they sit in its chain. */
const FEEDBACK_ACTIONS: ReadonlySet<PerPostAction> = new Set(["direct", "adapt"]);

/**
 * The actions a revision re-runs, limited to the enabled pipeline. A VISUAL change with no Visual
 * Director in the pipeline yet (Phase 2), or a LAYOUT change with no Adapter, re-runs the copy
 * chain, so the feedback still reaches an agent and a new approval round.
 */
export function revisionActions(
  target: RevisionTarget,
  enabledActions: readonly PipelineAction[],
): PerPostAction[] {
  const enabled = new Set(enabledActions);
  const effective =
    (target === "VISUAL" && !enabled.has("direct")) ||
    (target === "LAYOUT" && !enabled.has("adapt"))
      ? "COPY"
      : target;
  const chain = REDO_BY_TARGET[effective].filter((action) => enabled.has(action));
  // Whatever else is disabled, a revision always ends in QA (it opens the next round).
  return chain.at(-1) === "qa" ? chain : [...chain, "qa"];
}

/**
 * Which specialists a QA verdict sends the post back to. The copy and visual chains re-run the
 * Adapter too, so ADAPTER issues ride along with them; alone, they re-run just the Adapter.
 */
export function qaRevisionTarget(issues: readonly QaIssue[]): RevisionTarget {
  const copy = issues.some((issue) => issue.target === "COPYWRITER");
  const visual = issues.some((issue) => issue.target === "VISUAL_DIRECTOR");
  const layout = issues.some((issue) => issue.target === "ADAPTER");
  if (copy && visual) return "BOTH";
  if (visual) return "VISUAL";
  return layout && !copy ? "LAYOUT" : "COPY";
}

/** Banned-word hits in the copy as QA issues for the Copywriter, one per hit. */
export function bannedWordIssues(hits: readonly BannedWordHit[]): QaIssue[] {
  return hits.map((hit) => ({
    target: "COPYWRITER" as const,
    field: hit.path || "copy",
    problem: `Uses the banned term "${hit.term}" ("${hit.match}").`,
    instruction: `Rewrite ${hit.path || "the copy"} without "${hit.term}".`,
  }));
}

/** QA's instructions as the revision feedback the specialist reads. */
export function qaFeedbackText(issues: readonly QaIssue[], summary: string): string {
  if (issues.length === 0) return summary;
  return issues
    .map((issue) => `${issue.field}: ${issue.problem} → ${issue.instruction}`)
    .join("\n");
}

export interface RevisionRequest {
  graphId: string;
  post: Pick<Post, "id" | "ref">;
  /** The post's new revision number. */
  revision: number;
  target: RevisionTarget;
  /** Null for a Vault regenerate without an instruction. */
  feedback: Feedback | null;
  enabledActions: readonly PipelineAction[];
}

/**
 * How a revision task of the post is keyed: "<planned node>.r<N>", or "<first planned node>-<action>
 * .r<N>" for an action the plan didn't have (a Visual Director the pipeline has gained since).
 */
async function revisionNodeKeys(
  tx: DbTransaction,
  graphId: string,
  post: Pick<Post, "id" | "ref">,
): Promise<(action: PerPostAction, revision: number) => string> {
  const planned = await tx.agentTask.findMany({
    where: { graphId, postId: post.id, revision: 0 },
    select: { nodeKey: true, action: true },
    orderBy: { createdAt: "asc" },
  });
  const plannedKey = new Map(planned.map((task) => [task.action, task.nodeKey]));
  const anchor = planned[0]?.nodeKey ?? post.ref;
  return (action, revision) => `${plannedKey.get(action) ?? `${anchor}-${action}`}.r${revision}`;
}

/** Appends the revision chain as PENDING tasks; advance() queues its first task. */
export async function appendRevision(
  tx: DbTransaction,
  request: RevisionRequest,
): Promise<AgentTask[]> {
  const nodeKey = await revisionNodeKeys(tx, request.graphId, request.post);
  const created: AgentTask[] = [];
  for (const action of revisionActions(request.target, request.enabledActions)) {
    const previous = created.at(-1);
    created.push(
      await tx.agentTask.create({
        data: {
          graphId: request.graphId,
          nodeKey: nodeKey(action, request.revision),
          agent: ACTION_AGENT[action],
          action,
          postId: request.post.id,
          dependsOn: previous ? [previous.id] : [],
          revision: request.revision,
          ...(request.feedback && (!previous || FEEDBACK_ACTIONS.has(action))
            ? { feedback: request.feedback }
            : {}),
        },
      }),
    );
  }
  return created;
}

/**
 * Splices direct.rN into `write`'s revision chain right after it, unless the chain already has one:
 * the tasks that waited on the write wait on the Visual Director instead. For a COPY revision whose
 * rewritten copy no longer has the scenes or slides the post's takes fill (DESIGN §C "one shot per
 * scene, per slide"): the Visual Director re-plans against the new copy before QA sees the post.
 * It carries no feedback: the reviewer's words were for the Copywriter, the new copy is the brief.
 */
export async function spliceDirectAfter(
  tx: DbTransaction,
  write: Pick<AgentTask, "id" | "graphId" | "postId" | "revision">,
  post: Pick<Post, "id" | "ref">,
): Promise<AgentTask | null> {
  const chain = await tx.agentTask.findMany({
    where: { graphId: write.graphId, postId: post.id, revision: write.revision },
  });
  if (chain.some((task) => task.action === "direct")) return null;
  const nodeKey = await revisionNodeKeys(tx, write.graphId, post);
  const direct = await tx.agentTask.create({
    data: {
      graphId: write.graphId,
      nodeKey: nodeKey("direct", write.revision),
      agent: ACTION_AGENT.direct,
      action: "direct",
      postId: post.id,
      dependsOn: [write.id],
      revision: write.revision,
    },
  });
  for (const next of chain.filter((task) => task.dependsOn.includes(write.id))) {
    await tx.agentTask.update({
      where: { id: next.id },
      data: { dependsOn: next.dependsOn.map((id) => (id === write.id ? direct.id : id)) },
    });
  }
  return direct;
}

interface RevisionReopen {
  postId: string;
  graphId: string;
  enabledActions: readonly PipelineAction[];
  now: Date;
  /** Collects the publish.updated of each PublishJob the revision cancels. */
  events: EventBatch;
  /** Why its scheduled publishing is called off. */
  cancelReason: PublishCancelReason;
}

export interface VisualRevisionRequest extends RevisionReopen {
  /** For the Visual Director, verbatim: a Vault instruction; null when there is none. */
  feedback: Feedback | null;
}

export interface Revision {
  post: Post;
  /** The rounds it cancelled (open, or approved and not yet published). */
  cancelled: ApprovalRequest[];
  /** The revision chain, first task first. */
  tasks: AgentTask[];
}

export interface VisualRevision extends Revision {
  /** The revision chain's direct task. */
  direct: AgentTask;
}

/**
 * Sends a planned post that waits on (or is past) its approval back to the agents: its open or
 * approved rounds and scheduled PublishJobs are cancelled, the post goes to CHANGES_REQUESTED with
 * revision + 1, and the `target` chain is appended with `feedback` on its first task; QA opens the
 * next round. The caller holds the campaign, round and post locks (locks.ts) and has checked the
 * post waits on or is past its approval (PENDING_APPROVAL, APPROVED or SCHEDULED); advance()
 * queues the chain once committed.
 */
async function reopenForRevision(
  tx: DbTransaction,
  request: RevisionReopen & { target: RevisionTarget; feedback: Feedback | null },
): Promise<Revision> {
  const cancelled = await cancelOpenRounds(tx, request.postId, request.now);
  await cancelScheduledForPost(tx, request.events, request.postId, request.cancelReason);
  const { status } = await tx.post.findUniqueOrThrow({
    where: { id: request.postId },
    select: { status: true },
  });
  if (status !== "PENDING_APPROVAL") {
    await requireTransition(tx, request.postId, "PENDING_APPROVAL");
  }
  const post = await requireTransition(tx, request.postId, "CHANGES_REQUESTED", {
    revision: { increment: 1 },
    approvedAt: null,
    needsAttention: false,
    attentionReason: null,
    qaNotes: null,
  });
  const tasks = await appendRevision(tx, {
    graphId: request.graphId,
    post,
    revision: post.revision,
    target: request.target,
    feedback: request.feedback,
    enabledActions: request.enabledActions,
  });
  return { post, cancelled, tasks };
}

/**
 * reopenForRevision through the Visual Director: a VISUAL chain (direct.rN → [adapt] → qa.rN)
 * whose direct carries `feedback`, with the Visual Director in it even when the pipeline has
 * dropped it since. For a Vault regenerate, and for a copy edit that changed the scenes or slides
 * the post's takes fill.
 */
export async function routeVisualRevision(
  tx: DbTransaction,
  request: VisualRevisionRequest,
): Promise<VisualRevision> {
  const actions: PipelineAction[] = request.enabledActions.includes("direct")
    ? [...request.enabledActions]
    : [...request.enabledActions, "direct"];
  const revision = await reopenForRevision(tx, {
    ...request,
    target: "VISUAL",
    enabledActions: actions,
  });
  const direct = revision.tasks.find((task) => task.action === "direct");
  if (!direct)
    throw new Error(`The visual revision of post ${revision.post.id} has no direct task`);
  return { ...revision, direct };
}

/**
 * reopenForRevision through the Adapter: a LAYOUT chain (adapt.rN → qa.rN) without feedback, with
 * the Adapter in it even when the pipeline has dropped it since. For a copy edit that changed the
 * words the post's frames carry (slide headlines, on-screen text, scene overlays): the frames are
 * cut again from the new copy before a round opens on them.
 */
export function routeLayoutRevision(tx: DbTransaction, request: RevisionReopen): Promise<Revision> {
  const actions: PipelineAction[] = request.enabledActions.includes("adapt")
    ? [...request.enabledActions]
    : [...request.enabledActions, "adapt"];
  return reopenForRevision(tx, {
    ...request,
    target: "LAYOUT",
    feedback: null,
    enabledActions: actions,
  });
}

export interface CopyRevisionRequest extends RevisionReopen {
  /** What the Copywriter must fix, as QA would word it. */
  issues: readonly QaIssue[];
  /** The feedback when there are no issues to list. */
  summary: string;
}

/**
 * reopenForRevision through the Copywriter: a COPY chain (write.rN → [adapt] → qa.rN) carrying
 * the issues as QA feedback. For copy an automated check refused after approval (the publish
 * guard's banned words), which, like QA's gate, must not go back to reviewers unchanged.
 */
export function routeCopyRevision(
  tx: DbTransaction,
  request: CopyRevisionRequest,
): Promise<Revision> {
  return reopenForRevision(tx, {
    ...request,
    target: "COPY",
    feedback: {
      verbatim: qaFeedbackText(request.issues, request.summary),
      source: "QA",
      decisionId: null,
    },
  });
}

/** The graph the post's planned tasks belong to, or null for a post outside any plan. */
export async function plannedGraphOf(
  db: DbClient | DbTransaction,
  postId: string,
): Promise<string | null> {
  const task = await db.agentTask.findFirst({
    where: { postId },
    orderBy: { createdAt: "asc" },
    select: { graphId: true },
  });
  return task?.graphId ?? null;
}

/** The graph the post's planned tasks belong to. */
export async function graphOfPost(tx: DbTransaction, postId: string): Promise<string> {
  const graphId = await plannedGraphOf(tx, postId);
  if (!graphId) throw new Error(`Post ${postId} has no tasks to revise`);
  return graphId;
}

export interface HumanChangeRequest {
  postId: string;
  decisionId: string;
  /** Verbatim, exactly as the reviewer typed it. */
  feedback: string;
  /**
   * Whose words these are: the teammate's own (the default), or a client's comment the teammate
   * sent on, which the agents treat as outside text (prompts/shared.ts CLIENT_FEEDBACK_RULE).
   */
  source?: "HUMAN" | "CLIENT";
  target: FeedbackTarget;
  enabledActions: readonly PipelineAction[];
}

/**
 * REQUEST_CHANGES on a round: the post moves to CHANGES_REQUESTED with revision + 1 and a revision
 * chain is appended whose first task carries {verbatim, source: HUMAN or CLIENT, decisionId}.
 */
export async function routeHumanFeedback(
  tx: DbTransaction,
  change: HumanChangeRequest,
): Promise<{ post: Post; graphId: string; tasks: AgentTask[] }> {
  const post = await requireTransition(tx, change.postId, "CHANGES_REQUESTED", {
    revision: { increment: 1 },
    needsAttention: false,
    attentionReason: null,
    qaNotes: null,
  });
  const graphId = await graphOfPost(tx, post.id);
  const tasks = await appendRevision(tx, {
    graphId,
    post,
    revision: post.revision,
    target: change.target,
    feedback: {
      verbatim: change.feedback,
      source: change.source ?? "HUMAN",
      decisionId: change.decisionId,
    },
    enabledActions: change.enabledActions,
  });
  return { post, graphId, tasks };
}

/** How many automatic QA revisions the post has had (a BOTH revision has two tasks carrying it). */
export async function qaRevisionCount(
  db: DbClient | DbTransaction,
  postId: string,
): Promise<number> {
  const revisions = await db.agentTask.findMany({
    where: { postId, revision: { gt: 0 } },
    select: { feedback: true, revision: true },
  });
  const fromQa = revisions.filter(
    (task) =>
      typeof task.feedback === "object" &&
      task.feedback !== null &&
      (task.feedback as { source?: unknown }).source === "QA",
  );
  return new Set(fromQa.map((task) => task.revision)).size;
}
