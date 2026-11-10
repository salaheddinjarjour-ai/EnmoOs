import { randomBytes } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Asset, DbTransaction, Prisma } from "@enmo/db";
import {
  assetStorageKey,
  deleteFootage,
  designDraftStorageKey,
  putFootageFile,
  StorageCopyError,
  withLocalCopy,
} from "@enmo/providers";
import {
  DESIGN_ASSET_PROVIDER,
  DESIGN_FILE_MAX_BYTES,
  DESIGN_IMAGE_MAX_BYTES,
  DESIGN_VIDEO_MAX_BYTES,
  can,
  designArtifactFilePath,
  designFitsAspect,
  type ApplyDesignBody,
  type ApplyDesignResponse,
  type AssetParams,
  type DesignApprovalEffect,
  type DesignArtifactDto,
  type DesignArtifactKind,
  type DesignArtifactListResponse,
  type DesignFileListResponse,
  type PostStatus,
} from "@enmo/shared";
import { BRAND_FILE_NAME } from "../design/brand-snapshot";
import { checkPicture, checkVideo } from "../design/media-check";
import { OpenDesignError, type OdDownload, type OdFile } from "../design/od-client";
import type { Deps } from "../deps";
import { AppError, conflict, forbidden, notFound, unprocessable } from "../lib/errors";
import { afterCommit } from "../orchestrator/after-commit";
import { approvalResolved, lockReopenableRounds } from "../orchestrator/approval-round";
import { EventBatch } from "../orchestrator/events";
import { routeLayoutRevision } from "../orchestrator/feedback";
import { advance } from "../orchestrator/graph";
import { lockPost, shareLockCampaign } from "../orchestrator/locks";
import { FROZEN_POST_STATUSES, postUpdated } from "../orchestrator/post-status";
import {
  assetUpdated,
  jsonParams,
  lineageRootId,
  lineageWhere,
  postSlotKeys,
  slotKey,
  slotRivals,
  storedCopy,
  takeParams,
  visualCopyOf,
} from "../orchestrator/takes";
import { UNFINISHED_STATUSES } from "../orchestrator/tasks";
import { holdApprovalForReCut, REVIEWABLE_STATUSES } from "../orchestrator/variant-approval";
import { CURRENT_FRAME_WHERE } from "../orchestrator/variant-frames";
import { requestReAdapt } from "../orchestrator/variants";
import { reopenApproval } from "../orchestrator/vault-takes";
import type { ServiceUser } from "./actor";
import { lineageInFlight, REVISABLE_POST_STATUSES } from "./assets";
import { AUDIT_ENTITY, recordAudit } from "./audit";
import { odClientOf } from "./design";

/*
 * Designs brought back from the client's OpenDesign project (milestone 6). Someone picks a file
 * of the project; ENMO copies its exact bytes into private storage as a draft (DesignArtifact,
 * STAGED), checked by content and fingerprinted. A picture or video draft can then be used as a new
 * picture of the client, or as the next version of a post's shot or a conversation picture: one new
 * current Asset version (provider "opendesign", AssetParams.design pointing back here), the old one
 * kept in the lineage. A post changed that way goes back to approval the way a replaced take does,
 * so the content hash every approval round is pinned to now covers the design's exact bytes, and
 * nothing OpenDesign records about the file counts as an approval. Other files stay Design files,
 * downloadable privately.
 */

/** An import still IMPORTING after this long stopped part way; the sweeper fails it. */
export const DESIGN_IMPORT_STALE_MS = 10 * 60_000;

/** The most files the list shows: the newest first. */
export const DESIGN_FILE_LIST_MAX = 500;

const MAX_BYTES: Readonly<Record<DesignArtifactKind, number>> = {
  IMAGE: DESIGN_IMAGE_MAX_BYTES,
  VIDEO: DESIGN_VIDEO_MAX_BYTES,
  FILE: DESIGN_FILE_MAX_BYTES,
};

const KIND_WORD: Readonly<Record<DesignArtifactKind, string>> = {
  IMAGE: "picture",
  VIDEO: "video",
  FILE: "file",
};

