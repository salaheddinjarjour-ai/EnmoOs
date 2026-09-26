import type { Asset, Client, DbClient, DbTransaction, Post, Prisma } from "@enmo/db";
import {
  ASPECT_RATIO_SIZE,
  MASTER_ASPECT_RATIO,
  PLATFORM_LABEL,
  PostVariantOverlay,
  VARIANT_FORMAT_ASPECT_RATIO,
  VariantFrameParams,
  adapterCopyOf,
  adapterTargets,
  compareShotPosition,
  variantTextOf,
  type AdapterInput,
  type AdapterMaster,
  type AdapterOutput,
  type AdapterVariant,
  type CopywriterOutput,
  type Feedback,
  type Platform,
  type PostType,
  type ShotPosition,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { enqueueAdaptRender } from "../jobs/queues";
import { canonicalJson } from "./approval-round";
import { brandContextOf, isoDate } from "./context";
import type { EventBatch } from "./events";
import { assetUpdated, lineageRootId, takeParams } from "./takes";
import { CURRENT_FRAME_WHERE, frameOrder, isVideoPostType, variantVideoOf } from "./variant-frames";

/*
 * The Adapter's plan in and out of the database (DESIGN §C "Adapter", §F "Adapter formats"):
 * AdapterInput built from the post's current masters and copy, and a plan written as the storage
 * contract of variant-frames.ts has it. A variant whose current frames already are the plan (same
 * masters, crops and overlays, all rendered, a video variant's video assembled from them) keeps
 * them; any other is cut again, every frame of it, as the variant's next frame version.
 */

type Db = DbClient | DbTransaction;

/** A master's size when its Asset has none recorded (every master is rendered 9:16). */
const MASTER_SIZE = ASPECT_RATIO_SIZE[MASTER_ASPECT_RATIO];

function shotPositionOf(take: Asset): ShotPosition {
  const shot = takeParams(take).shot;
  return {
    shotId: take.shotId,
    sceneIndex: shot?.sceneIndex ?? take.sceneIndex,
    slideIndex: shot?.slideIndex ?? null,
  };
}

/** The masters the Adapter may cut from: the post's current, rendered takes, in reading order. */
export async function adapterMastersOf(db: Db, postId: string): Promise<Asset[]> {
  const takes = await db.asset.findMany({
    where: { postId, role: "SHOT", isCurrent: true, status: "READY" },
  });
  return takes.sort((a, b) => compareShotPosition(shotPositionOf(a), shotPositionOf(b)));
}

function adapterMaster(take: Asset): AdapterMaster {
  const position = shotPositionOf(take);
  return {
    assetId: take.id,
    kind: take.kind,
    width: take.width ?? MASTER_SIZE.width,
    height: take.height ?? MASTER_SIZE.height,
    sceneIndex: position.sceneIndex,
    slideIndex: position.slideIndex,
    shotId: take.shotId,
  };
}

/**
 * The variants the post shows now, as the Adapter planned them (in the post's platform order);
 * null when it has none. A revision's AdapterInput.previousVariants.
 */
export async function previousVariantsOf(
  db: Db,
  post: Pick<Post, "id" | "platforms">,
): Promise<AdapterVariant[] | null> {
  const variants = await db.postVariant.findMany({
    where: { postId: post.id },
    select: {
      platform: true,
      format: true,
      frames: { where: CURRENT_FRAME_WHERE, orderBy: frameOrder(), select: { params: true } },
    },
  });
  const planned: AdapterVariant[] = [];
  for (const platform of post.platforms) {
    const variant = variants.find((candidate) => candidate.platform === platform);
    const frames = variant?.frames.flatMap((frame, position) => {
      // A row that no longer parses is left out: the Adapter plans that variant afresh.
      const params = VariantFrameParams.safeParse(frame.params);
      if (!params.success) return [];
      const { sourceAssetId, crop, overlay } = params.data;
      return [{ position, sourceAssetId, crop, overlay }];
    });
    if (variant && frames && frames.length > 0) {
      planned.push({ platform, format: variant.format, frames });
    }
  }
  return planned.length > 0 ? planned : null;
}

export interface AdaptSubject {
  post: Post;
  client: Client;
  copy: CopywriterOutput;
  /** The adapt task's feedback, verbatim; null outside a revision. */
  feedback: Feedback | null;
  previousVariants: AdapterVariant[] | null;
}

export type AdaptPreparation =
  | { kind: "input"; input: AdapterInput; masters: Asset[] }
  /** Nothing for the Adapter to do: no platform of the post takes its type (TikTok stories). */
  | { kind: "noTargets" }
  /** No rendered master to cut frames from. */
  | { kind: "noMasters" };

/** AdapterInput for the post: its brand, masters, the copy the frames carry and its targets. */
export async function prepareAdapt(db: Db, subject: AdaptSubject): Promise<AdaptPreparation> {
  const { post, copy } = subject;
  const adapterCopy = adapterCopyOf(copy);
  const targets = adapterTargets(post, adapterCopy);
  if (targets.length === 0) return { kind: "noTargets" };
  const masters = await adapterMastersOf(db, post.id);
  if (masters.length === 0) return { kind: "noMasters" };
  const input: AdapterInput = {
    brand: brandContextOf(subject.client),
    post: {
      ref: post.ref,
      type: post.type,
      platforms: post.platforms,
      targetDate: post.targetDate ? isoDate(post.targetDate) : null,
    },
    masters: masters.map(adapterMaster),
    copy: adapterCopy,
    targets,
    feedback: subject.feedback,
    previousVariants: subject.previousVariants,
  };
  return { kind: "input", input, masters };
}

/* ─── writing a plan ─────────────────────────────────────────────────────────────────────────── */

export interface PlanWrite {
  post: Pick<Post, "id" | "ref" | "type" | "clientId" | "campaignId">;
  copy: CopywriterOutput;
  /** The masters the plan was made from (prepareAdapt's). */
  masters: readonly Asset[];
  plan: AdapterOutput;
  /** The adapt task that waits on the frames; null for a re-adapt outside any plan. */
  taskId: string | null;
}

type VariantWithFrames = Prisma.PostVariantGetPayload<{
  include: { frames: true };
}>;

function sameJson(a: unknown, b: unknown): boolean {
  return canonicalJson(a) === canonicalJson(b);
}

/** Whether a video's clips are exactly the frames' masters, in order. */
export function videoMatchesFrames(
  clipAssetIds: readonly string[],
  frames: readonly Pick<Asset, "parentAssetId">[],
): boolean {
  return (
    clipAssetIds.length === frames.length &&
    frames.every((frame, index) => frame.parentAssetId === clipAssetIds[index])
  );
}

/**
 * Whether the variant's current frames already are `planned`, rendered: nothing to cut again. A
 * video variant also needs its video assembled from those frames' masters.
 */
function keepsFrames(
  postType: PostType,
  variant: VariantWithFrames,
  planned: AdapterVariant,
): boolean {
  if (variant.format !== planned.format || variant.frames.length !== planned.frames.length) {
    return false;
  }
  const same = planned.frames.every((frame, index) => {
    const current = variant.frames[index]!;
    const params = VariantFrameParams.safeParse(current.params);
    return (
      current.status === "READY" &&
      current.parentAssetId === frame.sourceAssetId &&
      params.success &&
      params.data.sourceAssetId === frame.sourceAssetId &&
      sameJson(params.data.crop, frame.crop) &&
      sameJson(params.data.overlay, frame.overlay)
    );
  });
  if (!same || !isVideoPostType(postType)) return same;
  const overlay = PostVariantOverlay.safeParse(variant.overlay ?? {});
  const video = overlay.success ? overlay.data.video : null;
  return video !== null && videoMatchesFrames(video.clipAssetIds, variant.frames);
}

/** PostVariant.overlay without its video: frames cut again need theirs assembled again. */
function withoutVideo(overlay: Prisma.JsonValue | null): Prisma.InputJsonObject {
  const parsed = overlay === null ? null : PostVariantOverlay.safeParse(overlay);
  const kept = parsed?.success ? parsed.data : {};
  return JSON.parse(JSON.stringify({ ...kept, video: null })) as Prisma.InputJsonObject;
}

function framePrompt(
  post: PlanWrite["post"],
  planned: AdapterVariant,
  frame: AdapterVariant["frames"][number],
): string {
  const where = `${PLATFORM_LABEL[planned.platform]} ${VARIANT_FORMAT_ASPECT_RATIO[planned.format]} frame ${frame.position + 1} of ${planned.frames.length} for ${post.ref}`;
  return frame.overlay ? `${where}: ${frame.overlay.text}` : where;
}

/**
 * Cuts `planned` as the variant's next frame version: its current frames stop being current (one
 * still in flight is REJECTED, so its job stops), and one QUEUED frame per planned frame continues
 * the lineage of the frame it replaces at its position (rootAssetId), cut from its master
 * (parentAssetId). Returns the new frames.
 */
async function recutVariant(
  tx: DbTransaction,
  write: PlanWrite,
  variant: VariantWithFrames,
  planned: AdapterVariant,
  events: EventBatch,
): Promise<Asset[]> {
  const superseded = await tx.asset.updateManyAndReturn({
    where: { variantId: variant.id, ...CURRENT_FRAME_WHERE },
    data: { isCurrent: false },
  });
  const stopped = await tx.asset.updateManyAndReturn({
    where: {
      id: { in: superseded.map((frame) => frame.id) },
      status: { in: ["QUEUED", "RENDERING"] },
    },
    data: { status: "REJECTED" },
  });
  const ended = new Map([...superseded, ...stopped].map((frame) => [frame.id, frame]));
  for (const frame of ended.values()) assetUpdated(events, frame);

  const latest = await tx.asset.aggregate({
    where: { variantId: variant.id, role: "VARIANT_FRAME" },
    _max: { version: true },
  });
  const version = (latest._max.version ?? 0) + 1;
  const replacedAt = new Map(superseded.map((frame) => [frame.position, frame]));
  const masters = new Map(write.masters.map((master) => [master.id, master]));
  const created: Asset[] = [];
  for (const frame of planned.frames) {
    const master = masters.get(frame.sourceAssetId);
    const replaced = replacedAt.get(frame.position);
    const params: VariantFrameParams = {
      sourceAssetId: frame.sourceAssetId,
      crop: frame.crop,
      overlay: frame.overlay,
      taskId: write.taskId,
    };
    let row = await tx.asset.create({
      data: {
        clientId: write.post.clientId,
        campaignId: write.post.campaignId,
        postId: write.post.id,
        variantId: variant.id,
        position: frame.position,
        role: "VARIANT_FRAME",
        kind: "IMAGE",
        status: "QUEUED",
        provider: "sharp",
        prompt: framePrompt(write.post, planned, frame),
        params: JSON.parse(JSON.stringify(params)) as Prisma.InputJsonObject,
        // The master's shot and scene, so the Vault's filters find a frame beside its take.
        shotId: master?.shotId ?? null,
        sceneIndex: master?.sceneIndex ?? null,
        version,
        parentAssetId: frame.sourceAssetId,
        rootAssetId: replaced ? lineageRootId(replaced) : null,
        isCurrent: true,
      },
    });
    if (!replaced) {
      row = await tx.asset.update({ where: { id: row.id }, data: { rootAssetId: row.id } });
    }
    assetUpdated(events, row);
    created.push(row);
  }
  return created;
}

/**
 * Writes the Adapter's plan: one PostVariant per planned platform (its format, and its caption
 * and hashtags from variantTextOf, exactly as publisher.schedule derives them, so the approval hash
 * doesn't move there), and each variant whose frames aren't the plan already cut again
 * (recutVariant; a video variant's stored video is dropped with its old frames). Returns the new
 * QUEUED frames, which queueFrameRenders hands to adapt.render once committed.
 */
export async function writeVariantPlan(
  tx: DbTransaction,
  write: PlanWrite,
  events: EventBatch,
): Promise<Asset[]> {
  const existing = await tx.postVariant.findMany({
    where: { postId: write.post.id },
    include: { frames: { where: CURRENT_FRAME_WHERE, orderBy: frameOrder() } },
  });
  const byPlatform = new Map<Platform, VariantWithFrames>(
    existing.map((variant) => [variant.platform, variant]),
  );
  const created: Asset[] = [];
  for (const planned of write.plan.variants) {
    const text = variantTextOf(write.copy, planned.platform);
    const current = byPlatform.get(planned.platform);
    if (current && keepsFrames(write.post.type, current, planned)) {
      await tx.postVariant.update({ where: { id: current.id }, data: text });
      continue;
    }
    const variant = current
      ? await tx.postVariant.update({
          where: { id: current.id },
          data: { format: planned.format, ...text, overlay: withoutVideo(current.overlay) },
          include: { frames: { where: CURRENT_FRAME_WHERE, orderBy: frameOrder() } },
        })
      : await tx.postVariant.create({
          data: {
            postId: write.post.id,
            platform: planned.platform,
            format: planned.format,
            ...text,
            overlay: withoutVideo(null),
          },
          include: { frames: { where: CURRENT_FRAME_WHERE, orderBy: frameOrder() } },
        });
    created.push(...(await recutVariant(tx, write, variant, planned, events)));
  }
  return created;
}

/**
 * Queues adapt.render for each new frame. A lost enqueue is picked up by the sweeper
 * (driveStaleAdapts), so it is logged rather than failing a change that already committed.
 */
export async function queueFrameRenders(
  deps: Pick<Deps, "queues" | "logger">,
  frames: readonly Pick<Asset, "id" | "variantId" | "position" | "version">[],
  taskId: string | null,
): Promise<void> {
  for (const frame of frames) {
    if (frame.variantId === null || frame.position === null) continue;
    try {
      await enqueueAdaptRender(deps.queues, {
        taskId,
        variantId: frame.variantId,
        position: frame.position,
        version: frame.version,
      });
    } catch (error) {
      deps.logger.warn({ err: error, assetId: frame.id }, "could not enqueue a frame render");
    }
  }
}

/** The variant's assembled video when it was assembled from exactly these frames' masters. */
export function assembledFromFrames(
  variant: { id: string; overlay: Prisma.JsonValue | null },
  frames: readonly Pick<Asset, "parentAssetId">[],
): boolean {
  const video = variantVideoOf(variant);
  return video !== null && videoMatchesFrames(video.clipAssetIds, frames);
}
