import { z } from "zod";
import { TaskGraphStatus } from "../enums";
import { PlannedPost, TaskNode } from "../contracts/manager";
import { PlanEstimate } from "../task-graph";
import { Id, IsoDateTime, NamedRef, VerbatimText } from "./common";

/**
 * GET /v1/task-graphs/:id — the PlanCard. Also the response of POST /task-graphs/:id/approve and
 * POST /task-graphs/:id/request-changes (the graph acted on, with its new status).
 */
/**
 * The plan's media, counted from its posts, as this server would make it today. Nothing is
 * rendered before the plan starts; how many shots each post needs is only known once its copy is
 * written, so this counts posts.
 */
export const PlanMedia = z.object({
  /** Posts planned as video (REEL, TIKTOK). */
  videoPosts: z.int().nonnegative(),
  /** Posts whose visual is one or more images. */
  imagePosts: z.int().nonnegative(),
  /** The image and video provider this server renders with. */
  provider: z.string(),
  /** That provider draws stand-ins: a test server, where nothing rendered is a real picture. */
  standIn: z.boolean(),
  /**
   * What a post planned as video comes out as on this server: "joined" (its clips cut into one
   * video), "first_clip" (no assembler is set up, so only the first clip), or "stills" (the
   * provider renders no video, so still pictures).
   */
  videoOutput: z.enum(["joined", "first_clip", "stills"]),
});
export type PlanMedia = z.infer<typeof PlanMedia>;

export const TaskGraphDto = z.object({
  id: Id,
  campaignId: Id,
  version: z.int().positive(),
  status: TaskGraphStatus,
  /** Plain-language plan summary. */
  summary: z.string(),
  posts: z.array(PlannedPost),
  nodes: z.array(TaskNode),
  /** Code-computed; compare against GET /budget's `remaining`. */
  estimate: PlanEstimate,
  /** What approving the plan will have rendered, and by whom. */
  media: PlanMedia,
  /** The feedback this version answers, verbatim (null for version 1). */
  changeRequest: z.string().nullable(),
  approvedBy: NamedRef.nullable(),
  approvedAt: IsoDateTime.nullable(),
  createdAt: IsoDateTime,
});
export type TaskGraphDto = z.infer<typeof TaskGraphDto>;

/** POST /v1/task-graphs/:id/request-changes: re-plans as version n+1 with `feedback` verbatim. */
export const RequestPlanChangesRequest = z.object({
  feedback: VerbatimText,
});
export type RequestPlanChangesRequest = z.infer<typeof RequestPlanChangesRequest>;
