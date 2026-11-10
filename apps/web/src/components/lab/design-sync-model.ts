import {
  designFitsAspect,
  type ApplyDesignResponse,
  type AssetDetailDto,
  type AssetDto,
  type DesignArtifactDto,
  type DesignArtifactKind,
  type DesignFileDto,
  type PostStatus,
} from "@enmo/shared";
import { mediaUrl } from "@/lib/api";

/*
 * Bringing designs back into EnmoLab (full experience plan, milestone 6). Someone picks a file of
 * the client's OpenDesign project; ENMO copies it exactly as it is now into a private draft. A
 * picture or video draft can then be used as a new picture of the client, or as the next version
 * of a post's shot or a conversation picture; anything else stays a Design file to download.
 *
 * Everything the Design view's file list, the Lab's "From Design" shelf and the draft dialog say is
 * decided here, so it is unit-tested; the components only draw it. The words never call a draft
 * approved: approval stays on the post, and covers the exact version it shows.
 */

/* ── Words ──────────────────────────────────────────────────────────────────────────────────── */

export const BRING_IN_TITLE = "Bring into EnmoLab";

/** The one note the file list carries: what bringing in means, and what it doesn't. */
export const BRING_IN_NOTE =
  "Bringing a file in copies it exactly as it is now. Later changes in OpenDesign don't change ENMO's copy: bring it in again to use them.";

export const BRING_IN_EMPTY =
  "Nothing to bring in yet. Make a picture, a video or a page in the workspace, then refresh.";

/** While the frame is still opening: the project's files are read once it is open. */
export const BRING_IN_WAITING = "The files show once the workspace is open.";

export const DESIGN_SHELF_TITLE = "From Design";

export const DESIGN_SHELF_NOTE =
  "Files brought in from this client's design workspace, as ENMO's own copies. A draft is used only when someone chooses to; a post's approval covers the exact version it shows.";

const KIND_LABEL: Readonly<Record<DesignArtifactKind, string>> = {
  IMAGE: "Picture",
  VIDEO: "Video",
  FILE: "File",
};

const KIND_WORD: Readonly<Record<DesignArtifactKind, string>> = {
  IMAGE: "picture",
  VIDEO: "video",
  FILE: "file",
};

/** "Picture", "Video", "File". */
export function kindLabel(kind: DesignArtifactKind): string {
  return KIND_LABEL[kind];
}

/** "picture", "video", "file". */
export function kindWord(kind: DesignArtifactKind): string {
  return KIND_WORD[kind];
}

/* ── Sizes and fingerprints ─────────────────────────────────────────────────────────────────── */

/** 512 → "512 B", 2_150 → "2.1 KB", 48_000 → "47 KB", 3_500_000 → "3.3 MB". */
export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"] as const;
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const shown = value < 10 ? value.toFixed(1).replace(/\.0$/, "") : String(Math.round(value));
  return `${shown} ${units[unit]}`;
}

/** "sha256 1a2b3c4d5e6f…": enough to tell two copies apart at a glance; null without one. */
export function shortFingerprint(digest: string | null | undefined): string | null {
  return digest ? `sha256 ${digest.slice(0, 12)}…` : null;
}

/** "1080×1920"; null when the size isn't known. */
export function pixelSize(width: number | null, height: number | null): string | null {
  return width && height ? `${width}×${height}` : null;
}

/** "4.5 s", "1 min 12 s"; null when there is no length. */
export function lengthLabel(seconds: number | null): string | null {
  if (seconds === null || seconds <= 0) return null;
  if (seconds < 60) {
    const rounded = Math.round(seconds * 10) / 10;
    return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} s`;
  }
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)} min ${whole % 60} s`;
}

/** The folder a file sits in ("brand/social"), or null at the top of the project. */
export function folderOf(path: string): string | null {
  const at = path.lastIndexOf("/");
  return at > 0 ? path.slice(0, at) : null;
}

/* ── The file list ──────────────────────────────────────────────────────────────────────────── */

export interface FileChip {
  tone: "positive" | "warning" | "muted";
  label: string;
}

