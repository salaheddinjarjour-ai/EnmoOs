import type { Asset, Prisma } from "@enmo/db";
import {
  assertStorageKey,
  VideoAssemblyError,
  videoPosterKey,
  type VideoAssembleRequest,
  type VideoAssembleResult,
  type VideoClip,
  type VideoOverlay,
} from "@enmo/providers";
import {
  CopywriterOutput,
  PostVariantOverlay,
  VisualStyleTokens,
  type StoredVariantVideo,
} from "@enmo/shared";
import type { Deps } from "../deps";
import type { VideoAssembleJob } from "../jobs/queues";
import type { RunAttempt } from "../jobs/types";
import { parseStored, StoredDataError } from "../lib/stored";
import { takeParams } from "./takes";
import { onVariantAssembled } from "./variant-completion";
import { currentFramesOf, frameParams, isVideoPostType } from "./variant-frames";
import { assembledFromFrames, videoMatchesFrames } from "./variant-plan";

/*
 * video.assemble (DESIGN §F "Adapter formats"): a video variant's (REEL, TIKTOK) scene clips joined
 * into one 9:16 video by deps.videoAssembler (ffmpeg when FFMPEG_PATH is set, else the Noop
 * assembler's first clip with the overlays left as metadata).
 *
 * The variant's current frames, in reading order, name the clips: each frame's parentAssetId is
 * its scene's master take (kind, storageKey or url, mimeType, poster), held for its scene's
 * durationSec from Post.copy.script; each frame's overlay (VariantFrameParams) is its scene's
 * VideoOverlay; the client's visual style gives the fonts and palette. The result is stored as
 * PostVariantOverlay.video (clipAssetIds = the frames' masters in order), then onVariantAssembled
 * settles the adapt task and tells the web. A job whose `version` is no longer the variant's
 * current frames does nothing; an assembly that no retry can fix, or BullMQ's last attempt, ends
 * in onVariantAssembled({ok: false}).
 */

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
        client: { select: { visualStyle: true } };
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
          client: { select: { visualStyle: true } },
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

/** Refuses what no retry can fix: the frames' masters or the copy's scenes are gone or broken. */
function unassemblable(message: string): VideoAssemblyError {
  return new VideoAssemblyError(message, { retryable: false });
}

/** The still a still-image master shows as its own poster; a clip's poster from its take. */
function posterKeyOf(master: Asset): string | null {
  return (
    takeParams(master).posterStorageKey ??
    (master.mimeType?.startsWith("image/") ? master.storageKey : null)
  );
}

/** The assembly request: one clip per frame from its master, timed by the copy's scenes. */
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
  const scenes = copy?.script?.scenes ?? [];
  const masterIds = frames.flatMap((frame) => (frame.parentAssetId ? [frame.parentAssetId] : []));
  const masters = new Map(
    (await deps.prisma.asset.findMany({ where: { id: { in: masterIds } } })).map((master) => [
      master.id,
      master,
    ]),
  );

  const clips: VideoClip[] = [];
  const overlays: VideoOverlay[] = [];
  for (const frame of frames) {
    const position = frame.position ?? clips.length;
    const master = frame.parentAssetId ? masters.get(frame.parentAssetId) : undefined;
    if (!master || master.status !== "READY" || (!master.storageKey && !master.url)) {
      throw unassemblable(`the master take of frame ${position + 1} is no longer rendered`);
    }
    const scene = scenes[position];
    const durationSec = scene?.durationSec ?? master.durationSec;
    if (!durationSec || durationSec <= 0) {
      throw unassemblable(`scene ${position + 1} of the script has no length`);
    }
    const sceneIndex = scene?.index ?? master.sceneIndex ?? position;
    clips.push({
      sceneIndex,
      kind: master.kind,
      storageKey: master.storageKey,
      url: master.url,
      mimeType: master.mimeType,
      durationSec,
      posterKey: posterKeyOf(master),
    });
    const { overlay } = frameParams(frame);
    if (overlay) overlays.push({ ...overlay, sceneIndex });
  }

  return {
    clips,
    overlays,
    outKey: variantVideoKey(post.clientId, variant.id, version),
    fonts: style.typography,
    palette: style.palette,
  };
}

function storedVideo(
  deps: Deps,
  request: VideoAssembleRequest,
  result: VideoAssembleResult,
  frames: readonly Asset[],
): StoredVariantVideo {
  return {
    assembler: deps.videoAssembler.name,
    storageKey: result.storageKey,
    // The Noop assembler keeps a clip that only has a URL where it is.
    url: result.storageKey ? deps.storage.publicUrl(result.storageKey) : request.clips[0]!.url,
    posterKey: result.posterKey,
    posterUrl: result.posterKey ? deps.storage.publicUrl(result.posterKey) : null,
    durationSec: result.durationSec,
    overlaysBurned: result.overlaysBurned,
    clipAssetIds: frames.map((frame) => frame.parentAssetId!),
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
      data: { overlay: JSON.parse(JSON.stringify({ ...kept, video })) as Prisma.InputJsonObject },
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

/** Whether the job still assembles the variant's current frames (nothing else to settle if not). */
async function stillCurrent(deps: Deps, job: VideoAssembleJob): Promise<boolean> {
  return isJobVersion(await currentFramesOf(deps.prisma, job.variantId), job.version);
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

  try {
    const request = await assemblyRequest(deps, subject, job.version);
    const result = await deps.videoAssembler.assemble(request);
    const video = storedVideo(deps, request, result, frames);
    if (!(await storeVideo(deps, job, video))) {
      await discard(deps, request, result);
      return;
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const permanent =
      (error instanceof VideoAssemblyError && !error.retryable) || error instanceof StoredDataError;
    if ((permanent || attempt.isLast) && (await stillCurrent(deps, job))) {
      await onVariantAssembled(deps, job.variantId, {
        ok: false,
        reason: permanent ? reason : `gave up after every retry: ${reason}`,
      });
    }
    if (permanent) return;
    throw error;
  }
  await onVariantAssembled(deps, variant.id, { ok: true });
}
