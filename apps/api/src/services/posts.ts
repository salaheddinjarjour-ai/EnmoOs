import { COPY_BANNED_SCAN_IGNORE, editedCopyIssues } from "@enmo/agents";
import type { DbTransaction, Prisma } from "@enmo/db";
import {
  ApprovalChain,
  AssetParams,
  canDecideRequest,
  carryCaptionEdit,
  compareShotPosition,
  COPY_EDITABLE_STATUSES,
  CopywriterOutput,
  inferFailedStage,
  postPlacement,
  PostVariantOverlay,
  scanForBannedWords,
  VariantFrameParams,
  type ApprovalSummary,
  type AssetThumbDto,
  type BannedWordsErrorDetails,
  type CampaignStatus,
  type CopyRuleErrorDetails,
  type PostDto,
  type PostListQuery,
  type PostPlatformPublishDto,
  type PostStatus,
  type PostVariantDto,
  type UpdatePostCopyRequest,
  type VariantFrameDto,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { conflict, notFound, unprocessable, type AppError } from "../lib/errors";
import { parseStored } from "../lib/stored";
import {
  approvalCreated,
  approvalResolved,
  cancelOpenRounds,
  lockReopenableRounds,
  openApprovalRound,
} from "../orchestrator/approval-round";
import { afterCommit } from "../orchestrator/after-commit";
import { isoDate, postContextOf, type PostContextFields } from "../orchestrator/context";
import { EventBatch } from "../orchestrator/events";
import { plannedGraphOf, routeLayoutRevision, routeVisualRevision } from "../orchestrator/feedback";
import { advance } from "../orchestrator/graph";
import { lockPost, shareLockCampaign } from "../orchestrator/locks";
import { postUpdated, requireTransition, STANDS_APPROVED } from "../orchestrator/post-status";
import { refNumber } from "../orchestrator/progress";
import { cancelScheduledForPost } from "../orchestrator/publishing";
import { shotGaps } from "../orchestrator/takes";
import { UNFINISHED_STATUSES } from "../orchestrator/tasks";
import { holdApprovalForReCut } from "../orchestrator/variant-approval";
import { CURRENT_FRAME_WHERE, frameOrder, frameWordsChanged } from "../orchestrator/variant-frames";
import { refreshVariantText, videoTimingChanged } from "../orchestrator/variant-plan";
import { requestReAdapt } from "../orchestrator/variants";
import type { ServiceUser } from "./actor";
import { postClientReviewOf, reviewVersion, type ReviewSource } from "./client-review-model";
import { clipSourceOf } from "./clip-post-refs";
import { cutVersionDtos, framesPlanOf } from "./cut-versions";
import { viewerOf, withinScope } from "./client-access";

/*
 * Posts (DESIGN §B "Posts and assets", §E). A PostDto's `currentApproval.canDecide` depends on the
 * viewer, hence the user argument on reads.
 */

/** What decides whether a post's copy may be edited now (PostDto.editable, whyNotEditable). */
export const EDIT_STATE_INCLUDE = {
  campaign: { select: { status: true } },
  _count: { select: { tasks: { where: { status: { in: [...UNFINISHED_STATUSES] } } } } },
} as const satisfies Prisma.PostInclude;

export const POST_INCLUDE = {
  approvalRequests: {
    orderBy: { round: "desc" },
    take: 1,
    include: { decisions: { select: { step: true, userId: true, decision: true } } },
  },
  // PostDto.clientReview: whether the client's approval is required, and their newest answer.
  client: { select: { requireClientApproval: true } },
  clientReviews: {
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 1,
    select: {
      id: true,
      decision: true,
      comment: true,
      reviewerName: true,
      contentHash: true,
      handledAt: true,
      createdAt: true,
    },
  },
  // PostDto.currentAssets: the current take of each shot.
  assets: {
    where: { role: "SHOT", isCurrent: true },
    select: {
      id: true,
      provider: true,
      kind: true,
      status: true,
      version: true,
      shotId: true,
      sceneIndex: true,
      params: true,
      url: true,
      posterUrl: true,
      mimeType: true,
      width: true,
      height: true,
      durationSec: true,
    },
  },
  // PostDto.publishing and PostDto.variants: each platform variant, its frames and publish job.
  variants: {
    select: {
      id: true,
      platform: true,
      format: true,
      caption: true,
      hashtags: true,
      overlay: true,
      frames: {
        where: CURRENT_FRAME_WHERE,
        orderBy: frameOrder(),
        select: {
          id: true,
          position: true,
          status: true,
          parentAssetId: true,
          params: true,
          url: true,
          width: true,
          height: true,
          mimeType: true,
        },
      },
      publishJob: {
        select: {
          id: true,
          status: true,
          scheduledFor: true,
          publishedAt: true,
          liveUrl: true,
          dryRun: true,
          lastError: true,
        },
      },
      // The time waiting for approval in the publishing plan (milestone 7): one at most.
      scheduleProposals: {
        where: { status: "PROPOSED" },
        orderBy: { version: "desc" },
        take: 1,
        select: { slotStart: true },
      },
    },
  },
  ...EDIT_STATE_INCLUDE,
} as const satisfies Prisma.PostInclude;

export type PostRow = Prisma.PostGetPayload<{ include: typeof POST_INCLUDE }>;
type ApprovalRow = PostRow["approvalRequests"][number];
type CurrentAssetRow = PostRow["assets"][number];
type VariantRow = PostRow["variants"][number];
type FrameRow = VariantRow["frames"][number];

/** Statuses whose content is already out in the world. */
const PUBLISHED_STATUSES: ReadonlySet<PostStatus> = new Set(["PUBLISHING", "LIVE", "SCORED"]);

interface EditState {
  status: PostStatus;
  copy: unknown;
  campaign: { status: CampaignStatus };
  /** Its tasks in UNFINISHED_STATUSES: agent work still owed on the post. */
  _count: { tasks: number };
}

/**
 * Why a human can't edit the post's copy now (the CONFLICT message), or null when they can: only
 * copy that waits on a human, or is approved and not yet published, with no agent work still owed
 * on the post. A pending, budget-blocked or running task would store its own copy over the edit.
 */
export function whyNotEditable(post: EditState): string | null {
  if (post.campaign.status === "ARCHIVED") return "The campaign is archived";
  if (PUBLISHED_STATUSES.has(post.status)) return "A published post can't be edited";
  if (post.status === "FAILED") {
    return "A failed post can't be edited; retry its failed publish or cancel it from the calendar first";
  }
  if (post._count.tasks > 0) {
    return "An agent is working on this post right now; edit it once it's done";
  }
  if (post.copy === null || !COPY_EDITABLE_STATUSES.includes(post.status)) {
    return "The agents haven't finished this post yet; edit it once it's in approval";
  }
  return null;
}

export async function loadEditState(db: DbTransaction, postId: string): Promise<EditState | null> {
  return db.post.findUnique({
    where: { id: postId },
    select: { status: true, copy: true, ...EDIT_STATE_INCLUDE },
  });
}

function approvalSummary(request: ApprovalRow, user: ServiceUser): ApprovalSummary {
  const chain = parseStored(ApprovalChain, request.chain, `ApprovalRequest ${request.id}.chain`);
  return {
    id: request.id,
    round: request.round,
    status: request.status,
    currentStep: request.currentStep,
    stepCount: chain.steps.length,
    stepName: chain.steps[request.currentStep]?.name ?? null,
    canDecide: canDecideRequest(
      {
        chain,
        status: request.status,
        currentStep: request.currentStep,
        decisions: request.decisions,
      },
      user,
    ),
  };
}

/** One entry per platform of the post, in its `platforms` order, whether or not a variant exists. */
function publishingOf(
  platforms: readonly PostRow["platforms"][number][],
  variants: readonly VariantRow[],
): PostPlatformPublishDto[] {
  return platforms.map((platform) => {
    const variant = variants.find((candidate) => candidate.platform === platform);
    const job = variant?.publishJob ?? null;
    return {
      platform,
      variantId: variant?.id ?? null,
      jobId: job?.id ?? null,
      status: job?.status ?? null,
      scheduledFor: job?.scheduledFor.toISOString() ?? null,
      publishedAt: job?.publishedAt?.toISOString() ?? null,
      liveUrl: job?.liveUrl ?? null,
      dryRun: job?.dryRun ?? null,
      lastError: job?.lastError ?? null,
      suggestedFor: variant?.scheduleProposals[0]?.slotStart.toISOString() ?? null,
    };
  });
}

function toVariantFrame(row: FrameRow, index: number): VariantFrameDto {
  const plan = parseStored(VariantFrameParams, row.params, `Asset ${row.id}.params`);
  return {
    assetId: row.id,
    position: row.position ?? index,
    status: row.status,
    sourceAssetId: plan.sourceAssetId,
    url: row.url,
    width: row.width,
    height: row.height,
    mimeType: row.mimeType,
    overlay: plan.overlay,
    crop: plan.crop,
  };
}

function toVariantDto(row: VariantRow): PostVariantDto {
  const overlay =
    row.overlay === null
      ? null
      : parseStored(PostVariantOverlay, row.overlay, `PostVariant ${row.id}.overlay`);
  const stored = overlay?.video ?? null;
  const design = overlay?.design ?? null;
  return {
    id: row.id,
    platform: row.platform,
    format: row.format,
    caption: row.caption,
    hashtags: row.hashtags,
    frames: row.frames.map(toVariantFrame),
    video: stored && {
      url: stored.url,
      posterUrl: stored.posterUrl,
      assembler: stored.assembler,
      composition: stored.composition,
      durationSec: stored.durationSec,
      overlaysBurned: stored.overlaysBurned,
    },
    videoFailed: !stored && Boolean(overlay?.videoFailure),
    // The Designer's spec (ADR-0005): the Studio shows it, the web Player plays it live.
    design: design && {
      spec: design.spec,
      musicUrl: design.musicUrl,
      review: design.review,
      iterations: design.iterations,
    },
    // The cut's recorded versions (the Studio's editor): newest first, the newest `current`
    // while the variant still shows it.
    history: cutVersionDtos(row.overlay, {
      spec: design?.spec ?? null,
      frames: framesPlanOf(row.frames),
    }),
    publishStatus: row.publishJob?.status ?? null,
  };
}

/** The post's variants in its `platforms` order; a platform without one has no entry. */
function variantsOf(
  platforms: readonly PostRow["platforms"][number][],
  variants: readonly VariantRow[],
): PostVariantDto[] {
  return platforms.flatMap((platform) => {
    const variant = variants.find((candidate) => candidate.platform === platform);
    return variant ? [toVariantDto(variant)] : [];
  });
}

function toAssetThumb(row: CurrentAssetRow): AssetThumbDto {
  const params = parseStored(AssetParams, row.params, `Asset ${row.id}.params`);
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    version: row.version,
    shotId: row.shotId,
    sceneIndex: row.sceneIndex,
    slideIndex: params.shot?.slideIndex ?? null,
    url: row.url,
    posterUrl: row.posterUrl,
    mimeType: row.mimeType,
    width: row.width,
    height: row.height,
    durationSec: row.durationSec,
  };
}