/**
 * What ENMO holds of a file: nothing yet (no chip), a copy that is still the file as it is
 * ("In EnmoLab"), or one OpenDesign has changed since. A file that can't be brought in says why
 * in its own line instead.
 */
export function fileChip(file: Pick<DesignFileDto, "blocked" | "broughtIn">): FileChip | null {
  const copy = file.broughtIn;
  if (file.blocked || !copy) return null;
  if (copy.status === "IMPORTING") return { tone: "muted", label: "Being brought in" };
  if (copy.changedSince) {
    return { tone: "warning", label: "Changed in Design since it was brought in" };
  }
  return { tone: "positive", label: "In EnmoLab" };
}

/** The file's button: none when it can't be brought in, or while a copy is being made. */
export function fileAction(
  file: Pick<DesignFileDto, "blocked" | "broughtIn">,
): "Bring in" | "Bring in again" | null {
  if (file.blocked) return null;
  if (file.broughtIn?.status === "IMPORTING") return null;
  return file.broughtIn ? "Bring in again" : "Bring in";
}

/* ── A draft, as the shelf and the dialog say it ────────────────────────────────────────────── */

type ArtifactState = Pick<DesignArtifactDto, "kind" | "status" | "error" | "asset">;

/**
 * Where a draft that is in use went: "v3 of p2's shot", "v1, a new picture", "v2 of a conversation
 * picture", "v2 of a picture" (one first brought in from Design as a new one).
 */
export function usedAs(artifact: Pick<DesignArtifactDto, "kind" | "asset">): string | null {
  const { asset } = artifact;
  if (!asset) return null;
  const word = kindWord(artifact.kind);
  if (asset.post) return `v${asset.version} of ${asset.post.ref}'s shot`;
  if (asset.threadId) return `v${asset.version} of a conversation ${word}`;
  return asset.version === 1 ? `v1, a new ${word}` : `v${asset.version} of a ${word}`;
}

/** The line under a draft's name. */
export function artifactStatusLine(artifact: ArtifactState): string {
  switch (artifact.status) {
    case "IMPORTING":
      return "Being brought in…";
    case "FAILED":
      return artifact.error ?? "Bringing it in stopped. Bring it in again.";
    case "DISCARDED":
      return "Set aside";
    case "STAGED":
      return artifact.kind === "FILE" ? "Design file · download only" : "Draft · not used yet";
    case "APPLIED": {
      const where = usedAs(artifact);
      if (!where) return "In use";
      return `In use · ${where}${artifact.asset?.isCurrent === false ? " · replaced since" : ""}`;
    }
  }
}

export type ArtifactPreview =
  | { mode: "image"; src: string }
  | { mode: "video"; src: string }
  | { mode: "file" }
  | { mode: "none" };

/**
 * What a draft shows: its private copy while it is a draft (served to signed-in members only),
 * the asset's file once it is in use, a file card for a Design file, else nothing.
 */
export function artifactPreview(
  artifact: Pick<DesignArtifactDto, "kind" | "status" | "fileUrl" | "asset">,
): ArtifactPreview {
  if (artifact.kind === "FILE") return { mode: "file" };
  const src =
    artifact.status === "STAGED"
      ? mediaUrl(artifact.fileUrl)
      : artifact.status === "APPLIED"
        ? (artifact.asset?.url ?? null)
        : null;
  if (!src) return { mode: "none" };
  return artifact.kind === "VIDEO" ? { mode: "video", src } : { mode: "image", src };
}

/** Where the draft's private copy is saved from; null when there is none to save. */
export function draftDownloadUrl(artifact: Pick<DesignArtifactDto, "fileUrl">): string | null {
  return mediaUrl(artifact.fileUrl, { download: true });
}

export interface DraftActions {
  /** "Use as a new picture" / "Use as a new video". */
  useNew: string | null;
  /** "Use as the next version of…". */
  useVersion: boolean;
  download: boolean;
  setAside: boolean;
  /** The asset version it became, to open in the drawer. */
  openAsset: { id: string; label: string } | null;
}

