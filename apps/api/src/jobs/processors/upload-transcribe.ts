import {
  StorageCopyError,
  TranscriptionError,
  mediaDurationSec,
  withLocalCopy as storedFile,
} from "@enmo/providers";
import { TRANSCRIBED_UPLOAD_KINDS } from "@enmo/shared";
import { UnrecoverableError } from "bullmq";
import type { Deps } from "../../deps";
import { entityUpdated } from "../../realtime/entity";
import { queueOnboardingRun, shouldOnboardOnTranscript } from "../../services/onboarding";
import { JOB, parseJobData } from "../queues";
import { runAttempt, type JobProcessor } from "../types";

/**
 * upload.transcribe (media queue): turns a READY footage or voice-note upload into its Transcript.
 * The language the team asked for (or none, to detect it) is read from the Transcript row, which
 * the upload (or a "transcribe again") queued. Marks it RUNNING, gets a readable copy of the file,
 * stores the recording's length from the file's own header, asks deps.transcription, and stores
 * the text, language, segments and word timings. A busy provider is retried by BullMQ; anything
 * else ends as a FAILED transcript with a reason the team can read, and the job fails with it.
 */
export const uploadTranscribeProcessor: JobProcessor = async (job, deps) => {
  const { uploadId } = parseJobData(JOB.uploadTranscribe, job.data);
  const upload = await deps.prisma.upload.findUnique({
    where: { id: uploadId },
    include: { transcript: true },
  });
  if (!upload?.storageKey || upload.status !== "READY") return { skipped: "not stored yet" };
  if (!TRANSCRIBED_UPLOAD_KINDS.includes(upload.kind)) return { skipped: "not a spoken kind" };
  const subject = { id: upload.id, clientId: upload.clientId, campaignId: upload.campaignId };

  const provider = deps.transcription.name;
  const asked = upload.transcript?.language ?? null;
  await setTranscript(deps, upload.id, { status: "RUNNING", provider, error: null });
  await entityUpdated(deps, "upload", subject);

  try {
    const { result, fileLength } = await withLocalCopy(
      deps,
      upload.storageKey,
      async (filePath) => {
        const fileLength = await storeFileLength(deps, upload, filePath);
        const result = await deps.transcription.transcribe({
          filePath,
          fileName: upload.fileName,
          mimeType: upload.mimeType,
          bytes: Number(upload.bytes),
          language: asked,
        });
        return { result, fileLength };
      },
    );
    await setTranscript(deps, upload.id, {
      status: "READY",
      provider,
      error: null,
      language: result.language ?? asked,
      text: result.text,
      segments: result.segments,
    });
    // When the header doesn't say, the service's reading of the length is kept. The mock reads
    // none, and earlier versions stored the length of its sample sentences as the recording's, so
    // a mock run over an earlier mock transcript clears the stored length instead of leaving an
    // invented one on the shelf; a length a real service read stays.
    if (fileLength === null) {
      const invented = provider === "mock" && upload.transcript?.provider === "mock";
      const durationSec = result.durationSec ?? (invented ? null : upload.durationSec);
      if (durationSec !== upload.durationSec) {
        await deps.prisma.upload.update({ where: { id: upload.id }, data: { durationSec } });
      }
    }
    await entityUpdated(deps, "upload", subject);
    // While the client is still being onboarded, a transcript is new material (roadmap item 2).
    if (await shouldOnboardOnTranscript(deps, upload.clientId)) {
      await queueOnboardingRun(deps, upload.clientId, "transcript").catch((error: unknown) => {
        deps.logger.warn({ err: error, uploadId }, "could not queue the client's onboarding");
      });
    }
    return { segments: result.segments.length, language: result.language };
  } catch (error) {
    const retryable = error instanceof TranscriptionError ? error.retryable : true;
    if (retryable && !runAttempt(job).isLast) {
      // BullMQ tries again: show it as waiting, not stuck on RUNNING.
      await setTranscript(deps, upload.id, { status: "QUEUED" });
      await entityUpdated(deps, "upload", subject);
      throw error;
    }
    deps.logger.error({ err: error, uploadId }, "transcription failed");
    const message =
      error instanceof TranscriptionError
        ? error.message
        : "The transcript could not be made. Try again in a moment.";
    await setTranscript(deps, upload.id, { status: "FAILED", error: message });
    await entityUpdated(deps, "upload", subject);
    throw new UnrecoverableError(message);
  }
};

/**
 * Stores how long the recording runs, as its file's header says (MP4, MOV, M4A, WebM, Matroska),
 * before the transcript is asked for, so a failed transcript still leaves it. It replaces any
 * length stored before. Null when the header doesn't say.
 */
async function storeFileLength(
  deps: Deps,
  upload: { id: string; durationSec: number | null },
  filePath: string,
): Promise<number | null> {
  const seconds = await mediaDurationSec(filePath);
  if (seconds !== null && seconds !== upload.durationSec) {
    await deps.prisma.upload.update({ where: { id: upload.id }, data: { durationSec: seconds } });
  }
  return seconds;
}

async function setTranscript(
  deps: Deps,
  uploadId: string,
  data: {
    status: "QUEUED" | "RUNNING" | "READY" | "FAILED";
    provider?: string;
    error?: string | null;
    language?: string | null;
    text?: string;
    segments?: unknown[];
  },
): Promise<void> {
  const { segments, ...rest } = data;
  const fields = { ...rest, ...(segments ? { segments: segments as object[] } : {}) };
  // The row exists once an upload is stored; a hand-queued job for an older one makes it here.
  await deps.prisma.transcript.upsert({
    where: { uploadId },
    create: { uploadId, provider: deps.transcription.name, ...fields },
    update: fields,
  });
}

/**
 * Runs `use` with the stored file on local disk (in place for the local driver, else a copy
 * streamed through Storage from the private space and removed after: the shared helper in
 * @enmo/providers, which the clip cutter uses too; nothing is fetched by URL). A file that can't
 * be read is a TranscriptionError.
 */
async function withLocalCopy<T>(
  deps: Deps,
  key: string,
  use: (filePath: string) => Promise<T>,
): Promise<T> {
  try {
    return await storedFile(deps.storage, key, use, {
      maxBytes: deps.config.UPLOAD_MAX_BYTES,
    });
  } catch (error) {
    if (error instanceof StorageCopyError) {
      throw new TranscriptionError(error.message, { retryable: error.retryable });
    }
    throw error;
  }
}
