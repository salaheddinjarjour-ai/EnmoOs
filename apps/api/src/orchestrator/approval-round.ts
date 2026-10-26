import { createHash } from "node:crypto";
import type { ApprovalRequest, DbClient, DbTransaction } from "@enmo/db";
import { ApprovalChain, PostVariantOverlay, type ApprovalStatus } from "@enmo/shared";
import { parseStored } from "../lib/stored";
import type { EventBatch } from "./events";
import { lockPostRounds } from "./locks";
import { CURRENT_FRAME_WHERE, frameOrder } from "./variant-frames";

/*
 * Approval rounds (DESIGN §B "ApprovalRequest", §D). A round snapshots the client's chain and
 * hashes exactly what the reviewers are approving, so the publish guard (Phase 4) can refuse
 * content that changed after approval.
 */

type Db = DbClient | DbTransaction;

/** JSON with object keys sorted at every level, so equal content always hashes the same. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) => {
    if (inner && typeof inner === "object" && !Array.isArray(inner)) {
      return Object.fromEntries(
        Object.entries(inner as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)),
      );
    }
    return inner;
  });
}

export interface ApprovedVariant {
  platform: string;
  caption: string;
  hashtags: readonly string[];
  /** The Adapter's current frames (asset ids) in reading order; empty when it has none. */
  frameIds?: readonly string[];
  /** The assembled video's storage key (PostVariantOverlay.video); null when it has none. */
  videoKey?: string | null;
}

export interface ApprovedContent {
  copy: unknown;
  variants: readonly ApprovedVariant[];
  /** The post's current master takes. */
  assetIds: readonly string[];
}

/**
 * sha256 of the copy, the variant captions, each variant's frames in order and its assembled
 * video, and the current master ids (order-independent). Frames and video only enter a variant's
 * entry when it has them, so a post the Adapter never touched hashes as it did before Phase 5.
 */
export function contentHash(content: ApprovedContent): string {
  const normalized = {
    copy: content.copy ?? null,
    variants: [...content.variants]
      .map(({ platform, caption, hashtags, frameIds = [], videoKey = null }) => ({
        platform,
        caption,
        hashtags: [...hashtags],
        ...(frameIds.length > 0 ? { frames: [...frameIds] } : {}),
        ...(videoKey !== null ? { video: videoKey } : {}),
      }))
      .sort((a, b) => (a.platform < b.platform ? -1 : a.platform > b.platform ? 1 : 0)),
    assetIds: [...content.assetIds].sort(),
  };
  return createHash("sha256").update(canonicalJson(normalized)).digest("hex");
}

/** What the post looks like right now, as a round would approve it. */
export async function currentContentHash(db: Db, postId: string): Promise<string> {
  const post = await db.post.findUniqueOrThrow({
    where: { id: postId },
    select: {
      copy: true,
      variants: {
        select: {
          id: true,
          platform: true,
          caption: true,
          hashtags: true,
          overlay: true,
          frames: { where: CURRENT_FRAME_WHERE, orderBy: frameOrder(), select: { id: true } },
        },
      },
      assets: { where: { role: "SHOT", isCurrent: true }, select: { id: true } },
    },
  });
  return contentHash({
    copy: post.copy,
    variants: post.variants.map((variant) => ({
      platform: variant.platform,
      caption: variant.caption,
      hashtags: variant.hashtags,
      frameIds: variant.frames.map((frame) => frame.id),
      videoKey: storedVideoKey(variant),
    })),
    assetIds: post.assets.map((asset) => asset.id),
  });
}

/**
 * The assembled video's key. A malformed overlay hashes as its raw JSON instead of throwing: the
 * round still opens (or the guard still refuses a changed one) and the post DTO reports the row.
 */
function storedVideoKey(variant: { overlay: unknown }): string | null {
  if (variant.overlay === null || variant.overlay === undefined) return null;
  const parsed = PostVariantOverlay.safeParse(variant.overlay);
  if (!parsed.success) return canonicalJson(variant.overlay);
  return parsed.data.video?.storageKey ?? null;
}

/** Opens round N+1 for the post with a snapshot of the client's current chain. */
export function openApprovalRound(
  db: Db,
  post: { id: string; clientId: string },
): Promise<ApprovalRequest> {
  return createRound(db, post, null);
}

/**
 * Round N+1 opened already APPROVED, at its chain's last step, over what the post holds now. It is
 * the approval of a post brought in from outside the app standing approved (the client import),
 * given by the teammate who puts it on the calendar (services/publishing.ts schedule records their
 * decision and audits it): from then on its content is held to this hash like any approved post's,
 * so an edit or a new take reopens its approval and takes it off the calendar.
 */
export function openApprovedRound(
  db: Db,
  post: { id: string; clientId: string },
  approvedAt: Date,
): Promise<ApprovalRequest> {
  return createRound(db, post, approvedAt);
}

async function createRound(
  db: Db,
  post: { id: string; clientId: string },
  approvedAt: Date | null,
): Promise<ApprovalRequest> {
  // Sequential: `db` is usually a transaction, which runs one query at a time.
  const client = await db.client.findUniqueOrThrow({
    where: { id: post.clientId },
    select: { approvalChain: true },
  });
  const latest = await db.approvalRequest.findFirst({
    where: { postId: post.id },
    orderBy: { round: "desc" },
    select: { round: true },
  });
  const hash = await currentContentHash(db, post.id);
  const chain = parseStored(
    ApprovalChain,
    client.approvalChain,
    `Client ${post.clientId}.approvalChain`,
  );
  return db.approvalRequest.create({
    data: {
      postId: post.id,
      round: (latest?.round ?? 0) + 1,
      chain,
      contentHash: hash,
      ...(approvedAt
        ? { status: "APPROVED", currentStep: chain.steps.length - 1, resolvedAt: approvedAt }
        : { status: "PENDING", currentStep: 0 }),
    },
  });
}

/** Rounds a new edit supersedes: the open one, or an approval not yet published. */
const REOPENABLE: readonly ApprovalStatus[] = ["PENDING", "APPROVED"];

/**
 * Locks the rounds cancelOpenRounds would cancel, for a caller that must check the post (locked
 * after its rounds, locks.ts) before deciding to cancel them.
 */
export function lockReopenableRounds(tx: DbTransaction, postId: string): Promise<void> {
  return lockPostRounds(tx, postId, REOPENABLE);
}

/**
 * Cancels the post's open or approved rounds; returns the cancelled rows. Call it before writing
 * the Post row in the same transaction: rounds are locked before their post (locks.ts).
 */
export async function cancelOpenRounds(
  tx: DbTransaction,
  postId: string,
  resolvedAt: Date,
): Promise<ApprovalRequest[]> {
  await lockPostRounds(tx, postId, REOPENABLE);
  return tx.approvalRequest.updateManyAndReturn({
    where: { postId, status: { in: [...REOPENABLE] } },
    data: { status: "CANCELLED", resolvedAt },
  });
}

interface RoundEventContext {
  campaignId: string;
  clientId: string;
}

export function approvalCreated(
  events: EventBatch,
  request: Pick<ApprovalRequest, "id" | "postId" | "round">,
  context: RoundEventContext,
): EventBatch {
  return events.global("approval.created", {
    requestId: request.id,
    postId: request.postId,
    round: request.round,
    ...context,
  });
}

export function approvalResolved(
  events: EventBatch,
  request: Pick<ApprovalRequest, "id" | "postId" | "round" | "status">,
  context: RoundEventContext,
): EventBatch {
  return events.global("approval.resolved", {
    requestId: request.id,
    postId: request.postId,
    round: request.round,
    status: request.status,
    ...context,
  });
}
