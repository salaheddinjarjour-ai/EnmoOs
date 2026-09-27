import { assembleVariantVideo } from "../../orchestrator/variant-video";
import { JOB, parseJobData } from "../queues";
import { runAttempt, type JobProcessor } from "../types";

/**
 * video.assemble (media queue, DESIGN §D/§F). Parses VideoAssembleJob and joins the video
 * variant's scene clips with deps.videoAssembler (orchestrator/variant-video.ts): as VIDEO_ASSEMBLER
 * says, ffmpeg when FFMPEG_PATH is set, Remotion when chosen, else the NoopAssembler's first clip
 * with the overlays left as metadata. The result is stored on PostVariant.overlay and the adapt
 * task is told.
 */
export const videoAssembleProcessor: JobProcessor = async (job, deps) => {
  await assembleVariantVideo(deps, parseJobData(JOB.videoAssemble, job.data), runAttempt(job));
};
