import { UnrecoverableError } from "bullmq";
import type { Deps } from "../deps";
import type { VideoAssembleJob } from "../jobs/queues";
import type { RunAttempt } from "../jobs/types";

/*
 * video.assemble (DESIGN §F "Adapter formats"): a video variant's (REEL, TIKTOK) scene clips joined
 * into one 9:16 video by deps.videoAssembler. Owned by Phase 5 U3; Step A left the final signature
 * and the processor that calls it (jobs/processors/video-assemble.ts).
 *
 * The variant's current frames (variant-frames.ts), in reading order, name the clips: each frame's
 * parentAssetId is its scene's master take (kind, storageKey or url, mimeType, poster), held for
 * its scene's durationSec from Post.copy.script; each frame's overlay (VariantFrameParams) is its
 * scene's VideoOverlay; the client's visual style gives the fonts and palette. The result is stored
 * as PostVariantOverlay.video (StoredVariantVideo, clipAssetIds = the frames' masters in order,
 * urls from deps.storage.publicUrl), then variants.ts onVariantAssembled settles the adapt task. A
 * job whose `version` is no longer the variant's current frames does nothing. A VideoAssemblyError
 * that isn't retryable, or BullMQ's last attempt, ends in onVariantAssembled({ok: false}).
 */
export function assembleVariantVideo(
  _deps: Deps,
  job: VideoAssembleJob,
  _attempt: RunAttempt,
): Promise<void> {
  return Promise.reject(
    new UnrecoverableError(
      `video.assemble for variant ${job.variantId} has no assembler wiring yet`,
    ),
  );
}