const ARTIFACT_INCLUDE = {
  asset: {
    select: {
      id: true,
      rootAssetId: true,
      version: true,
      isCurrent: true,
      url: true,
      threadId: true,
      post: { select: { id: true, ref: true, type: true } },
    },
  },
  createdBy: { select: { id: true, name: true } },
  appliedBy: { select: { id: true, name: true } },
} as const satisfies Prisma.DesignArtifactInclude;

type ArtifactRow = Prisma.DesignArtifactGetPayload<{ include: typeof ARTIFACT_INCLUDE }>;

function nameOf(odPath: string): string {
  return odPath.split("/").at(-1) ?? odPath;
}

/** What a file would be, judged by its name; the bytes decide when it is brought in. */
export function kindOfName(odPath: string): DesignArtifactKind {
  const extension = path.posix.extname(odPath).toLowerCase();
  if ([".png", ".jpg", ".jpeg", ".webp"].includes(extension)) return "IMAGE";
  if ([".mp4", ".m4v", ".mov"].includes(extension)) return "VIDEO";
  return "FILE";
}

/**
 * A file a person may bring in: not the brand file ENMO writes into the project, nothing hidden
 * (OpenDesign keeps its file history and manifests under dot-names) and nothing that isn't a plain
 * relative path.
 */
export function isBringable(odPath: string): boolean {
  if (odPath === BRAND_FILE_NAME || odPath.includes("\\") || odPath.endsWith(".artifact.json")) {
    return false;
  }
  return odPath.split("/").every((segment) => segment !== "" && !segment.startsWith("."));
}

/** Why a file of this size can't be brought in, in plain words; null when it can. */
export function blockedReason(kind: DesignArtifactKind, bytes: number): string | null {
  if (bytes === 0) return "It's empty.";
  const limit = MAX_BYTES[kind];
  if (bytes > limit) {
    return `It's larger than ${Math.round(limit / 1024 / 1024)} MB, the most ENMO takes for a ${KIND_WORD[kind]}.`;
  }
  return null;
}

export function toDesignArtifactDto(row: ArtifactRow): DesignArtifactDto {
  return {
    id: row.id,
    clientId: row.clientId,
    path: row.odPath,
    name: nameOf(row.odPath),
    kind: row.kind,
    status: row.status,
    mimeType: row.mimeType,
    bytes: row.bytes,
    digest: row.digest,
    width: row.width,
    height: row.height,
    durationSec: row.durationSec,
    modifiedAt: row.odModifiedAt?.toISOString() ?? null,
    error: row.error,
    fileUrl: row.status === "STAGED" && row.storageKey ? designArtifactFilePath(row.id) : null,
    asset: row.asset
      ? {
          id: row.asset.id,
          rootAssetId: lineageRootId(row.asset),
          version: row.asset.version,
          isCurrent: row.asset.isCurrent,
          post: row.asset.post,
          threadId: row.asset.threadId,
          url: row.asset.url,
        }
      : null,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    appliedBy: row.appliedBy,
    appliedAt: row.appliedAt?.toISOString() ?? null,
  };
}

function unavailable(): AppError {
  return new AppError(
    "UNAVAILABLE",
    "The design workspace is not answering. Try again in a moment.",
  );
}

/** The client's workspace; there is none until someone has opened Design for the client. */
async function workspaceFor(deps: Deps, clientId: string) {
  const client = await deps.prisma.client.findUnique({
    where: { id: clientId },
    select: { archivedAt: true },
  });
  if (!client || client.archivedAt) throw notFound("Client");
  const workspace = await deps.prisma.designWorkspace.findUnique({ where: { clientId } });
  if (!workspace) throw conflict("Open the Design workspace for this client first");
  return workspace;
}

/** The project's files, or an UNAVAILABLE for people when the daemon doesn't answer. */
async function projectFiles(deps: Deps, projectId: string): Promise<OdFile[]> {
  try {
    return (await odClientOf(deps).listFiles(projectId)) ?? [];
  } catch (error) {
    if (!(error instanceof OpenDesignError)) throw error;
    deps.logger.warn({ err: error, projectId }, "the design workspace did not list its files");
    throw unavailable();
  }
}

function changedSince(
  copy: { bytes: number | null; odModifiedAt: Date | null },
  file: OdFile,
): boolean {
  if (copy.bytes !== null && copy.bytes !== file.size) return true;
  if (copy.odModifiedAt && file.modifiedAt) {
    return copy.odModifiedAt.getTime() !== file.modifiedAt.getTime();
  }
  return false;
}

