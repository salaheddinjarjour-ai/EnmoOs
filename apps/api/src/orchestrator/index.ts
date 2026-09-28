/*
 * The orchestration layer (DESIGN §D "Graph lifecycle"): processors in jobs/processors and the
 * services call into these modules; they take Deps and never import routes.
 *
 *   intake        manager.intake: the one clarifying question, then the locked brief
 *   plan          manager.plan: the proposed TaskGraph (code-priced), re-plans on feedback
 *   graph         approvePlan's rows, advance() of ready tasks
 *   run-task      task.run: Copywriter drafts and Manager QA into approval rounds
 *   strategy      the Strategist's campaign-wide node: pillars, per-post angles and hook timings
 *   task-outcome  how a runner stores its output as the task succeeds, then advances the graph
 *   visuals       the Visual Director's shots: render, review, regenerate, escalate, accept_best
 *   variants      the Adapter's platform variants: frames cut with sharp, video assembly
 *   variant-frames how variants and frames are stored, read by approval, QA and publishing
 *   feedback      revision subgraphs for human and QA feedback, routed verbatim
 *   post-status   the only way a Post changes status
 *   progress      the thread's PROGRESS line, agent.status and batch announcements
 *   escalation    ESCALATED / FAILED / BLOCKED_BUDGET hand-offs to humans
 *   sweeper       tick.sweeper: stuck tasks, budget roll-over, ready tasks nothing queued
 *   after-commit  follow-ups of a committed change that must not fail it
 */
export { runIntake } from "./intake";
export { runPlan } from "./plan";
export { advance, advanceOrRecount, approveGraph } from "./graph";
export { runTask } from "./run-task";
export { runStrategy } from "./strategy";
export {
  acceptBestTake,
  driveStaleRenders,
  onRenderReady,
  onReviewDone,
  planShots,
  qaVisualsOf,
} from "./visuals";
export {
  onFrameRendered,
  onVariantAssembled,
  reAdaptForPost,
  runAdapt,
  variantsReady,
} from "./variants";
export { qaVariantsOf } from "./variant-frames";
export { appendRevision, revisionActions, routeHumanFeedback } from "./feedback";
export { POST_TRANSITIONS, requireTransition, transitionPost } from "./post-status";
export { reportProgress } from "./progress";
export { blockTaskOnBudget, escalateTask, failTask } from "./escalation";
export { requeueTask, sweep } from "./sweeper";
