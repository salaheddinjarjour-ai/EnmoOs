import type { Asset, Prisma } from "@enmo/db";
import {
  assertStorageKey,
  NoopAssembler,
  VideoAssemblyError,
  videoPosterKey,
  type VideoAssembleRequest,
  type VideoAssembleResult,
  type VideoOverlay,
} from "@enmo/providers";
import {
  CopywriterOutput,
  PostVariantOverlay,
  VisualStyleTokens,
  type StoredVariantVideo,
  type VariantVideoFailure,
} from "@enmo/shared";
import type { Deps } from "../deps";
import type { VideoAssembleJob } from "../jobs/queues";
import type { RunAttempt } from "../jobs/types";
import { parseStored, StoredDataError } from "../lib/stored";
import { sceneClipsOf, unassemblable } from "./scene-clips";
import { onVariantAssembled } from "./variant-completion";
import { EventBatch } from "./events";
import { currentFramesOf, frameParams, isVideoPostType } from "./variant-frames";
import { assembledFromFrames, videoMatchesFrames } from "./variant-plan";

/*
 * video.assemble (DESIGN §F "Adapter formats"): a video variant's (REEL, TIKTOK) scene clips joined
 * into one 9:16 video by deps.videoAssembler (VIDEO_ASSEMBLER: ffmpeg when FFMPEG_PATH is set, else
 * the Noop assembler's first clip with the overlays left as metadata; or Remotion's animated reel,
 * which closes on the client's name).
 *
 * The variant's current frames, in reading order, name the clips: each frame's parentAssetId is
 * its scene's master take (kind, storageKey or url, mimeType, poster, its rendered length), held
 * for its scene's durationSec from Post.copy.script (an assembler that joins clips times them by
 * the script; the Noop assembler sends the first take as rendered, so its video runs as long as
 * that take does); each frame's overlay (VariantFrameParams) is its scene's
 * VideoOverlay; the client's visual style gives the fonts and palette. The result is stored as
 * PostVariantOverlay.video (clipAssetIds = the frames' masters in order), then onVariantAssembled
 * settles the adapt task and tells the web. A job whose `version` is no longer the variant's
 * current frames does nothing; an assembly that no retry can fix, or BullMQ's last attempt, is
 * recorded as PostVariantOverlay.videoFailure (so the sweeper doesn't queue it again) and ends in
 * onVariantAssembled({ok: false}). Except with ffmpeg, when the engine failed rather than the
 * request (a web host killed it, it hung, it wrote nothing) and the first scene really is video:
 * the post isn't held up for it. The variant keeps the Noop assembler's first clip, which the web
 * labels as just that, and an alert says what happened. A still can't stand in for a video.
 */

/** How much of an assembly's error a variant keeps (the alert and hand-off carry it too). */
const FAILURE_REASON_MAX = 500;

/** Where an assembled video goes: one key per variant and frame version (its poster beside it). */
export function variantVideoKey(clientId: string, variantId: string, version: number): string {
  return assertStorageKey(`clients/${clientId}/videos/${variantId}-v${version}.mp4`);
}

type VideoVariant = Prisma.PostVariantGetPayload<{
  select: {
    id: true;
    overlay: true;
    post: {
      select: {
        id: true;
        type: true;
        copy: true;
        clientId: true;
        client: { select: { name: true; visualStyle: true; logoUrl: true } };
        campaign: { select: { status: true } };
      };
    };
  };
}>;

interface Subject {
  variant: VideoVariant;
  /** The variant's current frames, all of the job's version, in reading order. */
  frames: Asset[];
}

/** Whether `frames` are the job's version of the variant's frames (a re-adapt makes the next). */
function isJobVersion(frames: readonly Pick<Asset, "version">[], version: number): boolean {
  return frames.length > 0 && frames.every((frame) => frame.version === version);
}

async function loadSubject(deps: Deps, job: VideoAssembleJob): Promise<Subject | null> {
  const variant = await deps.prisma.postVariant.findUnique({
    where: { id: job.variantId },
    select: {
      id: true,
      overlay: true,
      post: {
        select: {
          id: true,
          type: true,
          copy: true,
          clientId: true,
          client: { select: { name: true, visualStyle: true, logoUrl: true } },
          campaign: { select: { status: true } },
        },
      },
    },
  });
  if (!variant || variant.post.campaign.status === "ARCHIVED") return null;
  if (!isVideoPostType(variant.post.type)) return null;
  const frames = await currentFramesOf(deps.prisma, variant.id);
  return isJobVersion(frames, job.version) ? { variant, frames } : null;
}

