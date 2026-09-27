import type { Asset } from "@enmo/db";
import { PublishPayload, validatePublishPayload, type PublishMedia } from "@enmo/providers";
import {
  AssetParams,
  compareShotPosition,
  FORMAT_PIXELS,
  MASTER_ASPECT_RATIO,
  PLATFORM_LABEL,
  pixelSizeFor,
  variantTextOf,
  type CopywriterOutput,
  type Issue,
  type Platform,
  type PostType,
  type StoredVariantVideo,
  type VariantFormat,
  type VariantText,
} from "@enmo/shared";
import { takeFrameOf, type Rendition } from "./renditions";

/*
 * What a variant publishes (DESIGN §F): its caption and hashtags, the copy's alt text, and its
 * media as absolute public URLs the platform fetches.
 *
 * A variant the Adapter cut publishes its own frames: JPEGs at the platform's native size
 * (FORMAT_PIXELS), a carousel all of them in order, anything else its one frame; a video variant
 * (REEL, TIKTOK) its assembled video instead, with the video's poster as the cover. Only a variant
 * without frames (a pipeline without adapt) falls back to the post's current takes: a carousel its
 * slides in order, anything else its first take (a reel's first scene, as the NoopAssembler would
 * cut it), each as its 9:16 master or as a rendition of it where the platform won't fetch the
 * master (Instagram images: renditions.ts). A video is validated at the length it goes out with.
 */

/**
 * A variant's text: the copy's caption for that platform (the main caption without one). The
 * Copywriter's publish_limits rule checks this same text, so approved copy fits every platform.
 */
export function variantCopyOf(copy: CopywriterOutput, platform: Platform): VariantText {
  return variantTextOf(copy, platform);
}

export type PayloadTake = Pick<
  Asset,
  | "id"
  | "kind"
  | "status"
  | "url"
  | "posterUrl"
  | "mimeType"
  | "width"
  | "height"
  | "durationSec"
  | "shotId"
  | "sceneIndex"
  | "params"
  | "storageKey"
>;

/** A variant's frame as publishing reads it (a VARIANT_FRAME Asset). */
export type PayloadFrame = Pick<
  Asset,
  "id" | "status" | "url" | "mimeType" | "width" | "height" | "position" | "parentAssetId"
>;

export interface PayloadSource {
  platform: Platform;
  postType: PostType;
  variantId: string;
  /** The variant's native format (PostVariant.format): the size its frames are cut at. */
  format: VariantFormat;
  caption: string;
  hashtags: readonly string[];
  /** The post's copy (alt text, the reel's length); null when it has none. */
  copy: CopywriterOutput | null;
  /** The post's current takes, in any order. */
  takes: readonly PayloadTake[];
  /** The variant's current Adapter frames in reading order; empty when the Adapter hasn't cut it. */
  frames: readonly PayloadFrame[];
  /** The variant's assembled video (PostVariantOverlay.video); null for photo variants. */
  video: StoredVariantVideo | null;
  /** Resolves a stored relative URL (PUBLIC_ASSET_BASE_URL). */
  publicBaseUrl: string;
  /** The public URL of a storage key (deps.storage.publicUrl), where renditions are served. */
  storageUrl: (key: string) => string;
}

export type PreparedPayload =
  | {
      ok: true;
      payload: PublishPayload;
      /** Files the payload names that ensureRenditions writes before the platform fetches them. */
      renditions: Rendition[];
    }
  | { ok: false; issues: Issue[] };

function absolute(url: string, base: string): string {
  return /^https?:\/\//.test(url) ? url : new URL(url, `${base.replace(/\/+$/, "")}/`).toString();
}

function positionOf(take: PayloadTake) {
  const params = AssetParams.safeParse(take.params);
  const shot = params.success ? params.data.shot : null;
  return {
    shotId: take.shotId,
    sceneIndex: shot?.sceneIndex ?? take.sceneIndex,
    slideIndex: shot?.slideIndex ?? null,
  };
}

