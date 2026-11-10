import type { ClipCandidate, Prisma } from "@enmo/db";
import { NO_CLIP_ENGINE_MESSAGE, deleteFootage, videoPosterKey } from "@enmo/providers";
import {
  CLIP_LIMITS,
  TranscriptSegment,
  checkClipEdit,
  clipFilePath,
  clipPosterPath,
  rangesOverlap,
  transcriptSentences,
  type ClipCandidateDto,
  type ClipListQuery,
  type ClipListResponse,
  type ClipPickState,
  type ClipPostRef,
  type ClipRange,
  type ClipUploadBody,
  type EditClipBody,
} from "@enmo/shared";
import { z } from "zod";
import type { Deps } from "../deps";
import { JOB, jobIds } from "../jobs/queues";
import { conflict, notFound, unprocessable } from "../lib/errors";
import { parseStored } from "../lib/stored";
import { entityUpdated } from "../realtime/entity";
import type { ServiceUser } from "./actor";
import { assertClientOpen } from "./client-setup";
import { clipPostsOf } from "./clip-post-refs";

/*
 * Clips cut from footage (Phase 2, unit G). "Find clips" on a transcribed upload queues clips.pick,
 * which proposes ranked stretches (jobs/processors/clips-pick.ts). The team trims, keeps (SELECTED)
 * or drops (DISMISSED) each one, and "Render" queues clip.render for the kept ones. Every route
 * takes the upload (and the client the screen is showing), so an upload or clip of another client
 * is a 404, exactly like an unknown one.
 */

const UPLOAD_SELECT = {
  id: true,
  clientId: true,
  campaignId: true,
  kind: true,
  status: true,
  durationSec: true,
  transcript: { select: { status: true, segments: true } },
} satisfies Prisma.UploadSelect;

type UploadRow = Prisma.UploadGetPayload<{ select: typeof UPLOAD_SELECT }>;

