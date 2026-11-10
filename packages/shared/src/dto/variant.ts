import { z } from "zod";
import { AssetStatus, Platform, PublishStatus, VariantFormat } from "../enums";
import { AdapterFrame, FrameCrop, FrameOverlay } from "../contracts/adapter";
import { Script, Slide } from "../contracts/copywriter";
import { CompositionSpec, DesignReviewOutput } from "../contracts/designer";
import { VideoAssemblerName } from "./capabilities";
import { Id, IsoDateTime, NamedRef } from "./common";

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

/**
 * Which @enmo/motion composition a video was rendered as: the EnmoReel template, or the Designer's
 * EnmoDesigned spec (ADR-0005). Null for an engine that renders no composition (ffmpeg, noop).
 */
export const VideoCompositionId = z.enum(["EnmoReel", "EnmoDesigned"]);
export type VideoCompositionId = z.infer<typeof VideoCompositionId>;

/** A video variant's assembled video, as video.assemble stores it. */
export const StoredVariantVideo = z.object({
  assembler: VideoAssemblerName,
  /** The composition the Remotion engine rendered; null for the other engines (and older rows). */
  composition: VideoCompositionId.nullable().default(null),
  /** The video file; for the noop assembler, the first clip's own file. Null when it has none. */
  storageKey: z.string().nullable(),
  /** Its public URL (Storage.publicUrl), kept like Asset.url so reads need no Storage. */
  url: z.string().nullable(),
  posterKey: z.string().nullable(),
  posterUrl: z.string().nullable(),
  /**
   * How long it runs: every scene for ffmpeg; for the noop assembler, the first clip as it was
   * rendered (0 when that isn't known, e.g. a still).
   */
  durationSec: z.number().nonnegative(),
  /** false: the overlays stay metadata (the frames' overlays), drawn over the video by CSS. */
  overlaysBurned: z.boolean(),
  /** The clips it was assembled from (master asset ids, in scene order); others make it stale. */
  clipAssetIds: z.array(Id),
  /**
   * How long each of those clips plays, in order: the scenes' lengths it was timed to, so a script
   * retimed since makes it stale too. Null when the video is one clip as rendered (noop), which
   * no scene timing changes.
   */
  clipDurationsSec: z.array(z.number().positive()).nullable().default(null),
});
export type StoredVariantVideo = z.infer<typeof StoredVariantVideo>;

/**
 * A video variant whose video.assemble gave up for good on one version of its frames (a failure no
 * retry fixes, or its last retry): nothing queues that assembly again until the frames are cut
 * again, as their next version.
 */
export const VariantVideoFailure = z.object({
  /** The frame version (Asset.version) whose video won't assemble. */
  version: z.int().positive(),
  reason: z.string(),
});
export type VariantVideoFailure = z.infer<typeof VariantVideoFailure>;

/** The design review's verdict on the spec a variant carries, as the design loop recorded it. */
export const DesignReviewRecord = DesignReviewOutput.extend({
  /** Which composition of the design this judged (1 = the first). */
  attempt: z.int().positive(),
  /** The contact sheet it looked at, in Storage; null when it could not be kept. */
  sheetKey: z.string().nullable(),
  /** The sheet was drawn from the spec, not rendered by the engine (DesignSheet.placeholder). */
  placeholder: z.boolean(),
  reviewedAt: IsoDateTime,
});
export type DesignReviewRecord = z.infer<typeof DesignReviewRecord>;

/**
 * A video variant's motion design (ADR-0005): the Designer's spec, what it was designed for, the
 * music bed's copy in Storage (so the web Player can play it) and the review that accepted it.
 * Stored on PostVariant.overlay.design, additively: nothing else in the row changes shape.
 */
export const StoredVariantDesign = z.object({
  spec: CompositionSpec,
  /** adaptBasisOf(masters, copy) at design time: the takes and words the spec was set from. */
  basis: z.string(),
  musicKey: z.string().nullable(),
  musicUrl: z.string().nullable(),
  /** The review that accepted the spec; null when the loop ran out of iterations and kept it. */
  review: DesignReviewRecord.nullable(),
  /** How many compositions it took (1 = accepted first time). */
  iterations: z.int().positive(),
  promptVersion: z.string(),
  designedAt: IsoDateTime,
});
export type StoredVariantDesign = z.infer<typeof StoredVariantDesign>;

/** How a cut came to be: the agents' plan, a person's edit in the Studio, a restore of an earlier one. */
export const CutVersionSource = z.enum(["agent", "human", "restore"]);
export type CutVersionSource = z.infer<typeof CutVersionSource>;

