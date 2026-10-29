import type { Asset, Client, DbClient, DbTransaction, Post, Prisma } from "@enmo/db";
import {
  ASPECT_RATIO_SIZE,
  CopywriterOutput,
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
  type Feedback,
  type Platform,
  type ShotPosition,
  type StoredVariantDesign,
  type StoredVariantVideo,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { enqueueAdaptRender } from "../jobs/queues";
import { sha256 } from "../lib/tokens";
import { canonicalJson } from "./approval-round";
import { brandContextOf, isoDate } from "./context";
import type { EventBatch } from "./events";
import { assetUpdated, lineageRootId, takeParams } from "./takes";
import { CURRENT_FRAME_WHERE, frameOrder, isVideoPostType, variantVideoOf } from "./variant-frames";

/*
 * The Adapter's plan in and out of the database (DESIGN §C "Adapter", §F "Adapter formats"):
 * AdapterInput built from the post's current masters and copy, and a plan written as the storage
 * contract of variant-frames.ts has it. A variant whose current frames already are the plan (same
 * masters, crops and overlays, all rendered, a video variant's video assembled from them and timed
 * as the script is now) keeps them; any other is cut again, every frame of it, as the variant's
 * next frame version. Every planned variant records what it was planned from (cutFrom,
 * adaptBasisOf), so a post outside any plan whose masters or frame words moved on since is known
 * to be owed a re-cut (variantsInStep).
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

/**
 * What an Adapter plan is made from: the masters it may cut (in reading order) and the words the
 * frames carry (adapterCopyOf). The key of PostVariantOverlay.cutFrom.
 */
export function adaptBasisOf(
  masters: readonly Pick<Asset, "id">[],
  copy: CopywriterOutput,
): string {
  return sha256(
    canonicalJson({ masters: masters.map((master) => master.id), words: adapterCopyOf(copy) }),
  );
}

/** The key PostVariantOverlay.cutFrom holds, or null when it has none (or doesn't parse). */
function cutFromOf(overlay: Prisma.JsonValue | null): string | null {
  const parsed = PostVariantOverlay.safeParse(overlay ?? {});
  return parsed.success ? parsed.data.cutFrom : null;
}

/**
 * Whether every variant the Adapter cut for the post was planned from what the post shows now (its
 * current masters and copy). False when one of them is out of step: a take was replaced or the
 * frames' words edited since, or it doesn't say what it was planned from. A post without cut
 * variants is trivially in step.
 */
export async function variantsInStep(db: Db, post: Pick<Post, "id" | "copy">): Promise<boolean> {
  const variants = await db.postVariant.findMany({
    where: { postId: post.id, frames: { some: CURRENT_FRAME_WHERE } },
    select: { overlay: true },
  });
  if (variants.length === 0) return true;
  const copy = CopywriterOutput.safeParse(post.copy);
  if (!copy.success) return false;
  const basis = adaptBasisOf(await adapterMastersOf(db, post.id), copy.data);
  return variants.every((variant) => cutFromOf(variant.overlay) === basis);
}

/**
 * How long the clip of the scene at `position` plays in a video assembled from its takes: the
 * script's scene length, else the take's own; null when neither is known.
 */
export function sceneClipSeconds(
  copy: Pick<CopywriterOutput, "script"> | null,
  position: number,
  master: Pick<Asset, "durationSec"> | undefined,
): number | null {
  const seconds = copy?.script?.scenes[position]?.durationSec ?? master?.durationSec ?? null;
  return seconds !== null && seconds > 0 ? seconds : null;
}

function sameSeconds(a: readonly (number | null)[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((seconds, index) => seconds === b[index]);
}

/**
 * Whether a video was timed as the scenes are now: an assembler that joins clips holds each for
 * its scene's length, so a retimed script needs it assembled again. The noop assembler's video is
 * one take as rendered, which no timing changes; any other without its timings is stale.
 */
function timedLike(video: StoredVariantVideo, wanted: readonly (number | null)[]): boolean {
  if (video.clipDurationsSec === null) return video.assembler === "noop";
  return sameSeconds(wanted, video.clipDurationsSec);
}

/**
 * Whether `copy` retimes a video one of the post's variants has: its clips were held for scene
 * lengths other than the copy's now (videos the noop assembler kept as rendered never are).
 */
export async function videoTimingChanged(
  db: Db,
  postId: string,
  copy: CopywriterOutput,
): Promise<boolean> {
  const variants = await db.postVariant.findMany({
    where: { postId },
    select: {
      overlay: true,
      frames: {
        where: CURRENT_FRAME_WHERE,
        orderBy: frameOrder(),
        select: { position: true, parent: { select: { durationSec: true } } },
      },
    },
  });
  return variants.some((variant) => {
    const parsed = PostVariantOverlay.safeParse(variant.overlay ?? {});
    const video = parsed.success ? parsed.data.video : null;
    if (!video || variant.frames.length === 0) return false;
    const wanted = variant.frames.map((frame, index) =>
      sceneClipSeconds(copy, frame.position ?? index, frame.parent ?? undefined),
    );
    return !timedLike(video, wanted);
  });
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
  /**
   * The Designer's composition for a video post (ADR-0005, design.ts), written on every variant
   * the plan has and rendered by video.assemble; null for photo posts (and a design step that was
   * skipped).
   */
  design: StoredVariantDesign | null;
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
 * video variant also needs its video assembled from those frames' masters, timed as the script's
 * scenes are now, and designed as the plan designs it now (a new spec needs a new render, so the
 * variant is cut again and its video assembled from the new design).
 */
export function keepsFrames(
  write: PlanWrite,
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
  if (!same || !isVideoPostType(write.post.type)) return same;
  const overlay = PostVariantOverlay.safeParse(variant.overlay ?? {});
  const video = overlay.success ? overlay.data.video : null;
  if (video === null || !videoMatchesFrames(video.clipAssetIds, variant.frames)) return false;
  const masters = new Map(write.masters.map((master) => [master.id, master]));
  const wanted = planned.frames.map((frame) =>
    sceneClipSeconds(write.copy, frame.position, masters.get(frame.sourceAssetId)),
  );
  if (!timedLike(video, wanted)) return false;
  const design = overlay.success ? overlay.data.design : null;
  return sameJson(design?.spec ?? null, write.design?.spec ?? null);
}

function overlayJson(overlay: object): Prisma.InputJsonObject {
  return JSON.parse(JSON.stringify(overlay)) as Prisma.InputJsonObject;
}

/** PostVariant.overlay as it is (a malformed one dropped), planned from `cutFrom` and `design`. */
function withCutFrom(
  overlay: Prisma.JsonValue | null,
  cutFrom: string,
  design: StoredVariantDesign | null,
): Prisma.InputJsonObject {
  const parsed = overlay === null ? null : PostVariantOverlay.safeParse(overlay);
  return overlayJson({ ...(parsed?.success ? parsed.data : {}), cutFrom, design });
}

/**
 * PostVariant.overlay without its video, planned from `cutFrom` and `design`: frames cut again
 * need theirs assembled again (and an assembly that gave up on the old frames may well work on the
 * new ones).
 */
function withoutVideo(
  overlay: Prisma.JsonValue | null,
  cutFrom: string,
  design: StoredVariantDesign | null,
): Prisma.InputJsonObject {
  const parsed = overlay === null ? null : PostVariantOverlay.safeParse(overlay);
  const kept = parsed?.success ? parsed.data : {};
  return overlayJson({ ...kept, video: null, videoFailure: null, cutFrom, design });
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
 * (recutVariant; a video variant's stored video is dropped with its old frames). Each records what
 * it was planned from (cutFrom) and, for a video post, the design its video renders (design,
 * ADR-0005). The post's variant rows are locked before they are read, so a
 * video stored meanwhile (variant-video.ts storeVideo locks its row too) is either seen here or
 * sees the new frames. Returns the new QUEUED frames, which queueFrameRenders hands to adapt.render
 * once committed.
 */
export async function writeVariantPlan(
  tx: DbTransaction,
  write: PlanWrite,
  events: EventBatch,
): Promise<Asset[]> {
  await tx.$queryRaw`SELECT id FROM "PostVariant" WHERE "postId" = ${write.post.id} ORDER BY id FOR NO KEY UPDATE`;
  const existing = await tx.postVariant.findMany({
    where: { postId: write.post.id },
    include: { frames: { where: CURRENT_FRAME_WHERE, orderBy: frameOrder() } },
  });
  const byPlatform = new Map<Platform, VariantWithFrames>(
    existing.map((variant) => [variant.platform, variant]),
  );
  const cutFrom = adaptBasisOf(write.masters, write.copy);
  const created: Asset[] = [];
  for (const planned of write.plan.variants) {
    const text = variantTextOf(write.copy, planned.platform);
    const current = byPlatform.get(planned.platform);
    if (current && keepsFrames(write, current, planned)) {
      await tx.postVariant.update({
        where: { id: current.id },
        data: { ...text, overlay: withCutFrom(current.overlay, cutFrom, write.design) },
      });
      continue;
    }
    const variant = current
      ? await tx.postVariant.update({
          where: { id: current.id },
          data: {
            format: planned.format,
            ...text,
            overlay: withoutVideo(current.overlay, cutFrom, write.design),
          },
          include: { frames: { where: CURRENT_FRAME_WHERE, orderBy: frameOrder() } },
        })
      : await tx.postVariant.create({
          data: {
            postId: write.post.id,
            platform: planned.platform,
            format: planned.format,
            ...text,
            overlay: withoutVideo(null, cutFrom, write.design),
          },
          include: { frames: { where: CURRENT_FRAME_WHERE, orderBy: frameOrder() } },
        });
    created.push(...(await recutVariant(tx, write, variant, planned, events)));
  }
  return created;
}

/** Jobs whose variant is out (or going out): its text is what the platform has. */
const OUT_PUBLISH_STATUSES: ReadonlySet<string> = new Set(["PUBLISHING", "PUBLISHED"]);

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

/**
 * A copy change no adapt task follows (a human edit that leaves the frames' words alone): each
 * variant's caption and hashtags follow the copy now, from variantTextOf exactly as
 * writeVariantPlan and publisher.schedule derive them, so reviewers see (and the next round
 * hashes) the text that will go out. Returns whether any variant changed.
 */
export async function refreshVariantText(
  tx: DbTransaction,
  postId: string,
  copy: CopywriterOutput,
): Promise<boolean> {
  const variants = await tx.postVariant.findMany({
    where: { postId },
    select: {
      id: true,
      platform: true,
      caption: true,
      hashtags: true,
      publishJob: { select: { status: true } },
    },
  });
  let changed = false;
  for (const variant of variants) {
    if (variant.publishJob && OUT_PUBLISH_STATUSES.has(variant.publishJob.status)) continue;
    const text = variantTextOf(copy, variant.platform);
    if (variant.caption === text.caption && sameList(variant.hashtags, text.hashtags)) continue;
    await tx.postVariant.update({ where: { id: variant.id }, data: text });
    changed = true;
  }
  return changed;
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

/**
 * Whether every variant of the post that the Adapter cut can publish: each has current frames, all
 * READY, and a video variant (REEL, TIKTOK) has its video assembled from exactly those frames'
 * masters. A post without cut variants is trivially ready.
 */
export async function variantsReady(db: Db, postId: string): Promise<boolean> {
  const post = await db.post.findUnique({
    where: { id: postId },
    select: {
      type: true,
      variants: {
        select: {
          id: true,
          overlay: true,
          frames: {
            where: CURRENT_FRAME_WHERE,
            orderBy: frameOrder(),
            select: { status: true, parentAssetId: true },
          },
        },
      },
    },
  });
  if (!post) return false;
  return post.variants.every((variant) => {
    if (variant.frames.length === 0) return true;
    if (!variant.frames.every((frame) => frame.status === "READY")) return false;
    return !isVideoPostType(post.type) || assembledFromFrames(variant, variant.frames);
  });
}

/** The variant's assembled video when it was assembled from exactly these frames' masters. */
export function assembledFromFrames(
  variant: { id: string; overlay: Prisma.JsonValue | null },
  frames: readonly Pick<Asset, "parentAssetId">[],
): boolean {
  const video = variantVideoOf(variant);
  return video !== null && videoMatchesFrames(video.clipAssetIds, frames);
}
