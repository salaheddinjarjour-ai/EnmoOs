import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import type { DbTransaction, Prisma } from "@enmo/db";
import { StorageCopyError, assetStorageKey, videoPosterKey, withLocalCopy } from "@enmo/providers";
import {
  AUDIT_ACTIONS,
  CLIP_ASSET_PROVIDER,
  CLIP_POST_REVIEW_NOTE,
  CLIP_SHOT_ID,
  FORMAT_PIXELS,
  PLATFORM_LABEL,
  campaignTakesClipPost,
  can,
  clipLengthProblem,
  clipPostCopy,
  platformSupportsPostType,
  type ClipDetailQuery,
  type ClipPostResponse,
  type CreateClipPostBody,
  type Platform,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { conflict, forbidden, notFound, unprocessable } from "../lib/errors";
import { approvalCreated, openApprovalRound } from "../orchestrator/approval-round";
import { EventBatch } from "../orchestrator/events";
import { lockCampaign } from "../orchestrator/locks";
import { postUpdated } from "../orchestrator/post-status";
import { refNumber } from "../orchestrator/progress";
import { entityUpdated } from "../realtime/entity";
import type { ServiceUser } from "./actor";
import { recordAudit } from "./audit";
import { liveClipPost } from "./clip-post-refs";
import { findClip, toClipDto } from "./clips";
import { editRejection, getPost } from "./posts";

/*
 * A finished clip becomes a post (Phase 2, unit G): POST /v1/clips/:id/post. The post is made the
 * way the pipeline leaves one that has passed QA: a REEL in PENDING_APPROVAL with its copy and an
 * open approval round (openApprovalRound), so from here it is an ordinary post. Approval, the
 * client's approval when the client requires it (services/client-gate.ts), scheduling and
 * publishing are the existing code, untouched: nothing here approves, schedules or publishes.
 *
 * What is different: no agent wrote it (there is no plan, no tasks), and the video is a copy of
 * the clip in the public asset space, because Meta and TikTok fetch media from public URLs. The
 * clip itself stays in the private space and is not changed. The copy is the post's one current
 * take (an Asset, provider "clip") and remembers its clip in `params.fromClip`.
 */

/** A post's number within its campaign (PostRef allows up to three digits). */
const POST_NUMBER_MAX = 999;

/** What a rendered clip is: the clip cutter's fixed output. */
const CLIP_MIME_TYPE = "video/mp4";
const POSTER_MIME_TYPE = "image/jpeg";
const CLIP_PIXELS = FORMAT_PIXELS.VERTICAL_9_16;

interface CopiedFile {
  url: string;
  bytes: number;
}

/** The private (or older, public) clip file copied under a public key; null when it isn't stored. */
async function copyToPublicSpace(
  deps: Deps,
  fromKey: string,
  toKey: string,
  contentType: string,
): Promise<CopiedFile | null> {
  try {
    return await withLocalCopy(deps.storage, fromKey, async (file) => {
      const { size } = await stat(file);
      const { url } = await deps.storage.putFile(toKey, file, contentType);
      return { url, bytes: size };
    });
  } catch (error) {
    if (error instanceof StorageCopyError && error.status === 404) return null;
    throw error;
  }
}

async function removePublicCopies(deps: Deps, keys: readonly (string | null)[]): Promise<void> {
  for (const key of keys) {
    if (!key) continue;
    await deps.storage.delete(key).catch((error: unknown) => {
      deps.logger.warn({ err: error, key }, "could not remove a clip's public copy");
    });
  }
}

/** The next free "p<n>" of the campaign (the caller holds the campaign lock). */
async function nextPostRef(tx: DbTransaction, campaignId: string): Promise<string> {
  const posts = await tx.post.findMany({ where: { campaignId }, select: { ref: true } });
  const numbers = posts.map((post) => refNumber(post.ref)).filter((n) => n < 10_000);
  const next = Math.max(0, ...numbers) + 1;
  if (next > POST_NUMBER_MAX)
    throw conflict("This campaign already has as many posts as it can hold");
  return `p${next}`;
}

/** Holds the clip still while its post is made, so two requests for one clip can't both succeed. */
async function lockClip(tx: DbTransaction, clipId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "ClipCandidate" WHERE id = ${clipId} FOR NO KEY UPDATE`;
}

function alreadyPosted(post: { id: string; ref: string }) {
  return conflict("This clip already has a post", { postId: post.id, ref: post.ref });
}

/**
 * POST /clips/:id/post. 404 for an unknown clip or one of another or an archived client, and for a
 * campaign that isn't that client's or is archived; 409 for a clip that isn't rendered, a campaign
 * that isn't producing yet, and a clip that already has a live post (details: its id); 422 for
 * platforms the client doesn't use or that won't take the clip, and for a caption that breaks the
 * rules every caption breaks (empty, too long, a banned word). The post is created in one
 * transaction with its video, its approval round and an audit row.
 */
export async function createClipPost(
  deps: Deps,
  user: ServiceUser,
  clipId: string,
  query: ClipDetailQuery,
  body: CreateClipPostBody,
): Promise<ClipPostResponse> {
  if (!can(user.role, "posts.editCopy")) throw forbidden();
  const clip = await findClip(deps, clipId, query.clientId);
  if (clip.status !== "READY" || !clip.storageKey || clip.durationSec === null) {
    throw conflict("Render the clip first: only a finished clip can become a post");
  }
  const campaign = await deps.prisma.campaign.findFirst({
    where: { id: body.campaignId, clientId: clip.clientId },
    select: { id: true, status: true },
  });
  if (!campaign || campaign.status === "ARCHIVED") throw notFound("Campaign");
  if (!campaignTakesClipPost(campaign.status)) {
    throw conflict(
      "This campaign has no approved plan yet. Choose a campaign that is in production.",
      { field: "campaignId" },
    );
  }

  const client = await deps.prisma.client.findUniqueOrThrow({
    where: { id: clip.clientId },
    select: { enabledPlatforms: true, bannedWords: true },
  });
  const platforms: Platform[] = [...new Set(body.platforms)];
  for (const platform of platforms) {
    if (!client.enabledPlatforms.includes(platform)) {
      throw unprocessable(`${PLATFORM_LABEL[platform]} isn't one of this client's platforms`, {
        field: "platforms",
      });
    }
    if (!platformSupportsPostType(platform, "REEL")) {
      throw unprocessable(`${PLATFORM_LABEL[platform]} can't take a video`, { field: "platforms" });
    }
  }
  const tooLong = clipLengthProblem(platforms, clip.durationSec);
  if (tooLong) throw unprocessable(tooLong, { field: "platforms" });

  const copy = clipPostCopy({
    caption: body.caption,
    platforms,
    hook: clip.hook,
    title: clip.title,
    durationSec: clip.durationSec,
  });
  // The same checks a person's copy edit meets: the Copywriter contract's caption rules, the
  // platforms' limits and the client's banned words, reported the same way.
  const rejection = editRejection(
    {
      ref: "p1",
      type: "REEL",
      platforms,
      targetDate: null,
      createdAt: deps.clock.now(),
      angle: clip.reason,
      hook: clip.hook,
      pillar: null,
      targetHookSec: null,
      minHookSec: null,
    },
    client.bannedWords,
    copy,
  );
  if (rejection) throw rejection;

  const earlier = await liveClipPost(deps.prisma, clip);
  if (earlier) throw alreadyPosted(earlier);

  // The public copies first (it is the slow part), under keys of their own. If the post can't be
  // made after all, they are removed again.
  const assetId = randomUUID();
  const videoKey = assetStorageKey({
    clientId: clip.clientId,
    assetId,
    mimeType: CLIP_MIME_TYPE,
  });
  const posterKey = assetStorageKey({
    clientId: clip.clientId,
    assetId,
    mimeType: POSTER_MIME_TYPE,
    poster: true,
  });
  const video = await copyToPublicSpace(deps, clip.storageKey, videoKey, CLIP_MIME_TYPE);
  if (!video) {
    throw conflict(
      "The clip's file isn't stored any more. Render the clip again, then try once more.",
    );
  }
  let poster: CopiedFile | null = null;
  const events = new EventBatch();
  try {
    poster = await copyToPublicSpace(
      deps,
      videoPosterKey(clip.storageKey),
      posterKey,
      POSTER_MIME_TYPE,
    );
    const postId = await deps.prisma.$transaction(async (tx) => {
      // Campaign first, then the clip: the order an archive and every other writer follow.
      await lockCampaign(tx, campaign.id);
      const current = await tx.campaign.findUniqueOrThrow({
        where: { id: campaign.id },
        select: { status: true },
      });
      if (current.status === "ARCHIVED") throw notFound("Campaign");
      if (!campaignTakesClipPost(current.status)) {
        throw conflict("This campaign has no approved plan yet", { field: "campaignId" });
      }
      await lockClip(tx, clip.id);
      const fresh = await tx.clipCandidate.findFirst({
        where: { id: clip.id, status: "READY", storageKey: clip.storageKey },
        select: { id: true },
      });
      if (!fresh) throw conflict("The clip changed while the post was being made. Try again.");
      const existing = await liveClipPost(tx, clip);
      if (existing) throw alreadyPosted(existing);

      const post = await tx.post.create({
        data: {
          campaignId: campaign.id,
          clientId: clip.clientId,
          ref: await nextPostRef(tx, campaign.id),
          type: "REEL",
          platforms,
          status: "PENDING_APPROVAL",
          angle: clip.reason,
          hook: clip.hook,
          copy,
          qaNotes: CLIP_POST_REVIEW_NOTE,
        },
      });
      const params = {
        fromClip: {
          clipId: clip.id,
          uploadId: clip.uploadId,
          startMs: clip.startMs,
          endMs: clip.endMs,
        },
      } satisfies Prisma.InputJsonObject;
      await tx.asset.create({
        data: {
          id: assetId,
          clientId: clip.clientId,
          campaignId: campaign.id,
          postId: post.id,
          role: "SHOT",
          rootAssetId: assetId,
          version: 1,
          isCurrent: true,
          kind: "VIDEO",
          status: "READY",
          provider: CLIP_ASSET_PROVIDER,
          prompt: `Clip: ${clip.title}`,
          params,
          shotId: CLIP_SHOT_ID,
          sceneIndex: 0,
          storageKey: videoKey,
          url: video.url,
          posterUrl: poster?.url ?? null,
          mimeType: CLIP_MIME_TYPE,
          width: CLIP_PIXELS.width,
          height: CLIP_PIXELS.height,
          durationSec: clip.durationSec,
          bytes: video.bytes,
          createdById: user.id,
        },
      });
      const round = await openApprovalRound(tx, post);
      await recordAudit(tx, {
        actorId: user.id,
        ip: user.ip,
        action: AUDIT_ACTIONS.clipPost,
        entityType: "ClipCandidate",
        entityId: clip.id,
        data: {
          postId: post.id,
          ref: post.ref,
          campaignId: campaign.id,
          platforms,
          assetId,
        },
      });
      postUpdated(events, post);
      approvalCreated(events, round, { campaignId: campaign.id, clientId: clip.clientId });
      return post.id;
    });

    await events.publish(deps);
    await entityUpdated(deps, "clip", clip);
    const created = await getPost(deps, user, postId);
    const row = await deps.prisma.clipCandidate.findUniqueOrThrow({ where: { id: clip.id } });
    return {
      post: created,
      clip: toClipDto(row, {
        id: created.id,
        ref: created.ref,
        status: created.status,
        campaignId: created.campaignId,
      }),
    };
  } catch (error) {
    // Nothing was committed (or the post exists and the files are in use): only an error before or
    // inside the transaction leaves copies nobody points at.
    const committed = await deps.prisma.asset.count({ where: { id: assetId } }).catch(() => 1);
    if (committed === 0) await removePublicCopies(deps, [videoKey, poster ? posterKey : null]);
    throw error;
  }
}