/** The words a cut carried, enough to put them back: the script (scenes and timing), slides, text. */
export const CutVersionText = z.object({
  script: Script.nullable(),
  slides: z.array(Slide).nullable(),
  onScreenText: z.string().nullable(),
});
export type CutVersionText = z.infer<typeof CutVersionText>;

/**
 * One version of a variant's cut, as the Studio's editor records it (docs/ROADMAP_2026-10.md item
 * 1): the design, the frame plan and the words at that moment, so an earlier version can be put
 * back. Kept on PostVariant.overlay.history, newest last; the agents' own plan is recorded the
 * first time a person saves over it.
 */
export const StoredCutVersion = z.object({
  id: Id,
  /** 1 for the first recorded version; each save adds one. */
  version: z.int().positive(),
  at: IsoDateTime,
  /** Who saved it; null for the agents' plan. */
  by: NamedRef.nullable(),
  /** "Scene 2 shorter", "Restored version 1", or what the person wrote. */
  label: z.string(),
  source: CutVersionSource,
  text: CutVersionText,
  /** The composition of a video variant; null for photo variants. */
  spec: CompositionSpec.nullable(),
  /** This variant's frames as planned then. */
  frames: z.array(AdapterFrame),
});
export type StoredCutVersion = z.infer<typeof StoredCutVersion>;

/** How many versions a variant keeps; the oldest beyond that are dropped. */
export const CUT_HISTORY_MAX = 12;

/**
 * PostVariant.overlay as stored. The frames carry their own overlay plans (VariantFrameParams);
 * this holds what belongs to the variant as a whole: a video variant's assembled video (null
 * until video.assemble has run, and always for photo variants), or why it couldn't be assembled,
 * what its frames were planned from, and a video variant's motion design. Unknown keys pass
 * through.
 */
export const PostVariantOverlay = z.looseObject({
  video: StoredVariantVideo.nullable().default(null),
  videoFailure: VariantVideoFailure.nullable().default(null),
  /** The Designer's composition spec for a video variant; null for photo variants and older rows. */
  design: StoredVariantDesign.nullable().default(null),
  /**
   * The key of what the Adapter planned the frames from: the post's masters and the words its
   * frames carry. Once the post shows other masters or words, the frames are out of step with it
   * and are cut again. Null when unknown (frames cut before it was kept): out of step too.
   */
  cutFrom: z.string().nullable().default(null),
  /** The cut's versions, oldest first (the Studio's Versions panel); [] before anyone saved one. */
  history: z.array(StoredCutVersion).default([]),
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
  /** Where it is cut from its master (the Studio edits it); absent on older readers' rows. */
  crop: FrameCrop.optional(),
});
export type VariantFrameDto = z.infer<typeof VariantFrameDto>;

export const VariantVideoDto = z.object({
  url: z.string().nullable(),
  posterUrl: z.string().nullable(),
  assembler: VideoAssemblerName,
  /** The composition the video was rendered as; null for engines that render none. */
  composition: VideoCompositionId.nullable(),
  durationSec: z.number().nonnegative().nullable(),
  /** false: the preview draws the frames' overlays over the video itself. */
  overlaysBurned: z.boolean(),
});
export type VariantVideoDto = z.infer<typeof VariantVideoDto>;

/** A video variant's motion design, for the Studio and the web Player (ADR-0005). */
export const VariantDesignDto = z.object({
  spec: CompositionSpec,
  /** The music bed's public URL, so the Player plays the bed the render carries. */
  musicUrl: z.string().nullable(),
  review: DesignReviewRecord.nullable(),
  iterations: z.int().positive(),
});
export type VariantDesignDto = z.infer<typeof VariantDesignDto>;

/** A cut version as the Studio lists it: the state stays on the API, the Restore button names it. */
export const CutVersionDto = z.object({
  id: Id,
  version: z.int().positive(),
  at: IsoDateTime,
  by: NamedRef.nullable(),
  label: z.string(),
  source: CutVersionSource,
  /** Whether the variant shows this version now (the last one saved, unless the agents re-cut since). */
  current: z.boolean(),
});
export type CutVersionDto = z.infer<typeof CutVersionDto>;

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
  /**
   * The video of its current frames could not be assembled and won't be tried again until the
   * frames are cut again (PostVariantOverlay.videoFailure). The reason stays in the logs.
   */
  videoFailed: z.boolean(),
  /** A video variant's motion design (the Designer's spec); null for photo variants and before it. */
  design: VariantDesignDto.nullable(),
  /** The cut's recorded versions, newest first; [] before anyone saved one in the Studio. */
  history: z.array(CutVersionDto),
  /** Its publish job's status (PostDto.publishing has the details); null when none exists. */
  publishStatus: PublishStatus.nullable(),
});
export type PostVariantDto = z.infer<typeof PostVariantDto>;
