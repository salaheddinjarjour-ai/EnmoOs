import { z } from "zod";
import { DesignArtifactKind, DesignArtifactStatus } from "../enums";
import { ASPECT_RATIO_SIZE, type AspectRatio } from "../platform-rules";
import { AssetPostRef } from "./asset";
import { Id, IsoDateTime, NamedRef } from "./common";

/*
 * The Design workspace: the whole OpenDesign workspace inside EnmoLab, one project per client,
 * reached through ENMO's gateway under ENMO's own sign-in (apps/api/src/design).
 */

export const DesignWorkspaceDto = z.object({
  clientId: Id,
  /** The project's id on the daemon. */
  projectId: z.string(),
  projectName: z.string(),
  /** When the client's brand was last written into the project. */
  brandSyncedAt: IsoDateTime,
  createdAt: IsoDateTime,
});
export type DesignWorkspaceDto = z.infer<typeof DesignWorkspaceDto>;

/**
 * POST /v1/clients/:id/design/session. The project is created and the brand written in when the
 * client has none yet. `enterUrl` is what the frame opens: a one-time hand-over at the gateway,
 * good for DESIGN_ENTER_WINDOW_MS, which sets the scope cookie and opens the project. It is spent
 * on first use, so a frame that needs to reload asks for a new one.
 */
export const DesignSessionResponse = z.object({
  workspace: DesignWorkspaceDto,
  enterUrl: z.string(),
  /** When the workspace session ends; opening it again starts a new one. */
  expiresAt: IsoDateTime,
});
export type DesignSessionResponse = z.infer<typeof DesignSessionResponse>;

/** How long the hand-over link stays valid, and how long an open workspace stays signed in. */
export const DESIGN_ENTER_WINDOW_MS = 60_000;
export const DESIGN_SESSION_MS = 12 * 60 * 60_000;

/* ─── Bringing designs back into EnmoLab (milestone 6) ────────────────────────────────────────── */

/** Asset.provider of a version brought in from Design: bytes a person made, not a render. */
export const DESIGN_ASSET_PROVIDER = "opendesign";

/** The largest picture, video and other file that can be brought in from Design. */
export const DESIGN_IMAGE_MAX_BYTES = 25 * 1024 * 1024;
export const DESIGN_VIDEO_MAX_BYTES = 100 * 1024 * 1024;
export const DESIGN_FILE_MAX_BYTES = 25 * 1024 * 1024;

/** A picture's or video's aspect may differ from the shot's by this much (1080×1920 vs 1088×1920). */
export const DESIGN_ASPECT_TOLERANCE = 0.01;

/** Whether a picture or video of this size fits the aspect a shot was planned in. */
export function designFitsAspect(width: number, height: number, aspect: AspectRatio): boolean {
  const planned = ASPECT_RATIO_SIZE[aspect];
  const want = planned.width / planned.height;
  return Math.abs(width / height - want) <= want * DESIGN_ASPECT_TOLERANCE;
}

/**
 * One file of the client's OpenDesign project, as the daemon lists it (GET
 * /v1/clients/:id/design/files). `kind` is what ENMO would make of it, judged by its name here; the
 * bytes are checked when it is brought in. `blocked` says, in plain words, why it can't be brought in
 * (too large, empty); null when it can.
 */
export const DesignFileDto = z.object({
  path: z.string(),
  name: z.string(),
  kind: DesignArtifactKind,
  bytes: z.int().nonnegative(),
  /** When OpenDesign last changed it; null when the daemon didn't say. */
  modifiedAt: IsoDateTime.nullable(),
  blocked: z.string().nullable(),
  /**
   * The newest copy of this path ENMO holds (not discarded or failed), and whether OpenDesign has
   * changed the file since that copy was made.
   */
  broughtIn: z
    .object({ artifactId: Id, status: DesignArtifactStatus, changedSince: z.boolean() })
    .nullable(),
});
export type DesignFileDto = z.infer<typeof DesignFileDto>;

export const DesignFileListResponse = z.object({ files: z.array(DesignFileDto) });
export type DesignFileListResponse = z.infer<typeof DesignFileListResponse>;