/**
 * GET /clients/:id/design/files: the files of the client's project a person may bring in, newest
 * first, each with ENMO's newest live copy of it and whether OpenDesign changed it since.
 * CONFLICT before anyone has opened Design for the client; UNAVAILABLE when the daemon is down.
 */
export async function listDesignFiles(
  deps: Deps,
  clientId: string,
): Promise<DesignFileListResponse> {
  const workspace = await workspaceFor(deps, clientId);
  const files = (await projectFiles(deps, workspace.odProjectId))
    .filter((file) => isBringable(file.path))
    .sort(
      (a, b) =>
        (b.modifiedAt?.getTime() ?? 0) - (a.modifiedAt?.getTime() ?? 0) ||
        a.path.localeCompare(b.path),
    )
    .slice(0, DESIGN_FILE_LIST_MAX);
  const copies = await deps.prisma.designArtifact.findMany({
    where: {
      workspaceId: workspace.id,
      status: { in: ["IMPORTING", "STAGED", "APPLIED"] },
      odPath: { in: files.map((file) => file.path) },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, odPath: true, status: true, bytes: true, odModifiedAt: true },
  });
  const newest = new Map<string, (typeof copies)[number]>();
  for (const copy of copies) if (!newest.has(copy.odPath)) newest.set(copy.odPath, copy);
  return {
    files: files.map((file) => {
      const kind = kindOfName(file.path);
      const copy = newest.get(file.path);
      return {
        path: file.path,
        name: nameOf(file.path),
        kind,
        bytes: file.size,
        modifiedAt: file.modifiedAt?.toISOString() ?? null,
        blocked: blockedReason(kind, file.size),
        broughtIn: copy
          ? { artifactId: copy.id, status: copy.status, changedSince: changedSince(copy, file) }
          : null,
      };
    }),
  };
}

/** GET /clients/:id/design/artifacts: what was brought in for the client, newest first. */
export async function listDesignArtifacts(
  deps: Deps,
  clientId: string,
): Promise<DesignArtifactListResponse> {
  const client = await deps.prisma.client.findUnique({
    where: { id: clientId },
    select: { id: true },
  });
  if (!client) throw notFound("Client");
  const rows = await deps.prisma.designArtifact.findMany({
    where: { clientId, status: { not: "DISCARDED" } },
    include: ARTIFACT_INCLUDE,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 100,
  });
  return { items: rows.map(toDesignArtifactDto) };
}

async function artifactDto(deps: Deps, artifactId: string): Promise<DesignArtifactDto> {
  const row = await deps.prisma.designArtifact.findUniqueOrThrow({
    where: { id: artifactId },
    include: ARTIFACT_INCLUDE,
  });
  return toDesignArtifactDto(row);
}

/** Removes a draft's private file once nothing refers to it; a failure is logged, not raised. */
function removeDraft(deps: Deps, key: string, what: string): Promise<void> {
  return afterCommit(deps, what, () => deleteFootage(deps.storage, key));
}

/**
 * POST /clients/:id/design/artifacts: brings the file at `odPath` in as a private draft. The path
 * must be one the daemon lists now (never trusted from the request alone). The bytes are streamed
 * to local disk with a size cap and fingerprinted, a picture or video is checked by its content,
 * and the bytes go to private storage. Bringing in the same bytes of the same file again returns
 * the copy ENMO already holds (`created` false), also when two people do it at once.
 * NOT_FOUND for a file that isn't in the project (or may not be brought in); UNPROCESSABLE, with
 * the reason, for one too large or not what its name says; UNAVAILABLE when the daemon is down.
 */