function isReel(postType: PostType): boolean {
  return postType === "REEL" || postType === "TIKTOK";
}

type MediaOf = { media: PublishMedia; rendition: Rendition | null } | { issue: Issue };

function mediaOf(take: PayloadTake, source: PayloadSource): MediaOf {
  const fallback = pixelSizeFor(MASTER_ASPECT_RATIO);
  const width = take.width ?? fallback.width;
  const height = take.height ?? fallback.height;
  const frame = takeFrameOf(source.platform, source.postType, {
    kind: take.kind,
    storageKey: take.storageKey,
    mimeType: take.mimeType,
    width,
    height,
  });
  if (frame.kind === "unavailable") {
    return {
      issue: {
        path: "media",
        message: `Take ${take.shotId ?? take.id} can't go out: ${frame.reason}.`,
      },
    };
  }
  if (frame.kind === "rendition") {
    const { rendition } = frame;
    return {
      media: {
        kind: take.kind,
        url: source.storageUrl(rendition.key),
        width: rendition.width,
        height: rendition.height,
        mimeType: rendition.mimeType,
      },
      rendition,
    };
  }
  // What goes out is this one clip (a reel's first scene, as the NoopAssembler would send it), so
  // the platform's length rules apply to the clip's own length, never the script's.
  const durationSec = take.kind === "VIDEO" ? (take.durationSec ?? undefined) : undefined;
  return {
    media: {
      kind: take.kind,
      url: absolute(take.url ?? "", source.publicBaseUrl),
      width,
      height,
      ...(durationSec ? { durationSec } : {}),
      ...(take.mimeType ? { mimeType: take.mimeType } : {}),
    },
    rendition: null,
  };
}

/**
 * The variant's PublishPayload, validated exactly as every publisher validates it, or the rules it
 * breaks (a frame or take that isn't READY, or a video not assembled yet, counts as one).
 */
export function preparePayload(source: PayloadSource): PreparedPayload {
  return source.frames.length > 0 ? fromFrames(source) : fromTakes(source);
}

/** Validates the drafted payload; `issues` are what was found while drafting it. */
function finish(
  source: PayloadSource,
  media: PublishMedia[],
  issues: Issue[],
  renditions: Rendition[],
  coverUrl: string | undefined,
): PreparedPayload {
  const altText = source.copy?.altText.trim() ? source.copy.altText : null;
  const draft = {
    platform: source.platform,
    postType: source.postType,
    variantId: source.variantId,
    caption: source.caption,
    altText,
    hashtags: [...source.hashtags],
    media,
    ...(coverUrl ? { coverUrl } : {}),
  };
  const rules = validatePublishPayload(draft);
  // With nothing to publish, the schema's own complaint about an empty media list adds nothing.
  issues.push(...(media.length === 0 ? rules.filter((issue) => issue.path !== "media") : rules));
  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, payload: PublishPayload.parse(draft), renditions };
}

/* ─── the Adapter's frames ───────────────────────────────────────────────────────────────────── */

function fromFrames(source: PayloadSource): PreparedPayload {
  const issues: Issue[] = [];
  const label = PLATFORM_LABEL[source.platform];
  for (const frame of source.frames) {
    if (frame.status !== "READY" || !frame.url) {
      issues.push({
        path: "media",
        message: `Frame ${(frame.position ?? 0) + 1} of the ${label} variant isn't ready to publish (${frame.status}).`,
      });
    }
  }
  if (isReel(source.postType)) {
    const video = videoMedia(source, label, issues);
    return finish(source, video ? [video.media] : [], issues, [], video?.coverUrl);
  }
  const size = FORMAT_PIXELS[source.format];
  const shown = source.postType === "CAROUSEL" ? source.frames : source.frames.slice(0, 1);
  const media = shown
    .filter((frame) => frame.status === "READY" && frame.url)
    .map((frame): PublishMedia => ({
      kind: "IMAGE",
      url: absolute(frame.url ?? "", source.publicBaseUrl),
      width: frame.width ?? size.width,
      height: frame.height ?? size.height,
      mimeType: frame.mimeType ?? "image/jpeg",
    }));
  return finish(source, media, issues, [], undefined);
}

