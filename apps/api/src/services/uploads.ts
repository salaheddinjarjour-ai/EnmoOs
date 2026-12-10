import path from "node:path";
import type { DbClient, DbTransaction, Prisma } from "@enmo/db";
import { deleteFootage, putFootageFile, uploadStorageKey } from "@enmo/providers";
import {
  TRANSCRIBED_UPLOAD_KINDS,
  TRANSCRIPT_SNIPPET_LENGTH,
  TranscriptSegment,
  UploadTusMetadata,
  refuseUpload,
  uploadFilePath,
  uploadMimeEssence,
  type TranscribeUploadBody,
  type TranscriptDto,
  type UploadDto,
  type UploadListQuery,
  type UploadListResponse,
} from "@enmo/shared";
import { z } from "zod";
import type { Config } from "../config";
import type { Deps } from "../deps";
import { JOB, jobIds } from "../jobs/queues";
import { MINUTE_MS } from "../lib/clock";
import { conflict, notFound, unprocessable } from "../lib/errors";
import { parseStored } from "../lib/stored";
import { entityUpdated } from "../realtime/entity";
import type { ServiceUser } from "./actor";
import { queueOnboardingRun } from "./onboarding";
import { documentKindOf } from "./onboarding-readers";
import { activeClient } from "./results";
import { ANYONE, withinScope, type Viewer } from "./client-access";

/*
 * Uploads (Phase 2, unit B). The tus endpoint (routes/uploads.ts) creates the row on the first
 * byte (createTusUpload, UPLOADING), and moves the finished file from the staging directory into
 * Storage (finalizeTusUpload, READY). Footage and voice notes are then transcribed by the
 * upload.transcribe job. Detail routes take the client the screen is showing, so an upload id that
 * belongs to another client is a 404, exactly like an unknown one.
 */

const INCLUDE = {
  createdBy: { select: { id: true, name: true } },
  transcript: { select: { status: true, language: true, text: true, error: true, provider: true } },
} satisfies Prisma.UploadInclude;

type UploadRow = Prisma.UploadGetPayload<{ include: typeof INCLUDE }>;

/** Where tus keeps an upload while it arrives (UPLOAD_STAGING_DIR, else beside the local storage). */
export function uploadStagingDir(config: Pick<Config, "UPLOAD_STAGING_DIR" | "STORAGE_LOCAL_DIR">) {
  return path.resolve(
    config.UPLOAD_STAGING_DIR ?? path.join(config.STORAGE_LOCAL_DIR, ".tus-staging"),
  );
}

function snippetOf(text: string): string {
  return text.length <= TRANSCRIPT_SNIPPET_LENGTH
    ? text
    : `${Array.from(text.slice(0, TRANSCRIPT_SNIPPET_LENGTH * 2))
        .slice(0, TRANSCRIPT_SNIPPET_LENGTH)
        .join("")}…`;
}

export function toUploadDto(row: UploadRow): UploadDto {
  return {
    id: row.id,
    clientId: row.clientId,
    campaignId: row.campaignId,
    kind: row.kind,
    status: row.status,
    fileName: row.fileName,
    mimeType: row.mimeType,
    bytes: Number(row.bytes),
    durationSec: row.durationSec,
    width: row.width,
    height: row.height,
    // Footage is private: its only address is the API path that serves it to a signed-in person,
    // never a storage link (row.url is kept for the no-private-bucket fallback and is not sent).
    url: row.status === "READY" && row.storageKey ? uploadFilePath(row.id) : null,
    posterUrl: null,
    note: row.note,
    error: row.error,
    createdBy: row.createdBy,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    transcript: row.transcript
      ? {
          status: row.transcript.status,
          language: row.transcript.language,
          snippet: snippetOf(row.transcript.text),
          error: row.transcript.error,
          provider: row.transcript.provider,
        }
      : null,
  };
}

/** An archived client's uploads are not found, even by id (as in brainstorm and the results). */
async function findUploadRow(deps: Deps, id: string, clientId?: string): Promise<UploadRow> {
  const row = await deps.prisma.upload.findFirst({
    where: { id, ...(clientId ? { clientId } : {}), client: { archivedAt: null } },
    include: INCLUDE,
  });
  if (!row) throw notFound("Upload");
  return row;
}

/* ── Reading ── */

