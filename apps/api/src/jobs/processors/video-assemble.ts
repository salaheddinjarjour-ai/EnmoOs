import { DelayedError } from "bullmq";
import { assembleVariantVideo } from "../../orchestrator/variant-video";
import { JOB, parseJobData } from "../queues";
import { runAttempt, type JobProcessor } from "../types";

/**
 * video.assemble (media queue, DESIGN §D/§F). Parses VideoAssembleJob and joins the video
 * variant's scene clips with deps.videoAssembler (orchestrator/variant-video.ts): as VIDEO_ASSEMBLER
 * says, ffmpeg when FFMPEG_PATH is set, Remotion when chosen, else the NoopAssembler's first clip
 * with the overlays left as metadata. The result is stored on PostVariant.overlay and the adapt
 * task is told.
 *
 * The media queue runs several jobs at once, but a web host shares its machine, so this process
 * runs one ffmpeg assembly at a time. A video that finds one running goes back on the queue rather
 * than waiting here, which would keep a slot from the renders. That costs it no attempt.
 */
const assembling = new WeakSet<object>();

/** How long a video waits before it looks again; a render takes seconds. */
export const VIDEO_BUSY_DELAY_MS = 3_000;

export const videoAssembleProcessor: JobProcessor = async (job, deps) => {
  const data = parseJobData(JOB.videoAssemble, job.data);
  const engine = deps.videoAssembler;
  if (engine.name !== "ffmpeg") {
    await assembleVariantVideo(deps, data, runAttempt(job));
    return;
  }
  if (assembling.has(engine) && job.moveToDelayed && job.token) {
    await job.moveToDelayed(Date.now() + VIDEO_BUSY_DELAY_MS, job.token);
    throw new DelayedError();
  }
  assembling.add(engine);
  try {
    await assembleVariantVideo(deps, data, runAttempt(job));
  } finally {
    assembling.delete(engine);
  }
};