/** What a post shows, as the DTO and a client's review link both present it. */
export function postViewOf(row: PostRow): ReviewSource {
  return {
    type: row.type,
    platforms: row.platforms,
    copy: row.copy === null ? null : parseStored(CopywriterOutput, row.copy, `Post ${row.id}.copy`),
    currentAssets: row.assets.map(toAssetThumb).sort(compareShotPosition),
    variants: variantsOf(row.platforms, row.variants),
  };
}

export function toPostDto(row: PostRow, user: ServiceUser): PostDto {
  const placement = postPlacement(row.status, inferFailedStage(row));
  const latest = row.approvalRequests[0];
  const view = postViewOf(row);
  const clientReview = postClientReviewOf({
    required: row.client.requireClientApproval,
    status: row.status,
    version: reviewVersion(view),
    latest: row.clientReviews[0] ?? null,
  });
  const source = clipSourceOf(row.assets);
  return {
    id: row.id,
    campaignId: row.campaignId,
    clientId: row.clientId,
    ref: row.ref,
    type: row.type,
    platforms: row.platforms,
    status: row.status,
    column: placement.column,
    pill: placement.pill,
    approved: placement.approved,
    failed: placement.failed,
    targetDate: row.targetDate ? isoDate(row.targetDate) : null,
    pillar: row.pillar,
    angle: row.angle,
    hook: row.hook,
    copy: view.copy,
    currentAssets: view.currentAssets,
    placeholderVisuals: row.assets.some((asset) => asset.provider === "mock"),
    humanEditCount: row.humanEditCount,
    editable: whyNotEditable(row) === null,
    revision: row.revision,
    needsAttention: row.needsAttention,
    attentionReason: row.attentionReason,
    qaNotes: row.qaNotes,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    liveAt: row.liveAt?.toISOString() ?? null,
    publishing: publishingOf(row.platforms, row.variants),
    variants: view.variants,
    currentApproval: latest ? approvalSummary(latest, user) : null,
    ...(clientReview ? { clientReview } : {}),
    ...(source ? { source } : {}),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * GET /posts: filtered by client, campaign, status and platform; campaign order (p1, p2, …).
 * Posts of archived campaigns are left out unless the query names the campaign: the pipeline
 * shows work in flight, while an archived campaign's own thread still shows what it made.
 */
export async function listPosts(
  deps: Deps,
  user: ServiceUser,
  query: PostListQuery,
): Promise<PostDto[]> {
  const viewer = await viewerOf(deps.prisma, user);
  const rows = await deps.prisma.post.findMany({
    where: withinScope(viewer, {
      clientId: query.clientId,
      campaignId: query.campaignId,
      status: query.status,
      ...(query.platform ? { platforms: { has: query.platform } } : {}),
      ...(query.campaignId ? {} : { campaign: { status: { not: "ARCHIVED" } } }),
    } satisfies Prisma.PostWhereInput),
    include: { ...POST_INCLUDE, campaign: { select: { status: true, createdAt: true } } },
  });
  rows.sort(
    (a, b) =>
      b.campaign.createdAt.getTime() - a.campaign.createdAt.getTime() ||
      (a.campaignId < b.campaignId ? -1 : a.campaignId > b.campaignId ? 1 : 0) ||
      refNumber(a.ref) - refNumber(b.ref),
  );
  return rows.map((row) => toPostDto(row, user));
}

/** GET /posts/:id. NOT_FOUND when missing. */
export async function getPost(deps: Deps, user: ServiceUser, postId: string): Promise<PostDto> {
  const row = await deps.prisma.post.findUnique({ where: { id: postId }, include: POST_INCLUDE });
  if (!row) throw notFound("Post");
  return toPostDto(row, user);
}

/** The most banned-word hits a 422 reports: enough to flag every field, never the whole body. */
export const BANNED_HITS_REPORTED_MAX = 50;

/**
 * Why an edit can't be stored: the client's banned words (with their offsets, for the editor to
 * flag) and the Copywriter contract for this post's type and platforms (DESIGN §C), which every
 * stored copy honours, whoever wrote it.
 */
export function editRejection(
  post: PostContextFields,
  bannedWords: readonly string[],
  copy: CopywriterOutput,
): AppError | null {
  const hits = scanForBannedWords(copy, bannedWords, {
    ignoreKeys: COPY_BANNED_SCAN_IGNORE,
    limit: BANNED_HITS_REPORTED_MAX,
  });
  const issues = editedCopyIssues(copy, postContextOf(post, null));
  const [first] = issues;
  if (hits.length > 0) {
    const details: BannedWordsErrorDetails & Partial<CopyRuleErrorDetails> = {
      bannedWords: hits,
      ...(first ? { issues } : {}),
    };
    return unprocessable("The copy uses banned words", details);
  }
  if (!first) return null;
  const details: CopyRuleErrorDetails = { issues };
  const where = first.path ? `${first.path}: ` : "";
  const more = issues.length > 1 ? ` (and ${issues.length - 1} more)` : "";
  return unprocessable(
    `The copy doesn't fit this ${post.type} post. ${where}${first.message}${more}`,
    details,
  );
}

/**
 * The edit as it is stored: a change of the main caption carried into the platform captions that
 * were following it (carryCaptionEdit), because the platform caption is what goes out and what the
 * client's review page shows. An edit of a post whose stored copy doesn't parse is taken as sent.
 */
export function withCarriedCaptions(
  stored: Prisma.JsonValue | null,
  edited: CopywriterOutput,
): CopywriterOutput {
  const previous = CopywriterOutput.safeParse(stored);
  if (!previous.success) return edited;
  return { ...edited, platformCaptions: carryCaptionEdit(previous.data, edited) };
}

/**
 * PATCH /posts/:id/copy. Replaces Post.copy with the human's edit and increments humanEditCount.
 * A change of the main caption is carried into each platform caption that still followed it.
 * UNPROCESSABLE (422) when scanForBannedWords finds the client's banned words (details
 * BannedWordsErrorDetails) or the copy breaks the Copywriter contract for this post (details
 * CopyRuleErrorDetails); both are reported at once when both apply. An edit after approval
 * reopens it: the approved (or pending) request is cancelled and a new round opens with a fresh
 * contentHash, over variants whose captions and hashtags already follow the edit; any scheduled
 * PublishJob is cancelled with it. An edit that adds or drops a scene
 * or slide leaves the post's takes out of step with its copy (one per scene or slide), so instead
 * of a round opening on them the post goes back through the Visual Director and QA
 * (routeVisualRevision, CHANGES_REQUESTED); CONFLICT for such an edit on a post outside any plan.
 * Likewise an edit that changes the words its platform frames carry (or retimes the scenes of a
 * video assembled to them) goes back through the Adapter and QA (routeLayoutRevision); outside
 * any plan its approval is held instead, with no round, until the re-cut job it queues has cut
 * the frames again (variants.ts reAdaptForPost).
 * CONFLICT unless the post is PostDto.editable (whyNotEditable): while an agent is still owed the
 * post (a change request's revision included), once it is published, or when its campaign is
 * archived. NOT_FOUND when missing.
 *
 * The check is made again under the locks the other writers take (locks.ts), so an edit racing a
 * decision, a revision or an archive either lands first (and the other sees it) or is refused;
 * it is never stored where an agent will write over it.
 */
export async function editCopy(
  deps: Deps,
  user: ServiceUser,
  postId: string,
  patch: UpdatePostCopyRequest,
): Promise<PostDto> {
  const post = await deps.prisma.post.findUnique({
    where: { id: postId },
    include: { client: { select: { bannedWords: true } }, ...EDIT_STATE_INCLUDE },
  });
  if (!post) throw notFound("Post");
  const blocked = whyNotEditable(post);
  if (blocked) throw conflict(blocked);
  const copy = withCarriedCaptions(post.copy, patch.copy);
  const rejection = editRejection(post, post.client.bannedWords, copy);
  if (rejection) throw rejection;

  const now = deps.clock.now();
  const events = new EventBatch();
  const context = { campaignId: post.campaignId, clientId: post.clientId };
  // A post outside any plan has no revision chain to re-cut its frames: a re-cut job follows.
  let reCutToken: string | null = null;
  const revisedGraphId = await deps.prisma.$transaction(async (tx) => {
    // Campaign, rounds, then the post: the order every other writer locks them in (locks.ts).
    await shareLockCampaign(tx, post.campaignId);
    await lockReopenableRounds(tx, postId);
    await lockPost(tx, postId);
    const current = await loadEditState(tx, postId);
    if (!current) throw notFound("Post");
    const changed = whyNotEditable(current);
    if (changed) throw conflict(changed);
    const edit = { copy, humanEditCount: { increment: 1 } };

    if ((await shotGaps(tx, post, copy)).length > 0) {
      const graphId = await plannedGraphOf(tx, postId);
      if (!graphId) {
        throw conflict(
          "This edit adds or drops a scene or slide, and the post isn't part of a plan the Visual Director can re-shoot; keep the same scenes and slides",
        );
      }
      const revision = await routeVisualRevision(tx, {
        postId,
        graphId,
        feedback: null,
        enabledActions: deps.config.PIPELINE_ACTIONS,
        now,
        events,
        cancelReason: "copyEdited",
      });
      const updated = await tx.post.update({ where: { id: postId }, data: edit });
      for (const round of revision.cancelled) approvalResolved(events, round, context);
      postUpdated(events, updated);
      return graphId;
    }

    if (
      (await frameWordsChanged(tx, { id: postId, copy: current.copy }, copy)) ||
      (await videoTimingChanged(tx, postId, copy))
    ) {
      const graphId = await plannedGraphOf(tx, postId);
      if (graphId) {
        const revision = await routeLayoutRevision(tx, {
          postId,
          graphId,
          enabledActions: deps.config.PIPELINE_ACTIONS,
          now,
          events,
          cancelReason: "copyEdited",
        });
        const updated = await tx.post.update({ where: { id: postId }, data: edit });
        for (const round of revision.cancelled) approvalResolved(events, round, context);
        postUpdated(events, updated);
        return graphId;
      }
      // Outside any plan the frames are cut again by a re-cut job: no round covers the old ones
      // meanwhile, and the re-cut opens the next once the new frames are ready.
      await refreshVariantText(tx, postId, copy);
      const updated = await tx.post.update({ where: { id: postId }, data: edit });
      await holdApprovalForReCut(tx, deps, postId, "copyEdited", events);
      reCutToken = `edit${updated.humanEditCount}`;
      return null;
    }

    // No adapt task follows this edit, so the variants take its caption and hashtags now: the
    // round opened below hashes, and the variant tabs show, the text that goes out.
    await refreshVariantText(tx, postId, copy);
    const cancelled = await cancelOpenRounds(tx, postId, now);
    let updated = await tx.post.update({ where: { id: postId }, data: edit });
    // A post standing approved with no round to cancel (brought in by the client import) is
    // approved as it was imported, not as edited: the edit sends it through the client's chain.
    if (cancelled.length > 0 || STANDS_APPROVED.has(current.status)) {
      await cancelScheduledForPost(tx, events, postId, "copyEdited");
      updated = await requireTransition(tx, postId, "PENDING_APPROVAL", {
        approvedAt: null,
        needsAttention: false,
        attentionReason: null,
      });
      const request = await openApprovalRound(tx, updated);
      for (const round of cancelled) approvalResolved(events, round, context);
      approvalCreated(events, request, context);
    }
    postUpdated(events, updated);
    return null;
  });
  await events.publish(deps);
  if (revisedGraphId) {
    await afterCommit(deps, "starting the revision of an edit", () =>
      advance(deps, revisedGraphId),
    );
  }
  if (reCutToken) await requestReAdapt(deps, postId, "copyEdited", reCutToken);
  return getPost(deps, user, postId);
}