/** The asset version a draft became, as the draft list shows it. */
export const DesignArtifactAssetDto = z.object({
  id: Id,
  rootAssetId: Id,
  version: z.int().positive(),
  isCurrent: z.boolean(),
  post: AssetPostRef.nullable(),
  /** The conversation a conversation picture belongs to; null on a post or on no conversation. */
  threadId: Id.nullable(),
  url: z.string().nullable(),
});
export type DesignArtifactAssetDto = z.infer<typeof DesignArtifactAssetDto>;

/**
 * A file brought in from Design. A STAGED picture or video is a private draft: `fileUrl` serves
 * it to signed-in members only, never cached. Once APPLIED, the asset holds the bytes and
 * `fileUrl` is null (show `asset.url`). A FILE is only ever downloaded.
 */
export const DesignArtifactDto = z.object({
  id: Id,
  clientId: Id,
  path: z.string(),
  name: z.string(),
  kind: DesignArtifactKind,
  status: DesignArtifactStatus,
  mimeType: z.string().nullable(),
  bytes: z.int().nonnegative().nullable(),
  /** sha256 of the bytes, hex: the exact version that was brought in. */
  digest: z.string().nullable(),
  width: z.int().positive().nullable(),
  height: z.int().positive().nullable(),
  durationSec: z.number().positive().nullable(),
  /** When OpenDesign last changed the file before it was brought in. */
  modifiedAt: IsoDateTime.nullable(),
  error: z.string().nullable(),
  /** The private copy, for a preview (add ?download=1 to save it); null when there is none. */
  fileUrl: z.string().nullable(),
  asset: DesignArtifactAssetDto.nullable(),
  createdBy: NamedRef.nullable(),
  createdAt: IsoDateTime,
  appliedBy: NamedRef.nullable(),
  appliedAt: IsoDateTime.nullable(),
});
export type DesignArtifactDto = z.infer<typeof DesignArtifactDto>;

export const DesignArtifactListResponse = z.object({ items: z.array(DesignArtifactDto) });
export type DesignArtifactListResponse = z.infer<typeof DesignArtifactListResponse>;

/** Where a draft's private bytes are served, to signed-in members only (DesignArtifactDto.fileUrl). */
export function designArtifactFilePath(id: string): string {
  return `/v1/design/artifacts/${encodeURIComponent(id)}/file`;
}

/** GET /v1/design/artifacts/:id/file?download=1 saves it instead of showing it. */
export const DesignArtifactFileQuery = z.object({
  download: z.stringbool().default(false),
});
export type DesignArtifactFileQuery = z.infer<typeof DesignArtifactFileQuery>;

/** POST /v1/clients/:id/design/artifacts: bring the file at `path` in, as a private draft. */
export const BringInDesignBody = z.object({ path: z.string().min(1).max(1024) });
export type BringInDesignBody = z.infer<typeof BringInDesignBody>;

/**
 * POST /v1/design/artifacts/:id/apply. `new`: a new picture or video of the client, on no post.
 * `version`: the next version of the lineage whose current version is `assetId` (a post's shot, or
 * a conversation picture); refused when `assetId` is no longer the current one.
 */
export const ApplyDesignBody = z.discriminatedUnion("as", [
  z.object({ as: z.literal("new") }),
  z.object({ as: z.literal("version"), assetId: Id }),
]);
export type ApplyDesignBody = z.infer<typeof ApplyDesignBody>;

/**
 * What using a draft did to approval: `none` (no post), `reopened` (the post's round opened again
 * on the new version), `recut` (the post waits for its platform frames to be cut again, then a
 * round opens), `revision` (a planned post: the Adapter cuts its frames again and QA opens the
 * next round).
 */
export const DesignApprovalEffect = z.enum(["none", "reopened", "recut", "revision"]);
export type DesignApprovalEffect = z.infer<typeof DesignApprovalEffect>;

export const ApplyDesignResponse = z.object({
  artifact: DesignArtifactDto,
  approval: DesignApprovalEffect,
});
export type ApplyDesignResponse = z.infer<typeof ApplyDesignResponse>;