/**
 * A video variant's assembled video. The NoopAssembler's is its first clip as the provider made
 * it, so its kind and type are that take's (a still stays a still, which a reel refuses) and so is
 * its length (the first scene's, not the script's: the platform's minimum applies to it); the
 * FfmpegAssembler's and the RemotionAssembler's are always an MP4 of every scene.
 */
function videoMedia(
  source: PayloadSource,
  label: string,
  issues: Issue[],
): { media: PublishMedia; coverUrl: string | undefined } | null {
  const { video } = source;
  if (!video?.url) {
    issues.push({ path: "media", message: `The ${label} variant's video isn't assembled yet.` });
    return null;
  }
  const clips = source.frames.map((frame) => frame.parentAssetId);
  if (!sameIds(video.clipAssetIds, clips)) {
    issues.push({
      path: "media",
      message: `The ${label} variant's video was assembled from other takes than its frames show.`,
    });
    return null;
  }
  const firstClip =
    video.assembler === "noop"
      ? source.takes.find((take) => take.id === video.clipAssetIds[0])
      : undefined;
  const size = FORMAT_PIXELS.VERTICAL_9_16;
  // StoredVariantVideo.durationSec is what the assembler put out: the first clip alone for Noop.
  const durationSec = video.durationSec > 0 ? video.durationSec : undefined;
  const mimeType = video.assembler === "noop" ? firstClip?.mimeType : "video/mp4";
  const coverUrl =
    video.posterUrl && video.posterUrl !== video.url
      ? absolute(video.posterUrl, source.publicBaseUrl)
      : undefined;
  return {
    media: {
      kind: firstClip?.kind ?? "VIDEO",
      url: absolute(video.url, source.publicBaseUrl),
      width: size.width,
      height: size.height,
      ...(durationSec ? { durationSec } : {}),
      ...(mimeType ? { mimeType } : {}),
    },
    coverUrl,
  };
}

function sameIds(a: readonly (string | null)[], b: readonly (string | null)[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

/* ─── the post's takes (no Adapter frames) ───────────────────────────────────────────────────── */

function fromTakes(source: PayloadSource): PreparedPayload {
  const issues: Issue[] = [];
  const ordered = [...source.takes].sort((a, b) =>
    compareShotPosition(positionOf(a), positionOf(b)),
  );
  const usable = source.postType === "CAROUSEL" ? ordered : ordered.slice(0, 1);
  for (const take of usable) {
    if (take.status !== "READY" || !take.url) {
      issues.push({
        path: "media",
        message: `Take ${take.shotId ?? take.id} isn't ready to publish (${take.status}).`,
      });
    }
  }
  if (usable.length === 0) {
    issues.push({ path: "media", message: "The post has no visuals to publish." });
  }
  const ready = usable.filter((take) => take.status === "READY" && take.url);
  const cover = ready[0];
  const coverUrl =
    isReel(source.postType) &&
    cover?.kind === "VIDEO" &&
    cover.posterUrl &&
    cover.posterUrl !== cover.url
      ? absolute(cover.posterUrl, source.publicBaseUrl)
      : undefined;
  const media: PublishMedia[] = [];
  const renditions: Rendition[] = [];
  for (const take of ready) {
    const item = mediaOf(take, source);
    if ("issue" in item) {
      issues.push(item.issue);
      continue;
    }
    media.push(item.media);
    if (item.rendition) renditions.push(item.rendition);
  }
  return finish(source, media, issues, renditions, coverUrl);
}

/** One line for people: the first few broken rules. */
export function describeIssues(issues: readonly Issue[]): string {
  const shown = issues.slice(0, 3).map((issue) => issue.message.replace(/[.\s]+$/u, ""));
  const more = issues.length > 3 ? ` (and ${issues.length - 3} more)` : "";
  return `${shown.join("; ")}${more}`;
}
