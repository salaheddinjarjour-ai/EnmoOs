import { createWriteStream } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { LocalStorage, TranscriptionError } from "@enmo/providers";
import { TRANSCRIBED_UPLOAD_KINDS } from "@enmo/shared";
import { UnrecoverableError } from "bullmq";
import type { Deps } from "../../deps";
import { entityUpdated } from "../../realtime/entity";
import { JOB, parseJobData } from "../queues";
import { runAttempt, type JobProcessor } from "../types";

/**
 * upload.transcribe (media queue): turns a READY footage or voice-note upload into its Transcript.
 * The language the team asked for (or none, to detect it) is read from the Transcript row, which
 * the upload (or a "transcribe again") queued. Marks it RUNNING, gets a readable copy of the file,
 * asks deps.transcription, and stores the text, language, segments and word timings. A busy
 * provider is retried by BullMQ; anything else ends as a FAILED transcript with a reason the team
 * can read, and the job fails with it.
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
    const result = await withLocalCopy(deps, upload.storageKey, (filePath) =>
      deps.transcription.transcribe({
        filePath,
        fileName: upload.fileName,
        mimeType: upload.mimeType,
        bytes: Number(upload.bytes),
        language: asked,
      }),
    );
    await setTranscript(deps, upload.id, {
      status: "READY",
      provider,
      error: null,
      language: result.language ?? asked,
      text: result.text,
      segments: result.segments,
    });
    if (upload.durationSec === null && result.durationSec !== null) {
      await deps.prisma.upload.update({
        where: { id: upload.id },
        data: { durationSec: result.durationSec },
      });
    }
    await entityUpdated(deps, "upload", subject);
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
 * Runs `use` with the stored file on local disk: in place for the local driver, else downloaded
 * from its public URL into a temporary file (streamed, never held in memory) that is removed after.
 */
async function withLocalCopy<T>(
  deps: Deps,
  key: string,
  use: (filePath: string) => Promise<T>,
): Promise<T> {
  if (deps.storage instanceof LocalStorage) return use(deps.storage.localPath(key));

  const response = await deps.fetch(deps.storage.publicUrl(key));
  if (!response.ok || !response.body) {
    throw new TranscriptionError(`The stored file could not be fetched (${response.status})`, {
      retryable: response.status >= 500,
    });
  }
  const dir = path.join(tmpdir(), "enmo-transcribe-in");
  await mkdir(dir, { recursive: true });
  const filePath = path.join(dir, `${path.basename(key)}-${process.pid}-${Date.now()}`);
  try {
    await pipeline(Readable.fromWeb(response.body), createWriteStream(filePath));
    return await use(filePath);
  } finally {
    await rm(filePath, { force: true });
  }
}