export function toClipDto(row: ClipCandidate, post: ClipPostRef | null): ClipCandidateDto {
  // A rendered clip is private footage: its only addresses are the API paths that serve it (and its
  // poster) to a signed-in person, never a storage link.
  const rendered = row.status === "READY" && row.storageKey !== null;
  return {
    id: row.id,
    uploadId: row.uploadId,
    clientId: row.clientId,
    rank: row.rank,
    startMs: row.startMs,
    endMs: row.endMs,
    title: row.title,
    hook: row.hook,
    reason: row.reason,
    score: row.score,
    status: row.status,
    url: rendered ? clipFilePath(row.id) : null,
    posterUrl: rendered ? clipPosterPath(row.id) : null,
    durationSec: row.durationSec,
    bytes: row.bytes,
    error: row.error,
    transcriptProvider: row.transcriptProvider,
    post,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** A clip's DTO with the post it became, when it became one. */
async function dtoOf(deps: Deps, row: ClipCandidate): Promise<ClipCandidateDto> {
  const posts = await clipPostsOf(deps.prisma, [row]);
  return toClipDto(row, posts.get(row.id) ?? null);
}

/** The footage of an archived client is not found, even by id: no clips are listed, found or cut. */
async function findUpload(deps: Deps, id: string, clientId?: string): Promise<UploadRow> {
  const row = await deps.prisma.upload.findFirst({
    where: { id, ...(clientId ? { clientId } : {}), client: { archivedAt: null } },
    select: UPLOAD_SELECT,
  });
  if (!row) throw notFound("Upload");
  return row;
}

export async function findClip(deps: Deps, id: string, clientId?: string): Promise<ClipCandidate> {
  const row = await deps.prisma.clipCandidate.findFirst({
    where: { id, ...(clientId ? { clientId } : {}), client: { archivedAt: null } },
  });
  if (!row) throw notFound("Clip");
  return row;
}

/** The upload's transcript timings; null when there is no finished transcript to read. */
export function readySegments(upload: UploadRow): TranscriptSegment[] | null {
  if (upload.transcript?.status !== "READY") return null;
  return parseStored(
    z.array(TranscriptSegment),
    upload.transcript.segments,
    `Transcript of upload ${upload.id}.segments`,
  );
}

/** How long the recording runs, in ms: the upload's own length, else where its words stop. */
export function footageDurationMs(
  upload: Pick<UploadRow, "durationSec">,
  segments: readonly TranscriptSegment[],
): number | null {
  if (upload.durationSec !== null && upload.durationSec > 0) {
    return Math.round(upload.durationSec * 1000);
  }
  const last = transcriptSentences(segments).at(-1);
  return last ? last.endMs : null;
}

/** Why this upload can't have clips found in it yet; null when it can. */
function findRefusal(
  upload: UploadRow,
): { code: "unprocessable" | "conflict"; message: string } | null {
  if (upload.kind !== "FOOTAGE") {
    return { code: "unprocessable", message: "Only footage can be cut into clips" };
  }
  if (upload.status !== "READY") return { code: "conflict", message: "The file isn't stored yet" };
  if (upload.transcript?.status !== "READY") {
    return {
      code: "conflict",
      message: "Clips are found from the transcript, which isn't ready yet",
    };
  }
  const segments = readySegments(upload) ?? [];
  const durationMs = footageDurationMs(upload, segments);
  if (durationMs === null || durationMs < CLIP_LIMITS.minMs) {
    return {
      code: "unprocessable",
      message: `This recording is shorter than the ${CLIP_LIMITS.minMs / 1000} seconds a clip needs`,
    };
  }
  return null;
}

/* ── Where "find clips" stands ── */

const PICK_SCAN = 500;

/**
 * The last clips.pick for this upload, read from its queue: waiting or running, else failed or
 * finished (jobs are kept for a day, failures for a week). Null when none is on record, or when
 * the queue can't be reached (the list still shows the clips).
 */
export async function pickState(deps: Deps, uploadId: string): Promise<ClipPickState | null> {
  try {
    const queue = deps.queues.queue("agents");
    const mine = (jobs: Awaited<ReturnType<typeof queue.getJobs>>) =>
      jobs.filter(
        (job) =>
          job.name === JOB.clipsPick && (job.data as { uploadId?: string }).uploadId === uploadId,
      );
    const open = mine(
      await queue.getJobs(["active", "waiting", "delayed", "prioritized"], 0, PICK_SCAN),
    );
    if (open.length > 0) {
      const running = (await Promise.all(open.map((job) => job.isActive()))).some(Boolean);
      return { state: running ? "RUNNING" : "QUEUED", message: null };
    }
    const done = mine(await queue.getJobs(["failed", "completed"], 0, PICK_SCAN, false));
    const last = done.sort((a, b) => (b.finishedOn ?? 0) - (a.finishedOn ?? 0))[0];
    if (!last) return null;
    if (last.failedReason) return { state: "FAILED", message: last.failedReason };
    const created = (last.returnvalue as { created?: number } | null)?.created;
    return { state: "DONE", message: created === 0 ? "No clips found in this footage" : null };
  } catch (error) {
    deps.logger.warn({ err: error, uploadId }, "could not read the clip search's state");
    return null;
  }
}

/* ── Reading ── */

function renderNote(deps: Deps): string | null {
  return deps.clipCutter.name === "none" ? NO_CLIP_ENGINE_MESSAGE : null;
}

async function listFor(
  deps: Deps,
  upload: UploadRow,
  includeDismissed: boolean,
): Promise<ClipListResponse> {
  const rows = await deps.prisma.clipCandidate.findMany({
    where: { uploadId: upload.id, ...(includeDismissed ? {} : { status: { not: "DISMISSED" } }) },
    orderBy: [{ rank: "asc" }, { id: "asc" }],
  });
  const note = renderNote(deps);
  const posts = await clipPostsOf(deps.prisma, rows);
  return {
    items: rows.map((row) => toClipDto(row, posts.get(row.id) ?? null)),
    pick: await pickState(deps, upload.id),
    canRender: note === null,
    renderNote: note,
  };
}

/**
 * A rendered clip's file or its poster frame, for GET /v1/clips/:id/file and /poster. A clip of
 * another client or of an archived client, an unknown id, and a clip that isn't rendered (no file
 * yet, or one that was trimmed or dropped since) are the same 404.
 */
export async function getClipFile(
  deps: Deps,
  id: string,
  part: "file" | "poster",
  clientId?: string,
): Promise<{ key: string; fileName: string; fallbackName: string }> {
  const clip = await findClip(deps, id, clientId);
  if (clip.status !== "READY" || !clip.storageKey) throw notFound("File");
  const name = clip.title.trim() || `clip-${clip.rank}`;
  return part === "file"
    ? { key: clip.storageKey, fileName: `${name}.mp4`, fallbackName: `clip-${clip.rank}.mp4` }
    : {
        key: videoPosterKey(clip.storageKey),
        fileName: `${name}.jpg`,
        fallbackName: `clip-${clip.rank}.jpg`,
      };
}

/** The upload's clips, best first; dismissed ones only when asked for. */
export async function listClips(deps: Deps, query: ClipListQuery): Promise<ClipListResponse> {
  const upload = await findUpload(deps, query.uploadId, query.clientId);
  return listFor(deps, upload, query.includeDismissed);
}

/* ── Finding ── */

/** Queues clips.pick for a transcribed upload; a search already waiting or running isn't doubled. */
export async function findClips(
  deps: Deps,
  _user: ServiceUser,
  body: ClipUploadBody,
): Promise<ClipListResponse> {
  const upload = await findUpload(deps, body.uploadId, body.clientId);
  await assertClientOpen(deps.prisma, upload.clientId);
  const refusal = findRefusal(upload);
  if (refusal?.code === "unprocessable") throw unprocessable(refusal.message);
  if (refusal) throw conflict(refusal.message);

  const state = await pickState(deps, upload.id);
  if (state?.state === "QUEUED" || state?.state === "RUNNING") {
    throw conflict("Clips are already being looked for in this footage");
  }
  const data = { uploadId: upload.id };
  await deps.queues.add(JOB.clipsPick, data, {
    jobId: jobIds.clipsPick(data, `again-${deps.clock.now().getTime()}`),
  });
  await entityUpdated(deps, "clip", upload);
  return listFor(deps, upload, false);
}

/* ── Changing ── */

/** The other clips of the upload that are still in play: a trim or a restore must not overlap them. */
async function liveRanges(deps: Deps, uploadId: string, exceptId: string): Promise<ClipRange[]> {
  const others = await deps.prisma.clipCandidate.findMany({
    where: { uploadId, id: { not: exceptId }, status: { not: "DISMISSED" } },
    select: { startMs: true, endMs: true },
  });
  return others;
}

/**
 * Removes a rendered clip's files from the private space and the public one (best effort: a file
 * that can't be removed is only disk).
 */
export async function removeRenderedFiles(
  deps: Deps,
  keys: readonly (string | null)[],
): Promise<void> {
  for (const key of keys) {
    if (!key) continue;
    await deleteFootage(deps.storage, key).catch((error: unknown) => {
      deps.logger.warn({ err: error, key }, "could not remove a rendered clip's file");
    });
  }
}

function posterKeyOf(storageKey: string | null): string | null {
  return storageKey ? videoPosterKey(storageKey) : null;
}

const RENDER_RESET = {
  storageKey: null,
  url: null,
  posterUrl: null,
  durationSec: null,
  bytes: null,
  error: null,
} as const;

/** A new start and end (moved to word edges), and optionally a new title. */
export async function editClip(
  deps: Deps,
  id: string,
  body: EditClipBody,
  clientId?: string,
): Promise<ClipCandidateDto> {
  const clip = await findClip(deps, id, clientId);
  if (clip.status === "RENDERING")
    throw conflict("This clip is being rendered; wait for it to finish");
  if (clip.status === "DISMISSED") throw conflict("Bring this clip back before changing it");
  const upload = await findUpload(deps, clip.uploadId);
  const segments = readySegments(upload);
  if (!segments) throw conflict("The transcript isn't ready, so the clip can't be trimmed");

  const check = checkClipEdit(
    segments,
    { startMs: body.startMs, endMs: body.endMs },
    footageDurationMs(upload, segments),
    await liveRanges(deps, clip.uploadId, clip.id),
  );
  if (!check.ok) {
    if (check.code === "OVERLAP") throw conflict(check.reason);
    throw unprocessable(check.reason);
  }
  const changed = check.range.startMs !== clip.startMs || check.range.endMs !== clip.endMs;
  // A rendered or failed clip whose range moved has to be kept (and rendered) again.
  const reset = changed && (clip.status === "READY" || clip.status === "FAILED");
  const row = await deps.prisma.clipCandidate.update({
    where: { id: clip.id },
    data: {
      startMs: check.range.startMs,
      endMs: check.range.endMs,
      ...(body.title ? { title: body.title } : {}),
      ...(reset ? { status: "SELECTED", ...RENDER_RESET } : {}),
    },
  });
  if (reset) await removeRenderedFiles(deps, [clip.storageKey, posterKeyOf(clip.storageKey)]);
  await entityUpdated(deps, "clip", clip);
  return dtoOf(deps, row);
}

type Move = "select" | "dismiss" | "restore";

/** Keep (SELECTED), drop (DISMISSED) or bring back (PROPOSED) a clip. */
export async function moveClip(
  deps: Deps,
  id: string,
  move: Move,
  clientId?: string,
): Promise<ClipCandidateDto> {
  const clip = await findClip(deps, id, clientId);
  if (clip.status === "RENDERING")
    throw conflict("This clip is being rendered; wait for it to finish");

  if (move === "select") {
    if (clip.status === "SELECTED") return dtoOf(deps, clip);
    if (clip.status === "READY") throw conflict("This clip is already rendered");
  }
  if (move === "restore" && clip.status !== "DISMISSED") return dtoOf(deps, clip);
  if (move === "dismiss" && clip.status === "DISMISSED") return dtoOf(deps, clip);

  if (clip.status === "DISMISSED") {
    const taken = await liveRanges(deps, clip.uploadId, clip.id);
    if (taken.some((other) => rangesOverlap(clip, other))) {
      throw conflict("That overlaps another clip of this footage");
    }
  }
  const data: Prisma.ClipCandidateUpdateInput =
    move === "select"
      ? { status: "SELECTED", error: null }
      : move === "restore"
        ? { status: "PROPOSED", ...RENDER_RESET }
        : { status: "DISMISSED", ...RENDER_RESET };
  const row = await deps.prisma.clipCandidate.update({ where: { id: clip.id }, data });
  if (move === "dismiss") {
    await removeRenderedFiles(deps, [clip.storageKey, posterKeyOf(clip.storageKey)]);
  }
  await entityUpdated(deps, "clip", clip);
  return dtoOf(deps, row);
}

/* ── Rendering ── */

/**
 * Queues clip.render for every kept (SELECTED) clip of the upload. Without a video engine on this
 * server it refuses with the reason, before anything is queued.
 */
export async function renderClips(
  deps: Deps,
  _user: ServiceUser,
  body: ClipUploadBody,
): Promise<ClipListResponse> {
  const upload = await findUpload(deps, body.uploadId, body.clientId);
  await assertClientOpen(deps.prisma, upload.clientId);
  const note = renderNote(deps);
  if (note) throw conflict(note);
  const selected = await deps.prisma.clipCandidate.findMany({
    where: { uploadId: upload.id, status: "SELECTED" },
    select: { id: true },
  });
  if (selected.length === 0) throw conflict("Keep at least one clip first, then render");

  const ids = selected.map((clip) => clip.id);
  await deps.prisma.clipCandidate.updateMany({
    where: { id: { in: ids }, status: "SELECTED" },
    data: { status: "RENDERING", error: null },
  });
  const at = deps.clock.now().getTime();
  const queued: string[] = [];
  try {
    for (const clipId of ids) {
      await deps.queues.add(
        JOB.clipRender,
        { clipId },
        {
          jobId: jobIds.clipRender({ clipId }, `render-${at}`),
        },
      );
      queued.push(clipId);
    }
  } catch (error) {
    // Not queued, so not rendering: back to kept, and the caller is told the queue is unavailable.
    const waiting = ids.filter((clipId) => !queued.includes(clipId));
    await deps.prisma.clipCandidate.updateMany({
      where: { id: { in: waiting }, status: "RENDERING" },
      data: { status: "SELECTED" },
    });
    throw error;
  }
  await entityUpdated(deps, "clip", upload);
  return listFor(deps, upload, false);
}