/**
 * The assembly request: one clip per frame from its master, timed by the copy's scenes
 * (sceneClipsOf), the frames' overlays, and the variant's design when it has one (ADR-0005): the
 * Remotion engine then renders EnmoDesigned instead of the EnmoReel template.
 */
async function assemblyRequest(
  deps: Deps,
  { variant, frames }: Subject,
  version: number,
): Promise<VideoAssembleRequest> {
  const { post } = variant;
  const style = parseStored(
    VisualStyleTokens,
    post.client.visualStyle,
    `Client ${post.clientId}.visualStyle`,
  );
  const copy =
    post.copy === null ? null : parseStored(CopywriterOutput, post.copy, `Post ${post.id}.copy`);
  const masterIds = frames.flatMap((frame) => (frame.parentAssetId ? [frame.parentAssetId] : []));
  const masters = new Map(
    (await deps.prisma.asset.findMany({ where: { id: { in: masterIds } } })).map((master) => [
      master.id,
      master,
    ]),
  );
  const positions = frames.map((frame, index) => frame.position ?? index);
  const ordered = frames.map((frame, index) => {
    const master = frame.parentAssetId ? masters.get(frame.parentAssetId) : undefined;
    if (!master) {
      throw unassemblable(
        `the master take of frame ${positions[index]! + 1} is no longer rendered`,
      );
    }
    return master;
  });
  const clips = sceneClipsOf(copy, ordered, positions);
  const overlays: VideoOverlay[] = [];
  frames.forEach((frame, index) => {
    const { overlay } = frameParams(frame);
    if (overlay) overlays.push({ ...overlay, sceneIndex: clips[index]!.sceneIndex });
  });
  const design =
    variant.overlay === null
      ? null
      : parseStored(PostVariantOverlay, variant.overlay, `PostVariant ${variant.id}.overlay`)
          .design;

  return {
    clips,
    overlays,
    outKey: variantVideoKey(post.clientId, variant.id, version),
    fonts: style.typography,
    palette: style.palette,
    brandName: post.client.name,
    brandLogoUrl: post.client.logoUrl,
    composition: design ? { kind: "designed", spec: design.spec, musicUrl: design.musicUrl } : null,
  };
}

function storedVideo(
  deps: Deps,
  request: VideoAssembleRequest,
  result: VideoAssembleResult,
  frames: readonly Asset[],
  assembler: StoredVariantVideo["assembler"] = deps.videoAssembler.name,
): StoredVariantVideo {
  return {
    assembler,
    composition: result.composition,
    storageKey: result.storageKey,
    // The Noop assembler keeps a clip that only has a URL where it is.
    url: result.storageKey ? deps.storage.publicUrl(result.storageKey) : request.clips[0]!.url,
    posterKey: result.posterKey,
    posterUrl: result.posterKey ? deps.storage.publicUrl(result.posterKey) : null,
    durationSec: result.durationSec,
    overlaysBurned: result.overlaysBurned,
    clipAssetIds: frames.map((frame) => frame.parentAssetId!),
    clipDurationsSec: result.clipDurationsSec,
  };
}

/**
 * Stores the video on the variant, unless a re-adapt cut its frames again meanwhile. The variant
 * row is locked first: a re-adapt updates it when it cuts the next version, so either that
 * commits first and this sees the new frames, or this commits first and the re-adapt drops the
 * video with the frames it replaces.
 */
async function storeVideo(
  deps: Deps,
  job: VideoAssembleJob,
  video: StoredVariantVideo,
): Promise<boolean> {
  return deps.prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "PostVariant" WHERE id = ${job.variantId} FOR NO KEY UPDATE`;
    const current = await currentFramesOf(tx, job.variantId);
    if (
      !isJobVersion(current, job.version) ||
      current.some((frame) => frame.status !== "READY") ||
      !videoMatchesFrames(video.clipAssetIds, current)
    ) {
      return false;
    }
    const row = await tx.postVariant.findUnique({
      where: { id: job.variantId },
      select: { overlay: true },
    });
    if (!row) return false;
    const kept =
      row.overlay === null
        ? {}
        : parseStored(PostVariantOverlay, row.overlay, `PostVariant ${job.variantId}.overlay`);
    await tx.postVariant.update({
      where: { id: job.variantId },
      data: { overlay: overlayJson({ ...kept, video, videoFailure: null }) },
    });
    return true;
  });
}

function overlayJson(overlay: object): Prisma.InputJsonObject {
  return JSON.parse(JSON.stringify(overlay)) as Prisma.InputJsonObject;
}

/**
 * Records on the variant that its video won't assemble from this version of its frames, unless
 * they were cut again meanwhile; whether it did. The sweeper leaves such a variant alone: every
 * re-drive would fail the same way and raise the same alert. A malformed overlay is replaced.
 */
async function recordFailure(deps: Deps, job: VideoAssembleJob, reason: string): Promise<boolean> {
  return deps.prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "PostVariant" WHERE id = ${job.variantId} FOR NO KEY UPDATE`;
    if (!isJobVersion(await currentFramesOf(tx, job.variantId), job.version)) return false;
    const row = await tx.postVariant.findUnique({
      where: { id: job.variantId },
      select: { overlay: true },
    });
    if (!row) return false;
    const parsed = PostVariantOverlay.safeParse(row.overlay ?? {});
    const videoFailure: VariantVideoFailure = {
      version: job.version,
      reason: reason.slice(0, FAILURE_REASON_MAX),
    };
    await tx.postVariant.update({
      where: { id: job.variantId },
      data: { overlay: overlayJson({ ...(parsed.success ? parsed.data : {}), videoFailure }) },
    });
    return true;
  });
}