/** What the dialog offers for a draft in its state. */
export function draftActions(
  artifact: Pick<DesignArtifactDto, "kind" | "status" | "fileUrl" | "asset">,
): DraftActions {
  const none: DraftActions = {
    useNew: null,
    useVersion: false,
    download: false,
    setAside: false,
    openAsset: null,
  };
  switch (artifact.status) {
    case "STAGED": {
      const media = artifact.kind !== "FILE";
      return {
        ...none,
        useNew: media ? `Use as a new ${kindWord(artifact.kind)}` : null,
        useVersion: media,
        download: artifact.fileUrl !== null,
        setAside: true,
      };
    }
    case "FAILED":
      return { ...none, setAside: true };
    case "APPLIED":
      return artifact.asset
        ? {
            ...none,
            openAsset: { id: artifact.asset.id, label: `Open v${artifact.asset.version}` },
          }
        : none;
    case "IMPORTING":
    case "DISCARDED":
      return none;
  }
}

/** "In use as v4" for a draft that became a version; null otherwise. */
export function inUseLabel(artifact: Pick<DesignArtifactDto, "status" | "asset">): string | null {
  return artifact.status === "APPLIED" && artifact.asset
    ? `In use as v${artifact.asset.version}`
    : null;
}

/* ── Choosing what it replaces ──────────────────────────────────────────────────────────────── */

type TargetAsset = Pick<
  AssetDto,
  "role" | "post" | "sceneIndex" | "slideIndex" | "shotId" | "version" | "threadId" | "kind"
>;

/** "p2 · Scene 1 · v3"; "Conversation picture v2"; "Picture from Design v1". */
export function targetLabel(asset: TargetAsset): string {
  if (asset.role === "SHOT") {
    const place =
      asset.sceneIndex !== null
        ? `Scene ${asset.sceneIndex + 1}`
        : asset.slideIndex !== null
          ? `Slide ${asset.slideIndex + 1}`
          : asset.shotId;
    return [asset.post?.ref, place, `v${asset.version}`].filter(Boolean).join(" · ");
  }
  const word = kindWord(asset.kind);
  if (asset.threadId) return `Conversation ${word} v${asset.version}`;
  return `${word.charAt(0).toUpperCase()}${word.slice(1)} from Design v${asset.version}`;
}

