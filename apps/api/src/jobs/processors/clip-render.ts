import { randomBytes } from "node:crypto";
import { VideoAssemblyError, videoPosterKey } from "@enmo/providers";
import { TranscriptSegment, VisualStyleTokens, clipCaptionWords } from "@enmo/shared";
import { UnrecoverableError } from "bullmq";
import { z } from "zod";
import { parseStored } from "../../lib/stored";
import { entityUpdated } from "../../realtime/entity";
import { removeRenderedFiles } from "../../services/clips";
import { JOB, parseJobData } from "../queues";
import { runAttempt, type JobProcessor } from "../types";

/**
 * clip.render (media queue, Phase 2 unit G): cuts one kept clip out of its footage with
 * deps.clipCutter: the chosen range to the frame, reframed to 9:16, with the transcript's words
 * burned in word by word, stored under the client's clips; then READY with its file, poster and
 * length. The row was set to RENDERING when "Render" was pressed. Without a video engine on this
 * server, or when ffmpeg can't do it, the clip ends FAILED with a reason the team can read; a
 * hiccup (storage, a killed process) is retried by BullMQ first.
 */
export const clipRenderProcessor: JobProcessor = async (job, deps) => {
  const { clipId } = parseJobData(JOB.clipRender, job.data);
  const clip = await deps.prisma.clipCandidate.findUnique({
    where: { id: clipId },
    include: {
      upload: {
        select: {
          storageKey: true,
          status: true,
          campaignId: true,
          transcript: { select: { segments: true, language: true, status: true } },
        },
      },
      client: { select: { visualStyle: true } },
    },
  });
  if (!clip || clip.status !== "RENDERING") return { skipped: "not waiting to be rendered" };
  const subject = { id: clip.id, clientId: clip.clientId, campaignId: clip.upload.campaignId };

  const fail = async (message: string): Promise<never> => {
    await deps.prisma.clipCandidate.update({
      where: { id: clip.id },
      data: { status: "FAILED", error: message },
    });
    await entityUpdated(deps, "clip", subject);
    throw new UnrecoverableError(message);
  };

  const { upload } = clip;
  if (!upload.storageKey || upload.status !== "READY") {
    return fail("The footage this clip comes from isn't available any more.");
  }
  if (upload.transcript?.status !== "READY") {
    return fail("The transcript this clip's captions come from isn't available any more.");
  }
  const segments = parseStored(
    z.array(TranscriptSegment),
    upload.transcript.segments,
    `Transcript of upload ${clip.uploadId}.segments`,
  );
  const style = parseStored(
    VisualStyleTokens,
    clip.client.visualStyle,
    `Client ${clip.clientId}.visualStyle`,
  );
  // A new key for every render, with 128 random bits: the clip is private footage, and a key
  // nobody can guess is the only protection it has if the storage has no private space.
  const outKey = `clients/${clip.clientId}/clips/${clip.id}-${randomBytes(16).toString("hex")}.mp4`;

  try {
    const result = await deps.clipCutter.cut({
      sourceKey: upload.storageKey,
      startMs: clip.startMs,
      endMs: clip.endMs,
      words: clipCaptionWords(segments, clip.startMs, clip.endMs),
      language: upload.transcript.language,
      fonts: style.typography,
      palette: style.palette,
      outKey,
    });
    // A clip trimmed and rendered again has an older file: it goes once the new one is stored.
    const previous = clip.storageKey;
    await deps.prisma.clipCandidate.update({
      where: { id: clip.id },
      data: {
        status: "READY",
        storageKey: result.storageKey,
        url: result.url,
        posterUrl: result.posterUrl,
        durationSec: result.durationSec,
        bytes: result.bytes,
        error: null,
      },
    });
    if (previous && previous !== result.storageKey) {
      await removeRenderedFiles(deps, [previous, videoPosterKey(previous)]);
    }
    await entityUpdated(deps, "clip", subject);
    return { durationSec: result.durationSec, captionWords: result.captionWords };
  } catch (error) {
    const retryable = error instanceof VideoAssemblyError ? error.retryable : true;
    if (retryable && !runAttempt(job).isLast) throw error;
    deps.logger.error({ err: error, clipId }, "rendering a clip failed");
    return fail(
      error instanceof VideoAssemblyError
        ? error.message
        : "The clip could not be rendered. Try again in a moment.",
    );
  }
};