export async function bringInDesignFile(
  deps: Deps,
  user: ServiceUser,
  clientId: string,
  odPath: string,
): Promise<{ artifact: DesignArtifactDto; created: boolean }> {
  const workspace = await workspaceFor(deps, clientId);
  const listed = isBringable(odPath)
    ? (await projectFiles(deps, workspace.odProjectId)).find((file) => file.path === odPath)
    : undefined;
  if (!listed) throw notFound("Design file");
  const kind = kindOfName(listed.path);
  const blocked = blockedReason(kind, listed.size);
  if (blocked) throw unprocessable(blocked);

  const row = await deps.prisma.designArtifact.create({
    data: {
      workspaceId: workspace.id,
      clientId,
      odPath: listed.path,
      odModifiedAt: listed.modifiedAt,
      kind,
      status: "IMPORTING",
      createdById: user.id,
    },
  });
  const dir = path.join(tmpdir(), "enmo-design");
  await mkdir(dir, { recursive: true });
  const local = path.join(dir, `${row.id}-${randomBytes(8).toString("hex")}`);
  // The draft key this attempt wrote to, once it has: removed again unless the row ends up
  // holding it.
  let written: string | null = null;
  try {
    let download: OdDownload;
    try {
      download = await odClientOf(deps).downloadFile(
        workspace.odProjectId,
        listed.path,
        local,
        MAX_BYTES[kind],
        // Pictures and videos stream from the raw route; the daemon rewrites pages served
        // there, so any other file is read from the route that sends it as it is.
        kind === "FILE" ? "files" : "raw",
      );
    } catch (error) {
      if (!(error instanceof OpenDesignError)) throw error;
      if (error.status === 413) throw unprocessable(blockedReason(kind, MAX_BYTES[kind] + 1)!);
      if (error.status === 404) throw notFound("Design file");
      deps.logger.warn({ err: error, artifactId: row.id }, "a design file could not be read");
      throw unavailable();
    }
    // What was read is not what was listed: the file changed in between, so its time and size
    // would describe another version than the bytes.
    if (download.bytes !== listed.size) {
      throw unprocessable("The file changed while it was being brought in. Try again.");
    }
    const checked =
      kind === "IMAGE"
        ? await checkPicture(local)
        : kind === "VIDEO"
          ? await checkVideo(local)
          : null;
    if (checked && !checked.ok) throw unprocessable(checked.reason);
    const media = checked?.ok ? checked.media : null;
    const mimeType = media?.mimeType ?? "application/octet-stream";
    const storageKey = designDraftStorageKey({ clientId, artifactId: row.id, mimeType });
    // Recorded before the write, so an import stopped after it leaves the sweeper a key to remove.
    const recorded = await deps.prisma.designArtifact.updateMany({
      where: { id: row.id, status: "IMPORTING" },
      data: { storageKey },
    });
    // The sweeper took it for stopped: it was too slow.
    if (recorded.count === 0) throw conflict("Bringing it in took too long. Try again.");
    written = storageKey;
    await putFootageFile(deps.storage, storageKey, local, mimeType);

    const outcome = await deps.prisma.$transaction(async (tx) => {
      // One unused copy per exact version of a file: a second import of the same bytes waits here
      // and then finds the first. A copy already used doesn't count: bringing the file in again
      // is how its bytes are used once more.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`design-bring-in:${workspace.id}:${listed.path}`}))`;
      const same = await tx.designArtifact.findFirst({
        where: {
          workspaceId: workspace.id,
          odPath: listed.path,
          digest: download.digest,
          status: "STAGED",
          id: { not: row.id },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { id: true },
      });
      if (same) {
        await tx.designArtifact.delete({ where: { id: row.id } });
        return { id: same.id, created: false };
      }
      const staged = await tx.designArtifact.updateMany({
        where: { id: row.id, status: "IMPORTING" },
        data: {
          status: "STAGED",
          mimeType,
          bytes: download.bytes,
          digest: download.digest,
          width: media?.width ?? null,
          height: media?.height ?? null,
          durationSec: media?.durationSec ?? null,
        },
      });
      // The sweeper took it for stopped: it was too slow, and its file is already gone.
      if (staged.count === 0) throw conflict("Bringing it in took too long. Try again.");
      return { id: row.id, created: true };
    });
    if (!outcome.created) await removeDraft(deps, storageKey, "removing a duplicate design draft");
    return { artifact: await artifactDto(deps, outcome.id), created: outcome.created };
  } catch (error) {
    // Nothing was brought in: the row goes, and whatever this attempt wrote. The sweeper may
    // have failed the row already and removed the key before the write landed, so the key is
    // removed here whatever the row says.
    await deps.prisma.designArtifact.deleteMany({ where: { id: row.id, status: "IMPORTING" } });
    if (written) await removeDraft(deps, written, "removing a failed import");
    throw error;
  } finally {
    await rm(local, { force: true });
  }
}

/**
 * GET /design/artifacts/:id/file: the private draft's key and the name it is saved under. Only a
 * STAGED draft has one: a used draft's bytes are its asset's, a discarded one's are gone.
 */
export async function getDesignArtifactFile(
  deps: Deps,
  artifactId: string,
): Promise<{ key: string; fileName: string; kind: DesignArtifactKind }> {
  const row = await deps.prisma.designArtifact.findUnique({
    where: { id: artifactId },
    select: { status: true, storageKey: true, odPath: true, kind: true },
  });
  if (!row || row.status !== "STAGED" || !row.storageKey) throw notFound("File");
  return { key: row.storageKey, fileName: nameOf(row.odPath), kind: row.kind };
}

/**
 * POST /design/artifacts/:id/discard: a draft (or a failed import) is set aside and its private
 * file removed. The row stays, as the record that it was brought in. CONFLICT for one in use (it
 * stays in its version's history) or still being brought in.
 */
export async function discardDesignArtifact(
  deps: Deps,
  artifactId: string,
): Promise<DesignArtifactDto> {
  const row = await deps.prisma.designArtifact.findUnique({
    where: { id: artifactId },
    select: { status: true, storageKey: true },
  });
  if (!row) throw notFound("Design file");
  if (row.status === "DISCARDED") return artifactDto(deps, artifactId);
  const done = await deps.prisma.designArtifact.updateMany({
    where: { id: artifactId, status: { in: ["STAGED", "FAILED"] } },
    data: { status: "DISCARDED", storageKey: null },
  });
  if (done.count === 0) {
    const now = await deps.prisma.designArtifact.findUniqueOrThrow({
      where: { id: artifactId },
      select: { status: true },
    });
    if (now.status === "IMPORTING") throw conflict("It's still being brought in");
    if (now.status === "APPLIED") {
      throw conflict("It's in use as an asset version, so it stays in that version's history");
    }
    return artifactDto(deps, artifactId);
  }
  if (row.storageKey) await removeDraft(deps, row.storageKey, "removing a discarded design draft");
  return artifactDto(deps, artifactId);
}

type TargetRow = Prisma.AssetGetPayload<{
  include: { post: { include: { campaign: { select: { status: true } } } } };
}>;

/** A post's plan (its graph, null outside any plan) and status, read under its locks. */
interface PostState {
  graphId: string | null;
  status: PostStatus;
}

/** What using a draft did, for the work that follows the commit. */
interface Applied {
  approval: DesignApprovalEffect;
  /** A planned post's graph, whose revision chain now waits to be started. */
  graphToAdvance: string | null;
  /** A post outside any plan whose platform frames are to be cut again. */
  reCutPostId: string | null;
}

/**
 * Whether the design may become the next version of `target`, judged before anything is locked,
 * so most refusals come with their reason before any bytes move. Rechecked under the locks.
 */
function checkTarget(
  user: ServiceUser,
  design: { kind: DesignArtifactKind; width: number | null; height: number | null },
  target: TargetRow,
): void {
  if (target.role !== "SHOT" && target.role !== "STANDALONE") {
    throw conflict("Only a post's shots and conversation pictures can take a design");
  }
  if (!target.isCurrent) {
    throw conflict(`v${target.version} isn't the current version any more. Choose again.`);
  }
  if (target.kind !== design.kind) {
    throw conflict(
      design.kind === "VIDEO"
        ? "That's a picture: a video can only replace a video"
        : "That's a video: a picture can only replace a picture",
    );
  }
  if (target.role !== "SHOT") return;
  if (!can(user.role, "assets.regenerate")) throw forbidden();
  const shot = takeParams(target).shot;
  const { post } = target;
  if (!shot || !post) throw conflict("This take isn't one of a post's shots");
  if (post.campaign.status === "ARCHIVED") throw conflict("The campaign is archived");
  if (FROZEN_POST_STATUSES.has(post.status)) {
    throw conflict("This post's visuals can't change any more");
  }
  const copy = storedCopy(post);
  if (copy === null) throw conflict("The post has no copy yet");
  if (!postSlotKeys(post.type, visualCopyOf(copy)).includes(slotKey(shot))) {
    throw conflict("This take's scene or slide is no longer in the post's copy");
  }
  const { width, height } = design;
  if (shot.aspectRatio && width && height && !designFitsAspect(width, height, shot.aspectRatio)) {
    throw conflict(
      `The design is ${width}×${height}; this shot is ${shot.aspectRatio}. Make it ${shot.aspectRatio} in Design and bring it in again.`,
    );
  }
}

/** The post's state under its locks: what regenerateAsset refuses, this refuses too. */
async function checkPostLocked(
  tx: DbTransaction,
  postId: string,
  rootId: string,
  shot: NonNullable<AssetParams["shot"]>,
): Promise<PostState> {
  const state = await tx.post.findUniqueOrThrow({
    where: { id: postId },
    include: {
      campaign: { select: { status: true } },
      tasks: { select: { status: true, graphId: true }, orderBy: { createdAt: "asc" } },
    },
  });
  if (state.campaign.status === "ARCHIVED") throw conflict("The campaign is archived");
  if (FROZEN_POST_STATUSES.has(state.status)) {
    throw conflict("This post's visuals can't change any more");
  }
  if (state.tasks.some((task) => UNFINISHED_STATUSES.includes(task.status))) {
    throw conflict("An agent is working on this post right now; use the design once it's done");
  }
  if (state.tasks.some((task) => task.status === "ESCALATED" || task.status === "FAILED")) {
    throw conflict("A task of this post is waiting on a person; deal with it first");
  }
  if ((await lineageInFlight(tx, rootId)) > 0) {
    throw conflict(
      "A take of this shot is still rendering or under review; try again once it's done",
    );
  }
  const [onShow] = await slotRivals(tx, postId, shot, rootId);
  if (onShow) {
    throw conflict(
      `The post shows another take of this shot now (${onShow.shotId ?? "its shot"} v${onShow.version}); use the design on that one`,
    );
  }
  const graphId = state.tasks[0]?.graphId ?? null;
  if (graphId && !REVISABLE_POST_STATUSES.has(state.status)) {
    throw conflict(
      "The agents haven't finished this post yet; use the design once it's in approval",
    );
  }
  return { graphId, status: state.status };
}

/**
 * POST /design/artifacts/:id/apply: a picture or video draft becomes an asset version.
 * `{as: "new"}` makes it a new picture or video of the client on no post. `{as: "version",
 * assetId}` makes it the next version of that asset's lineage, which must still be the current
 * one: a post's shot (needs assets.regenerate; same aspect as the shot; refused where Regenerate
 * would be) or a conversation picture (refused while a change to it is being made).
 *
 * The bytes are copied to the public space under a key of this attempt's own (so a failed attempt
 * removes only what it wrote), then one transaction, under the post's locks in the usual order,
 * claims the draft, makes the new version the lineage's only current one, and sends the post back
 * to approval: outside a plan its round opens again on the new version (or, when its platform
 * frames were cut from the old one, waits for the re-cut); in a plan the Adapter cuts the frames
 * again and QA opens the next round. Scheduled publishing is called off either way. Using a draft
 * twice, or two people at once, makes one version: the second finds it claimed.
 */
export async function applyDesignArtifact(
  deps: Deps,
  user: ServiceUser,
  artifactId: string,
  body: ApplyDesignBody,
): Promise<ApplyDesignResponse> {
  const artifact = await deps.prisma.designArtifact.findUnique({
    where: { id: artifactId },
    include: {
      workspace: { select: { odProjectId: true } },
      client: { select: { archivedAt: true } },
    },
  });
  if (!artifact) throw notFound("Design file");
  if (artifact.client.archivedAt) throw conflict("The client is archived");
  if (artifact.status === "APPLIED") {
    throw conflict("It's already in use. Bring the file in again to use it once more.");
  }
  const { storageKey: draftKey, mimeType, digest } = artifact;
  if (artifact.status !== "STAGED" || !draftKey || !mimeType || !digest) {
    throw conflict("This draft can't be used any more");
  }
  if (artifact.kind === "FILE") {
    throw conflict("Only pictures and videos can be used as assets; this stays a Design file");
  }
  const kind = artifact.kind;

  let target: TargetRow | null = null;
  if (body.as === "version") {
    target = await deps.prisma.asset.findUnique({
      where: { id: body.assetId },
      include: { post: { include: { campaign: { select: { status: true } } } } },
    });
    if (!target || target.clientId !== artifact.clientId) throw notFound("Asset");
    checkTarget(user, artifact, target);
  }

  const assetKey = assetStorageKey({
    clientId: artifact.clientId,
    assetId: `${artifact.id}-${randomBytes(6).toString("hex")}`,
    mimeType,
  });
  let url: string;
  try {
    ({ url } = await withLocalCopy(
      deps.storage,
      draftKey,
      (file) => deps.storage.putFile(assetKey, file, mimeType),
      { maxBytes: MAX_BYTES[kind] },
    ));
  } catch (error) {
    if (error instanceof StorageCopyError && error.status === 404) {
      throw conflict("The draft's file is gone. Bring it in again.");
    }
    throw error;
  }

  const events = new EventBatch();
  const now = deps.clock.now();
  let outcome: Applied;
  try {
    outcome = await deps.prisma.$transaction(async (tx): Promise<Applied> => {
      let parent: Asset | null = null;
      let rootId: string | null = null;
      let version = 1;
      let postState: PostState | null = null;
      let approval: DesignApprovalEffect = "none";
      let graphToAdvance: string | null = null;
      let reCutPostId: string | null = null;
      if (target) {
        if (target.post) {
          // Campaign, rounds, then the post: the order every other writer locks them in (locks.ts).
          await shareLockCampaign(tx, target.post.campaignId);
          await lockReopenableRounds(tx, target.post.id);
          await lockPost(tx, target.post.id);
        }
        rootId = lineageRootId(target);
        // Two versions of one lineage can't take the same number.
        await tx.$queryRaw`SELECT "id" FROM "Asset" WHERE "id" = ${rootId} FOR UPDATE`;
        parent = await tx.asset.findUnique({ where: { id: target.id } });
        if (!parent?.isCurrent) {
          throw conflict(`v${target.version} isn't the current version any more. Choose again.`);
        }
        const shot = takeParams(parent).shot;
        if (parent.postId && shot) {
          postState = await checkPostLocked(tx, parent.postId, rootId, shot);
        } else {
          const lineage = await tx.asset.findMany({
            where: lineageWhere(rootId),
            select: { id: true },
          });
          const changing = await tx.imageRequest.count({
            where: {
              parentAssetId: { in: lineage.map((row) => row.id) },
              status: { in: ["QUEUED", "SUBMITTING", "RENDERING"] },
            },
          });
          if (changing > 0) {
            throw conflict(
              "A change to this picture is still being made; try again once it's done",
            );
          }
        }
        const newest = await tx.asset.findFirst({
          where: lineageWhere(rootId),
          orderBy: { version: "desc" },
          select: { version: true },
        });
        version = (newest?.version ?? parent.version) + 1;
      }

      const claimed = await tx.designArtifact.updateMany({
        where: { id: artifact.id, status: "STAGED" },
        data: { status: "APPLIED", appliedById: user.id, appliedAt: now, storageKey: null },
      });
      if (claimed.count === 0) throw conflict("Someone used or set aside this draft a moment ago");

      if (parent && rootId) {
        const replaced = await tx.asset.updateManyAndReturn({
          where: { AND: [{ isCurrent: true }, lineageWhere(rootId)] },
          data: { isCurrent: false },
        });
        for (const row of replaced) assetUpdated(events, row);
      }
      const parentParams = parent ? takeParams(parent) : null;
      const params: AssetParams = {
        shot: parentParams?.shot ?? null,
        consistency: parentParams?.consistency ?? null,
        origin: "design",
        instruction: null,
        taskId: null,
        mockVideo: false,
        design: {
          artifactId: artifact.id,
          projectId: artifact.workspace.odProjectId,
          path: artifact.odPath,
          digest,
        },
      };
      const asset = await tx.asset.create({
        data: {
          clientId: artifact.clientId,
          campaignId: parent?.campaignId ?? null,
          postId: parent?.postId ?? null,
          threadId: parent?.threadId ?? null,
          role: parent?.role ?? "STANDALONE",
          parentAssetId: parent?.id ?? null,
          rootAssetId: rootId,
          version,
          isCurrent: true,
          kind,
          status: "READY",
          provider: DESIGN_ASSET_PROVIDER,
          prompt: `Made in OpenDesign: ${artifact.odPath}`,
          params: jsonParams(params),
          shotId: parent?.shotId ?? null,
          sceneIndex: parent?.sceneIndex ?? null,
          storageKey: assetKey,
          url,
          mimeType,
          width: artifact.width,
          height: artifact.height,
          durationSec: artifact.durationSec,
          bytes: artifact.bytes,
          regenCount: parent?.regenCount ?? 0,
          createdById: user.id,
        },
      });
      assetUpdated(events, asset);
      await tx.designArtifact.update({ where: { id: artifact.id }, data: { assetId: asset.id } });

      if (parent?.postId && postState) {
        const postId = parent.postId;
        if (postState.graphId) {
          const revision = await routeLayoutRevision(tx, {
            postId,
            graphId: postState.graphId,
            enabledActions: deps.config.PIPELINE_ACTIONS,
            now,
            events,
            cancelReason: "takeReplaced",
          });
          const context = {
            campaignId: revision.post.campaignId,
            clientId: revision.post.clientId,
          };
          for (const round of revision.cancelled) approvalResolved(events, round, context);
          postUpdated(events, revision.post);
          approval = "revision";
          graphToAdvance = postState.graphId;
        } else if ((await tx.asset.count({ where: { postId, ...CURRENT_FRAME_WHERE } })) > 0) {
          await holdApprovalForReCut(tx, deps, postId, "takeReplaced", events);
          reCutPostId = postId;
          approval = REVIEWABLE_STATUSES.has(postState.status) ? "recut" : "none";
        } else {
          approval = (await reopenApproval(tx, postId, deps, events)) ? "reopened" : "none";
        }
      }

      await recordAudit(tx, {
        actorId: user.id,
        action: "design.applied",
        entityType: AUDIT_ENTITY.designArtifact,
        entityId: artifact.id,
        ip: user.ip,
        data: {
          assetId: asset.id,
          replacedAssetId: parent?.id ?? null,
          postId: parent?.postId ?? null,
          digest,
          approval,
        },
      });
      return { approval, graphToAdvance, reCutPostId };
    });
  } catch (error) {
    await deps.storage.delete(assetKey).catch((err: unknown) => {
      deps.logger.warn({ err, assetKey }, "an unused copy of a design could not be removed");
    });
    throw error;
  }

  await removeDraft(deps, draftKey, "removing a used design draft");
  await afterCommit(deps, "announcing a design brought in", () => events.publish(deps));
  const { graphToAdvance, reCutPostId } = outcome;
  if (graphToAdvance) {
    await afterCommit(deps, "starting the re-cut of a post with a design", () =>
      advance(deps, graphToAdvance),
    );
  }
  if (reCutPostId) await requestReAdapt(deps, reCutPostId, "takeReplaced", `design-${artifact.id}`);
  return { artifact: await artifactDto(deps, artifact.id), approval: outcome.approval };
}

/**
 * The sweeper: an import still IMPORTING after DESIGN_IMPORT_STALE_MS stopped part way (the API
 * restarted, say). It is marked FAILED with a reason a person can act on, and whatever it wrote is
 * removed. Returns how many it failed.
 */
export async function failStaleDesignImports(deps: Deps): Promise<number> {
  const cutoff = new Date(deps.clock.now().getTime() - DESIGN_IMPORT_STALE_MS);
  const stale = await deps.prisma.designArtifact.findMany({
    where: { status: "IMPORTING", updatedAt: { lt: cutoff } },
    select: { id: true, storageKey: true },
    take: 100,
  });
  let failed = 0;
  for (const row of stale) {
    const done = await deps.prisma.designArtifact.updateMany({
      where: { id: row.id, status: "IMPORTING", updatedAt: { lt: cutoff } },
      data: {
        status: "FAILED",
        error: "Bringing it in stopped before it finished. Bring it in again.",
        storageKey: null,
      },
    });
    if (done.count === 0) continue;
    failed += 1;
    if (row.storageKey) await removeDraft(deps, row.storageKey, "removing a stopped import");
  }
  if (failed > 0) deps.logger.info({ failed }, "imports from Design that stopped were failed");
  return failed;
}