/** The line under a target: its campaign and the shape it was planned in. */
export function targetNote(asset: Pick<AssetDto, "campaign" | "aspectRatio" | "role">): string {
  return [
    asset.campaign?.name ?? (asset.role === "STANDALONE" ? "On no post" : null),
    asset.aspectRatio,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The current versions a draft of `kind` may become the next version of, newest first. */
export function targetsOf(assets: readonly AssetDto[], kind: DesignArtifactKind): AssetDto[] {
  return assets.filter(
    (asset) =>
      asset.kind === kind &&
      asset.isCurrent &&
      asset.status === "READY" &&
      (asset.role === "STANDALONE" || (asset.role === "SHOT" && asset.post !== null)),
  );
}

/**
 * A post whose visuals can't change any more (being published, published, or failed to publish):
 * the server refuses a design on its shots, as it refuses a Regenerate.
 */
const FROZEN_POST_STATUSES: ReadonlySet<PostStatus> = new Set([
  "PUBLISHING",
  "LIVE",
  "SCORED",
  "FAILED",
]);

/** A post in approval, or approved: using a design on it sends it back to approval. */
const IN_APPROVAL_STATUSES: ReadonlySet<PostStatus> = new Set([
  "PENDING_APPROVAL",
  "APPROVED",
  "SCHEDULED",
]);

/**
 * Why a target can't take the draft, said before anyone chooses it; null when nothing the page
 * knows stands in the way. Only what the server checks first and the page can see for itself is
 * judged here (its post can't change any more; the design's shape isn't the shot's, by the same 1%
 * rule): anything else the server decides, and its words are shown as they come.
 */
export function targetBlock(
  design: Pick<DesignArtifactDto, "width" | "height">,
  target: Pick<AssetDto, "role" | "post" | "params">,
  postStatus: PostStatus | null,
): string | null {
  if (target.role !== "SHOT") return null;
  const ref = target.post?.ref ?? "This post";
  if (postStatus !== null && FROZEN_POST_STATUSES.has(postStatus)) {
    return postStatus === "PUBLISHING"
      ? `${ref} is being published, so its visuals can't change any more`
      : postStatus === "FAILED"
        ? `${ref}'s visuals can't change any more`
        : `${ref} is published, so its visuals can't change any more`;
  }
  const aspect = target.params.shot?.aspectRatio ?? null;
  const { width, height } = design;
  if (aspect && width && height && !designFitsAspect(width, height, aspect)) {
    return `Made at ${width}×${height}; this shot is ${aspect}`;
  }
  return null;
}

/** The version the draft would become: one after the newest of the lineage; null until known. */
export function nextVersionOf(detail: Pick<AssetDetailDto, "lineage"> | undefined): number | null {
  if (!detail) return null;
  return Math.max(...detail.lineage.versions.map((version) => version.version)) + 1;
}

/**
 * What using the draft on `target` will do, said before it is done. A post goes back to approval
 * only from approval (waiting, approved or scheduled: a scheduled publish is called off); a post
 * anywhere else keeps its approval as it is. `postStatus` is null while the post isn't known.
 */
export function applyPreview(
  target: TargetAsset,
  nextVersion: number | null,
  postStatus: PostStatus | null,
): string {
  const v = nextVersion === null ? "the next version" : `v${nextVersion}`;
  if (target.role === "SHOT" && target.post) {
    const ref = target.post.ref;
    const made = `Makes it ${v} of ${ref}'s shot.`;
    if (postStatus === null) return made;
    if (postStatus === "SCHEDULED") {
      return `${made} ${ref} goes back to approval, and its scheduled publish is called off.`;
    }
    if (IN_APPROVAL_STATUSES.has(postStatus)) return `${made} ${ref} goes back to approval.`;
    return `${made} ${ref} isn't in approval, so its approval doesn't change.`;
  }
  const word = kindWord(target.kind);
  const what = target.threadId ? `this conversation ${word}` : `this ${word}`;
  return `Makes it ${v} of ${what}. It's on no post, so nothing goes to approval.`;
}

/** What using the draft as a new picture or video will do. */
export function newPreview(kind: DesignArtifactKind, clientName: string): string {
  return `Adds it to EnmoLab as a new ${kindWord(kind)} of ${clientName}, v1. It's on no post, so nothing goes to approval.`;
}

/** The toast after a draft was used: what it became, and what that did to approval. */
export function applyOutcome(response: Pick<ApplyDesignResponse, "artifact" | "approval">): {
  title: string;
  description: string;
} {
  const { artifact, approval } = response;
  const asset = artifact.asset;
  const word = kindWord(artifact.kind);
  if (!asset) return { title: "In use", description: "It's in EnmoLab now." };
  const v = `v${asset.version}`;
  const ref = asset.post?.ref ?? null;
  const title = ref
    ? `Now ${v} of ${ref}'s shot`
    : asset.version === 1
      ? `Added as a new ${word}`
      : asset.threadId
        ? `Now ${v} of the conversation ${word}`
        : `Now ${v} of the ${word}`;
  switch (approval) {
    case "reopened":
      return { title, description: `${ref ?? "The post"} is back in approval, on ${v}.` };
    case "recut":
      return {
        title,
        description: `${ref ? `${ref}'s` : "Its"} platform versions are being cut again from ${v}; approval opens after.`,
      };
    case "revision":
      return {
        title,
        description: `The Adapter cuts ${ref ? `${ref}'s` : "its"} platform versions again, and QA opens the next approval round.`,
      };
    case "none":
      return { title, description: `${v} is now current.` };
  }
}

/** What "Set aside" says before it is done. */
export function setAsideNote(name: string): string {
  return `ENMO's copy of ${name} is removed. The file in OpenDesign stays as it is.`;
}
