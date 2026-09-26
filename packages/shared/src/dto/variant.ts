import { z } from "zod";
import { AssetStatus, Platform, PublishStatus, VariantFormat } from "../enums";
import { FrameCrop, FrameOverlay } from "../contracts/adapter";
import { VideoAssemblerName } from "./capabilities";
import { Id } from "./common";

/*
 * Platform variants (DESIGN §B PostVariant, §F "Adapter formats"). The Adapter plans one variant
 * per platform of a post, each in its native format, and sharp renders its frames: Asset rows with
 * role VARIANT_FRAME, variantId and position, cut from the post's masters. A video variant's scene
 * clips are joined by the VideoAssembler, whose result is kept on the variant (PostVariant.overlay).
 */

/** Asset.params of a VARIANT_FRAME: the Adapter's plan for the frame, which sharp renders. */
export const VariantFrameParams = z.looseObject({
  /** The master take the frame is cut from (also the frame's parentAssetId). */
  sourceAssetId: Id,
  crop: FrameCrop,
  overlay: FrameOverlay.nullable(),
  /** The ADAPTER task that planned the frame; null for frames made outside a task. */
  taskId: Id.nullable().default(null),
});
export type VariantFrameParams = z.infer<typeof VariantFrameParams>;

/** A video variant's assembled video, as video.assemble stores it. */
export const StoredVariantVideo = z.object({
  assembler: VideoAssemblerName,
  /** The video file; for the noop assembler, the first clip's own file. Null when it has none. */
  storageKey: z.string().nullable(),
  /** Its public URL (Storage.publicUrl), kept like Asset.url so reads need no Storage. */
  url: z.string().nullable(),
  posterKey: z.string().nullable(),
  posterUrl: z.string().nullable(),
  durationSec: z.number().nonnegative(),
  /** false: the overlays stay metadata (the frames' overlays), drawn over the video by CSS. */
  overlaysBurned: z.boolean(),
  /** The clips it was assembled from (master asset ids, in scene order); others make it stale. */
  clipAssetIds: z.array(Id),
});
export type StoredVariantVideo = z.infer<typeof StoredVariantVideo>;

/**
 * PostVariant.overlay as stored. The frames carry their own overlay plans (VariantFrameParams);
 * this holds what belongs to the variant as a whole: a video variant's assembled video (null
 * until video.assemble has run, and always for photo variants). Unknown keys pass through.
 */
export const PostVariantOverlay = z.looseObject({
  video: StoredVariantVideo.nullable().default(null),
});
export type PostVariantOverlay = z.infer<typeof PostVariantOverlay>;

/** One rendered frame of a variant, in the variant's native size once READY. */
export const VariantFrameDto = z.object({
  assetId: Id,
  position: z.int().nonnegative(),
  /** QUEUED and RENDERING show the shimmer; READY has its url. */
  status: AssetStatus,
  /** The master take it is cut from. */
  sourceAssetId: Id.nullable(),
  url: z.string().nullable(),
  width: z.int().positive().nullable(),
  height: z.int().positive().nullable(),
  mimeType: z.string().nullable(),
  overlay: FrameOverlay.nullable(),
});
export type VariantFrameDto = z.infer<typeof VariantFrameDto>;

export const VariantVideoDto = z.object({
  url: z.string().nullable(),
  posterUrl: z.string().nullable(),
  assembler: VideoAssemblerName,
  durationSec: z.number().nonnegative().nullable(),
  /** false: the preview draws the frames' overlays over the video itself. */
  overlaysBurned: z.boolean(),
});
export type VariantVideoDto = z.infer<typeof VariantVideoDto>;

export const PostVariantDto = z.object({
  id: Id,
  platform: Platform,
  /** Its frames are FORMAT_PIXELS[format]. */
  format: VariantFormat,
  caption: z.string(),
  hashtags: z.array(z.string()),
  /**
   * The current frames in position order: one per slide (CAROUSEL), per scene (REEL, TIKTOK) or
   * the single image. Empty for a variant the Adapter hasn't cut (it publishes the masters).
   */
  frames: z.array(VariantFrameDto),
  /** A video variant's assembled video; null for photo variants and until it is assembled. */
  video: VariantVideoDto.nullable(),
  /** Its publish job's status (PostDto.publishing has the details); null when none exists. */
  publishStatus: PublishStatus.nullable(),
});
export type PostVariantDto = z.infer<typeof PostVariantDto>;