/** Newest first. Archived uploads are left out unless asked for. */
export async function listUploads(
  deps: Deps,
  query: UploadListQuery,
  viewer: Viewer = ANYONE,
): Promise<UploadListResponse> {
  if (query.clientId) await activeClient(deps, query.clientId);
  const rows = await deps.prisma.upload.findMany({
    where: withinScope(viewer, {
      client: { archivedAt: null },
      clientId: query.clientId,
      campaignId: query.campaignId,
      kind: query.kind,
      status: query.status,
      ...(query.includeArchived ? {} : { archivedAt: null }),
    } satisfies Prisma.UploadWhereInput),
    include: INCLUDE,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: query.limit,
  });
  return { items: rows.map(toUploadDto) };
}

export async function getUpload(deps: Deps, id: string, clientId?: string): Promise<UploadDto> {
  return toUploadDto(await findUploadRow(deps, id, clientId));
}

/**
 * The stored file of a READY upload, for GET /v1/uploads/:id/file. Same rules as the other detail
 * routes: an id of another client, of an archived client, or one that doesn't exist is a 404, and
 * so is an upload with no stored file yet. (An upload hidden from the shelf is still readable.)
 */
export async function getUploadFile(
  deps: Deps,
  id: string,
  clientId?: string,
): Promise<{ key: string; fileName: string }> {
  const row = await deps.prisma.upload.findFirst({
    where: { id, ...(clientId ? { clientId } : {}), client: { archivedAt: null } },
    select: { status: true, storageKey: true, fileName: true },
  });
  if (!row || row.status !== "READY" || !row.storageKey) throw notFound("File");
  return { key: row.storageKey, fileName: row.fileName };
}