/** Removes what an assembly wrote for frames that were cut again before it was stored. */
async function discard(
  deps: Deps,
  request: VideoAssembleRequest,
  result: VideoAssembleResult,
): Promise<void> {
  // Only the assembler's own files: the Noop assembler's result is a master's clip.
  const own = [request.outKey, videoPosterKey(request.outKey)];
  for (const key of [result.storageKey, result.posterKey]) {
    if (key && own.includes(key)) await deps.storage.delete(key).catch(() => undefined);
  }
}

/** Whether the engine failed, not the request: retrying the same request might have worked. */
function isEngineFailure(error: unknown): boolean {
  if (error instanceof VideoAssemblyError) return error.retryable || error.infrastructure;
  return !(error instanceof StoredDataError);
}

/**
 * ffmpeg gave up for good: the variant keeps its first clip as the Noop assembler would send it.
 * False when that clip isn't video, or when its frames were cut again meanwhile.
 */
async function keepFirstClip(
  deps: Deps,
  job: VideoAssembleJob,
  { variant, frames }: Subject,
  request: VideoAssembleRequest,
  reason: string,
): Promise<boolean> {
  const first = request.clips[0];
  if (first?.kind !== "VIDEO" || first.mimeType?.startsWith("image/")) return false;
  const noop = new NoopAssembler();
  const result = await noop.assemble(request).catch(() => null);
  if (!result) return false;
  const video = storedVideo(deps, request, result, frames, noop.name);
  if (!(await storeVideo(deps, job, video))) return false;
  deps.logger.warn(
    { variantId: variant.id, reason },
    "ffmpeg gave up on a video: keeping its first clip",
  );
  const events = new EventBatch();
  events.alert({
    kind: "failed",
    entityType: "PostVariant",
    entityId: variant.id,
    message: `A video was left as its first clip because it couldn't be put together: ${reason.slice(0, FAILURE_REASON_MAX)}`,
    clientId: variant.post.clientId,
    campaignId: null,
  });
  await events.publish(deps);
  return true;
}

export async function assembleVariantVideo(
  deps: Deps,
  job: VideoAssembleJob,
  attempt: RunAttempt,
): Promise<void> {
  const subject = await loadSubject(deps, job);
  if (!subject) return;
  const { variant, frames } = subject;
  // onFrameRendered queues the assembly again once the last frame is in.
  if (frames.some((frame) => frame.status !== "READY")) return;
  if (assembledFromFrames(variant, frames)) {
    // A retry after the video was stored: what follows it is idempotent.
    await onVariantAssembled(deps, variant.id, { ok: true });
    return;
  }

  let request: VideoAssembleRequest | null = null;
  try {
    request = await assemblyRequest(deps, subject, job.version);
    const result = await deps.videoAssembler.assemble(request);
    const video = storedVideo(deps, request, result, frames);
    if (!(await storeVideo(deps, job, video))) {
      await discard(deps, request, result);
      return;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const permanent =
      (error instanceof VideoAssemblyError && !error.retryable) || error instanceof StoredDataError;
    const reason = permanent ? message : `gave up after every retry: ${message}`;
    const givenUp = permanent || attempt.isLast;
    if (
      givenUp &&
      request &&
      deps.videoAssembler.name === "ffmpeg" &&
      isEngineFailure(error) &&
      (await keepFirstClip(deps, job, subject, request, reason))
    ) {
      await onVariantAssembled(deps, job.variantId, { ok: true });
      return;
    }
    if (givenUp && (await recordFailure(deps, job, reason))) {
      await onVariantAssembled(deps, job.variantId, { ok: false, reason });
    }
    if (permanent) return;
    throw error;
  }
  await onVariantAssembled(deps, variant.id, { ok: true });
}