export async function getTranscript(
  deps: Deps,
  id: string,
  clientId?: string,
): Promise<TranscriptDto> {
  const upload = await findUploadRow(deps, id, clientId);
  const row = await deps.prisma.transcript.findUnique({ where: { uploadId: upload.id } });
  if (!row) throw notFound("Transcript");
  return {
    id: row.id,
    uploadId: row.uploadId,
    status: row.status,
    language: row.language,
    text: row.text,
    segments: parseStored(
      z.array(TranscriptSegment),
      row.segments,
      `Transcript ${row.id}.segments`,
    ),
    provider: row.provider,
    error: row.error,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/* ── Changing ── */

export async function updateUploadNote(
  deps: Deps,
  id: string,
  note: string,
  clientId?: string,
): Promise<UploadDto> {
  const current = await findUploadRow(deps, id, clientId);
  const row = await deps.prisma.upload.update({
    where: { id: current.id },
    data: { note },
    include: INCLUDE,
  });
  await entityUpdated(deps, "upload", row);
  return toUploadDto(row);
}

/** Hides the upload from lists; its file and transcript stay. Archiving twice is not an error. */
export async function archiveUpload(deps: Deps, id: string, clientId?: string): Promise<UploadDto> {
  const current = await findUploadRow(deps, id, clientId);
  if (current.archivedAt) return toUploadDto(current);
  const row = await deps.prisma.upload.update({
    where: { id: current.id },
    data: { archivedAt: deps.clock.now() },
    include: INCLUDE,
  });
  await entityUpdated(deps, "upload", row);
  return toUploadDto(row);
}

/** Queues the transcription again (a failed one, or another language). Needs a stored file. */
export async function requestTranscription(
  deps: Deps,
  _user: ServiceUser,
  id: string,
  body: TranscribeUploadBody,
  clientId?: string,
): Promise<UploadDto> {
  const upload = await findUploadRow(deps, id, clientId);
  if (!TRANSCRIBED_UPLOAD_KINDS.includes(upload.kind)) {
    throw unprocessable("Only footage and voice notes are transcribed");
  }
  if (upload.status !== "READY") throw conflict("The file isn't stored yet");
  if (upload.transcript && ["QUEUED", "RUNNING"].includes(upload.transcript.status)) {
    throw conflict("This is already being transcribed");
  }
  await queueTranscript(deps, upload.id, body.language, `again-${deps.clock.now().getTime()}`);
  await entityUpdated(deps, "upload", upload);
  return getUpload(deps, upload.id);
}

/**
 * Resets the upload's Transcript to QUEUED and enqueues the job; `requeue` lets a re-ask through.
 * A re-ask keeps the provider of the transcript it replaces until the job writes its own, so the
 * job can tell whether the stored length came from a sample.
 */
async function queueTranscript(
  deps: Deps,
  uploadId: string,
  language: string | null,
  requeue: string | null,
): Promise<void> {
  await deps.prisma.transcript.upsert({
    where: { uploadId },
    create: { uploadId, status: "QUEUED", language, provider: deps.transcription.name },
    update: { status: "QUEUED", language, text: "", segments: [], error: null },
  });
  const data = { uploadId };
  await deps.queues.add(JOB.uploadTranscribe, data, {
    jobId: jobIds.uploadTranscribe(data, requeue),
  });
}

/* ── tus ── */

/** What tus sends back when it refuses a request: a status and a one-line reason. */
export function tusRefusal(status: number, message: string): Error {
  return Object.assign(new Error(message), { status_code: status, body: `${message}\n` });
}

/** The name shown to the team: no directories, no control characters, never used as a path. */
export function displayFileName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? "";
  // eslint-disable-next-line no-control-regex
  const clean = base.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return (clean || "upload").slice(0, 255);
}

/*
 * How much one person may have going at once. Staged bytes sit on this machine's disk until they are
 * moved into Storage (or for up to three days if the upload is abandoned), so without a limit one
 * account could fill the disk for everybody. The check and the row it protects are made under one
 * lock per person (createTusUpload), so starts that arrive together cannot all pass it.
 */
/** Uploads one person may have unfinished (UPLOADING) at the same time. */
export const UPLOAD_MAX_IN_FLIGHT_PER_USER = 20;
/** The total size, as declared, of one person's unfinished uploads: four of the largest files. */
export const UPLOAD_MAX_IN_FLIGHT_BYTES_PER_USER = 20 * 1024 * 1024 * 1024;
/** How fast one person may start uploads: the same rule counts the ones that are then refused. */
export const UPLOAD_CREATE_RATE_LIMIT = { max: 60, timeWindowMs: MINUTE_MS } as const;

function gigabytes(bytes: number): string {
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

async function requireRoomForUpload(
  db: DbClient | DbTransaction,
  user: ServiceUser,
  length: number,
): Promise<void> {
  const inFlight = await db.upload.aggregate({
    where: { createdById: user.id, status: "UPLOADING" },
    _count: { _all: true },
    _sum: { bytes: true },
  });
  const count = inFlight._count._all;
  const bytes = Number(inFlight._sum.bytes ?? 0n);
  if (count >= UPLOAD_MAX_IN_FLIGHT_PER_USER) {
    throw tusRefusal(
      429,
      `You already have ${count} uploads in progress. Let some finish, or cancel them, before starting another.`,
    );
  }
  if (bytes + length > UPLOAD_MAX_IN_FLIGHT_BYTES_PER_USER) {
    throw tusRefusal(
      429,
      `Your uploads in progress add up to ${gigabytes(bytes)} already (the most is ${gigabytes(UPLOAD_MAX_IN_FLIGHT_BYTES_PER_USER)}). Let some finish, or cancel them, before starting a larger one.`,
    );
  }
}

export interface TusCreateRequest {
  /** The decoded Upload-Metadata header. */
  metadata: Record<string, string | null> | undefined;
  /** The Upload-Length header. */
  uploadLength: string | null;
}

/**
 * Checks a new upload against the rules and creates its row (UPLOADING), returning the id tus names
 * the upload by. Throws tusRefusal for a wrong type or size, an unknown or archived client, or a
 * campaign of another client, before any byte is accepted.
 */
export async function createTusUpload(
  deps: Deps,
  user: ServiceUser,
  request: TusCreateRequest,
): Promise<string> {
  const length = request.uploadLength === null ? NaN : Number(request.uploadLength);
  if (!Number.isSafeInteger(length) || length < 0) {
    throw tusRefusal(400, "Send the size of the file with it");
  }
  const clean = Object.fromEntries(
    Object.entries(request.metadata ?? {}).filter(([, value]) => value !== null && value !== ""),
  );
  const parsed = UploadTusMetadata.safeParse(clean);
  if (!parsed.success) {
    throw tusRefusal(400, "Say which client, kind, file name and type this upload is");
  }
  const meta = parsed.data;

  const refusal = refuseUpload(meta.kind, meta.filetype, length, deps.config.UPLOAD_MAX_BYTES);
  if (refusal) {
    throw tusRefusal(
      refusal.code === "TOO_LARGE" ? 413 : refusal.code === "TYPE" ? 415 : 400,
      refusal.message,
    );
  }

  const client = await deps.prisma.client.findUnique({
    where: { id: meta.clientId },
    select: { archivedAt: true },
  });
  if (!client) throw tusRefusal(404, "Client not found");
  if (client.archivedAt) throw tusRefusal(409, "That client is archived");
  if (meta.campaignId) {
    const campaign = await deps.prisma.campaign.findFirst({
      where: { id: meta.campaignId, clientId: meta.clientId },
      select: { id: true },
    });
    if (!campaign) throw tusRefusal(404, "Campaign not found for this client");
  }

  // The count and the row are one step per person: this person's other starts wait here, so each
  // sees the rows the ones before it created.
  const row = await deps.prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`upload-quota:${user.id}`}))`;
    await requireRoomForUpload(tx, user, length);
    return tx.upload.create({
      data: {
        clientId: meta.clientId,
        campaignId: meta.campaignId ?? null,
        kind: meta.kind,
        fileName: displayFileName(meta.filename),
        mimeType: uploadMimeEssence(meta.filetype),
        bytes: BigInt(length),
        note: meta.note ?? "",
        createdById: user.id,
      },
      select: { id: true, clientId: true, campaignId: true },
    });
  });
  await entityUpdated(deps, "upload", row);
  return row.id;
}

/**
 * The upload tus is asked about, when the caller may touch it: still arriving, and started by this
 * user. Anything else (an unknown id, someone else's, a finished one) is the same 404.
 */
export async function requireOwnTusUpload(deps: Deps, user: ServiceUser, id: string) {
  const row = await deps.prisma.upload.findUnique({
    where: { id },
    select: { id: true, createdById: true, status: true },
  });
  if (!row || row.createdById !== user.id || row.status !== "UPLOADING") throw notFound("Upload");
  return row;
}

/**
 * Removes a stored object that no READY upload points at (the upload was cancelled, swept as
 * abandoned or failed while its file was moving into Storage), from the private space and the
 * public one. A failure to remove is logged, never thrown: the row's state is what matters, and
 * nothing but the API (or, in the no-private-bucket fallback, its random key) reaches the object.
 */
async function removeStoredObject(deps: Deps, uploadId: string, key: string): Promise<void> {
  await deleteFootage(deps.storage, key).catch((error: unknown) =>
    deps.logger.warn({ err: error, uploadId, key }, "could not remove an upload's stored file"),
  );
}

/** For rows that point at a stored object while no longer being usable: removes it and forgets it. */
async function dropStoredObject(
  deps: Deps,
  row: { id: string; storageKey: string | null },
): Promise<void> {
  if (!row.storageKey) return;
  await removeStoredObject(deps, row.id, row.storageKey);
  await deps.prisma.upload.updateMany({
    where: { id: row.id, status: { not: "READY" } },
    data: { storageKey: null, url: null },
  });
}

/**
 * The last byte has landed: moves the file from staging into Storage and marks the upload READY
 * (then queues its transcript). The caller removes the staging file through `discard`, whatever the
 * outcome. A storage failure marks the upload FAILED; it never throws, because nobody is waiting.
 *
 * Moving a big file can take minutes, and the upload can be cancelled or swept meanwhile: READY is
 * only set while the row is still UPLOADING, and a file that arrived too late (or whose bookkeeping
 * failed) is removed from Storage again, so no object outlives the row that was meant to own it.
 *
 * An upload is finished once per process: a second zero-byte PATCH at the end of the file, while the
 * first move is still running, passes tus's offset check and fires the finish again, and two moves
 * would race on one staging file. (Uploads stage on this machine's disk, so one instance owns an
 * upload and a per-process guard is enough.) The row only ever goes UPLOADING to FAILED here, never
 * READY to FAILED: a stored upload stays stored whatever happens to its transcript afterwards.
 */
export async function finalizeTusUpload(
  deps: Deps,
  id: string,
  size: number,
  stagingPath: string,
  discard: () => Promise<void>,
): Promise<void> {
  if (finalizing.has(id)) return;
  finalizing.add(id);
  try {
    await finalizeOnce(deps, id, size, stagingPath, discard);
  } finally {
    finalizing.delete(id);
  }
}

/** The uploads this process is moving into Storage right now. */
const finalizing = new Set<string>();

async function finalizeOnce(
  deps: Deps,
  id: string,
  size: number,
  stagingPath: string,
  discard: () => Promise<void>,
): Promise<void> {
  const row = await deps.prisma.upload.findUnique({
    where: { id },
    select: {
      id: true,
      clientId: true,
      campaignId: true,
      kind: true,
      mimeType: true,
      status: true,
    },
  });
  if (!row || row.status !== "UPLOADING") return;
  /** The object this call may have written and no READY row owns (yet). */
  let unowned: string | null = null;
  try {
    const key = uploadStorageKey({
      clientId: row.clientId,
      uploadId: row.id,
      mimeType: row.mimeType,
    });
    unowned = key;
    // Footage is private: the private space when the storage has one (then there is no URL to
    // keep), else the public bucket under this random key (the documented fallback).
    const { url } = await putFootageFile(deps.storage, key, stagingPath, row.mimeType);
    const marked = await deps.prisma.upload.updateMany({
      where: { id, status: "UPLOADING" },
      data: { status: "READY", storageKey: key, url, bytes: BigInt(size), error: null },
    });
    if (marked.count === 0) return; // cancelled or swept while the file was moving: removed below
    unowned = null;
    // A document or picture on the shelf is material for the client's profile (roadmap item 2);
    // a recording follows once its transcript lands. A queue that is down must not undo READY.
    const documentKind = documentKindOf(row.mimeType, "");
    if (documentKind !== null && documentKind !== "video" && documentKind !== "audio") {
      await queueOnboardingRun(deps, row.clientId, "upload").catch((error: unknown) => {
        deps.logger.warn({ err: error, uploadId: id }, "could not queue the client's onboarding");
      });
    }
    if (TRANSCRIBED_UPLOAD_KINDS.includes(row.kind)) {
      // The file is stored and the upload READY from here on; a queue that is down must not undo it.
      await queueTranscript(deps, id, null, null).catch(async (error: unknown) => {
        deps.logger.error({ err: error, uploadId: id }, "could not queue an upload's transcript");
        await deps.prisma.transcript.updateMany({
          where: { uploadId: id, status: "QUEUED" },
          data: {
            status: "FAILED",
            error: "The transcript could not be queued. Ask for it again in a moment.",
          },
        });
      });
    }
  } catch (error) {
    deps.logger.error({ err: error, uploadId: id }, "could not store an upload");
    // Only an upload that is still arriving can fail here; a READY one stays READY.
    await deps.prisma.upload.updateMany({
      where: { id, status: "UPLOADING" },
      data: {
        status: "FAILED",
        error: "The file arrived but could not be stored. Upload it again.",
      },
    });
  } finally {
    if (unowned) await removeStoredObject(deps, id, unowned);
    await discard().catch((error: unknown) =>
      deps.logger.warn({ err: error, uploadId: id }, "could not remove an upload's staging file"),
    );
    await entityUpdated(deps, "upload", row);
  }
}

/** The uploader cancelled (tus DELETE): the row stays as a hidden, failed record. */
export async function cancelTusUpload(deps: Deps, id: string): Promise<void> {
  const result = await deps.prisma.upload.updateMany({
    where: { id, status: "UPLOADING" },
    data: { status: "FAILED", error: "Cancelled before it finished", archivedAt: deps.clock.now() },
  });
  if (result.count === 0) return;
  const row = await deps.prisma.upload.findUnique({
    where: { id },
    select: { id: true, clientId: true, campaignId: true, storageKey: true },
  });
  if (!row) return;
  await dropStoredObject(deps, row);
  await entityUpdated(deps, "upload", row);
}

/** How long an upload may wait for its remaining bytes before tus forgets it (and the row fails). */
export const UPLOAD_ABANDONED_AFTER_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Marks the uploads that never finished (created before `before`, still UPLOADING) as failed and
 * hidden. Their staging files expire in tus's own store on the same schedule.
 */
export async function failAbandonedUploads(deps: Deps, before: Date): Promise<number> {
  const stale = await deps.prisma.upload.findMany({
    where: { status: "UPLOADING", createdAt: { lt: before } },
    select: { id: true, clientId: true, campaignId: true, storageKey: true },
  });
  if (stale.length === 0) return 0;
  await deps.prisma.upload.updateMany({
    where: { id: { in: stale.map((row) => row.id) }, status: "UPLOADING" },
    data: {
      status: "FAILED",
      error: "The upload was never finished",
      archivedAt: deps.clock.now(),
    },
  });
  for (const row of stale) {
    await dropStoredObject(deps, row);
    await entityUpdated(deps, "upload", row);
  }
  return stale.length;
}
