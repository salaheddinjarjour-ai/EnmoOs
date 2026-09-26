import { z } from "zod";
import { compileBannedWords, type BannedWordMatcher } from "../banned-words";
import { AssetKind, PLATFORM_LABEL, Platform, PostType, VariantFormat } from "../enums";
import { IsoDate } from "../dto/common";
import { variantFormat } from "../platform-rules";
import { BrandContext, FeedbackInput, PostRef } from "./common";
import { COPY_LIMITS, COPY_SHAPE_BY_POST_TYPE, Slide, type CopywriterOutput } from "./copywriter";
import type { Issue } from "./issues";
import { VISUAL_LIMITS } from "./visual-director";

/*
 * ADAPTER.adapt contract (DESIGN §C "Adapter", §F "Adapter formats"). The Adapter turns a post's
 * 9:16 masters into one variant per platform in that platform's native format: for every frame it
 * picks the master to cut from, where to crop (a focus point and a zoom) and the overlay text laid
 * over it. sharp renders the frames at FORMAT_PIXELS; video variants go through a VideoAssembler.
 * Output schemas follow the structured-output rules in ./common.ts; the cross-field rules (one
 * variant per target in its format, frame counts and order, sources, banned words) are checked by
 * validateAdapter.
 */

export const ADAPTER_LIMITS = {
  /** Overlay text is set large on a phone screen: a headline, not a paragraph. */
  overlayTextMaxChars: 90,
  /** 1 = the largest crop of the target's aspect ratio that fits the master; 2 = half of it. */
  zoomMin: 1,
  zoomMax: 2,
  /** One frame per slide or scene, and the Visual Director plans at most so many shots. */
  framesMax: VISUAL_LIMITS.shotsMax,
  /** One variant per platform. */
  targetsMax: Platform.options.length,
} as const;

/* ─── Input ─────────────────────────────────────────────────────────────────────────────────── */

export const AdapterPost = z.object({
  ref: PostRef,
  type: PostType,
  platforms: z.array(Platform).min(1),
  /** The day the plan meant the post for, in the client's calendar; null when it has none. */
  targetDate: IsoDate.nullable(),
});
export type AdapterPost = z.infer<typeof AdapterPost>;

/** One of the post's current master takes (a READY Visual Director shot, 9:16). */
export const AdapterMaster = z.object({
  assetId: z.string().min(1),
  kind: AssetKind,
  width: z.int().positive(),
  height: z.int().positive(),
  /** The script scene it illustrates (REEL, TIKTOK); null otherwise. */
  sceneIndex: z.int().nonnegative().nullable(),
  /** The carousel slide it illustrates (CAROUSEL); null otherwise. */
  slideIndex: z.int().nonnegative().nullable(),
  shotId: z.string().nullable(),
});
export type AdapterMaster = z.infer<typeof AdapterMaster>;

/** A script scene as the Adapter needs it: which words go on screen during it. */
export const AdapterScene = z.object({
  index: z.int().nonnegative(),
  overlayText: z.string(),
});
export type AdapterScene = z.infer<typeof AdapterScene>;

/** The copy that goes on the frames: slides (CAROUSEL), on-screen text, or scene overlays. */
export const AdapterCopy = z.object({
  slides: z.array(Slide).max(COPY_LIMITS.slidesMax).nullable(),
  onScreenText: z.string().nullable(),
  scenes: z.array(AdapterScene).max(COPY_LIMITS.scenesMax).nullable(),
});
export type AdapterCopy = z.infer<typeof AdapterCopy>;

/** One variant to plan: the platform, its native format and how many frames it has. */
export const AdapterTarget = z.object({
  platform: Platform,
  format: VariantFormat,
  frameCount: z.int().positive().max(ADAPTER_LIMITS.framesMax),
});
export type AdapterTarget = z.infer<typeof AdapterTarget>;

/* ─── Output ────────────────────────────────────────────────────────────────────────────────── */

export const FrameOverlayPosition = z.enum(["top", "center", "bottom"]);
export type FrameOverlayPosition = z.infer<typeof FrameOverlayPosition>;

export const FrameOverlayAlign = z.enum(["left", "center", "right"]);
export type FrameOverlayAlign = z.infer<typeof FrameOverlayAlign>;

/** headline: the brand's display font, large; body: its body font; caption: small body text. */
export const FrameOverlayStyle = z.enum(["headline", "body", "caption"]);
export type FrameOverlayStyle = z.infer<typeof FrameOverlayStyle>;

/** The gradient laid under the text so it reads on any image. */
export const FrameOverlayScrim = z.enum(["none", "soft", "strong"]);
export type FrameOverlayScrim = z.infer<typeof FrameOverlayScrim>;

/** Where a frame is cut from its master (see cropRect in @enmo/providers). */
export const FrameCrop = z.object({
  /** The point the crop centres on, as fractions of the master's width and height. */
  focusX: z.number().min(0).max(1),
  focusY: z.number().min(0).max(1),
  /**
   * 1 takes the largest crop of the target's aspect ratio that fits the master; higher values
   * crop tighter. Never enlarges a frame beyond the master's own pixels (it is clamped to them).
   */
  zoom: z.number().min(ADAPTER_LIMITS.zoomMin).max(ADAPTER_LIMITS.zoomMax),
});
export type FrameCrop = z.infer<typeof FrameCrop>;

export const FrameOverlay = z.object({
  text: z.string().min(1).max(ADAPTER_LIMITS.overlayTextMaxChars),
  position: FrameOverlayPosition,
  align: FrameOverlayAlign,
  style: FrameOverlayStyle,
  scrim: FrameOverlayScrim,
});
export type FrameOverlay = z.infer<typeof FrameOverlay>;

export const AdapterFrame = z.object({
  /** 0-based, in reading order: slide or scene order. */
  position: z.int().nonnegative(),
  /** The master it is cut from: one of the input masters' assetId. */
  sourceAssetId: z.string(),
  crop: FrameCrop,
  /** The words set on the frame; null for a clean frame. */
  overlay: FrameOverlay.nullable(),
});
export type AdapterFrame = z.infer<typeof AdapterFrame>;

export const AdapterVariant = z.object({
  platform: Platform,
  format: VariantFormat,
  frames: z.array(AdapterFrame).min(1).max(ADAPTER_LIMITS.framesMax),
});
export type AdapterVariant = z.infer<typeof AdapterVariant>;

export const AdapterOutput = z.object({
  /** Exactly one per target. */
  variants: z.array(AdapterVariant),
});
export type AdapterOutput = z.infer<typeof AdapterOutput>;

export const AdapterInput = z.object({
  brand: BrandContext,
  post: AdapterPost,
  /** The post's current masters, in reading order. */
  masters: z.array(AdapterMaster).min(1).max(VISUAL_LIMITS.shotsMax),
  copy: AdapterCopy,
  targets: z.array(AdapterTarget).min(1).max(ADAPTER_LIMITS.targetsMax),
  /** Adapter feedback (QA's or a reviewer's), verbatim; null on the first run. */
  feedback: FeedbackInput,
  /** The variants being revised, when this is a revision; null otherwise. */
  previousVariants: z.array(AdapterVariant).nullable(),
});
export type AdapterInput = z.infer<typeof AdapterInput>;

/* ─── Targets ───────────────────────────────────────────────────────────────────────────────── */

/**
 * Frames per variant of a `type` post: one per script scene (REEL, TIKTOK) or carousel slide
 * (CAROUSEL), else the single image. Copy without its scenes or slides counts as one frame.
 */
export function adapterFrameCount(
  type: PostType,
  copy: Pick<AdapterCopy, "slides" | "scenes">,
): number {
  switch (COPY_SHAPE_BY_POST_TYPE[type]) {
    case "script":
      return Math.max(1, copy.scenes?.length ?? 0);
    case "slides":
      return Math.max(1, copy.slides?.length ?? 0);
    case "onScreenText":
      return 1;
  }
}

/**
 * The variants a post gets: one per platform of the post that takes its type, in the post's
 * platform order, in variantFormat's native format (STORY has no TikTok variant; video types are
 * 9:16 everywhere).
 */
export function adapterTargets(
  post: Pick<AdapterPost, "type" | "platforms">,
  copy: Pick<AdapterCopy, "slides" | "scenes">,
): AdapterTarget[] {
  const frameCount = adapterFrameCount(post.type, copy);
  const targets: AdapterTarget[] = [];
  for (const platform of new Set(post.platforms)) {
    const format = variantFormat(post.type, platform);
    if (format) targets.push({ platform, format, frameCount });
  }
  return targets;
}

/** The Adapter's view of a post's copy (Post.copy, a CopywriterOutput). */
export function adapterCopyOf(
  copy: Pick<CopywriterOutput, "slides" | "onScreenText" | "script">,
): AdapterCopy {
  return {
    slides: copy.slides
      ? copy.slides.map(({ index, headline, body }) => ({ index, headline, body }))
      : null,
    onScreenText: copy.onScreenText,
    scenes: copy.script
      ? copy.script.scenes.map(({ index, overlayText }) => ({ index, overlayText }))
      : null,
  };
}

/**
 * The master kinds a `type` post's frames may be cut from: a reel's scenes may be clips or stills
 * (a provider without video renders stills), everything else is a still image.
 */
export function adapterMasterKinds(type: PostType): readonly AssetKind[] {
  return COPY_SHAPE_BY_POST_TYPE[type] === "script" ? ["VIDEO", "IMAGE"] : ["IMAGE"];
}

/**
 * The master that belongs at `position` of a `type` post: the one shot for that scene or slide
 * (by the copy's index at that position), or null when any master may serve (single-image posts,
 * or masters that don't line up with the copy).
 */
export function adapterMasterAt(
  input: Pick<AdapterInput, "post" | "copy" | "masters">,
  position: number,
): AdapterMaster | null {
  const shape = COPY_SHAPE_BY_POST_TYPE[input.post.type];
  if (shape === "script") {
    const scene = input.copy.scenes?.[position];
    if (!scene) return null;
    const matches = input.masters.filter((master) => master.sceneIndex === scene.index);
    return matches.length === 1 ? matches[0]! : null;
  }
  if (shape === "slides") {
    const slide = input.copy.slides?.[position];
    if (!slide) return null;
    const matches = input.masters.filter((master) => master.slideIndex === slide.index);
    return matches.length === 1 ? matches[0]! : null;
  }
  return null;
}

/* ─── Validation ────────────────────────────────────────────────────────────────────────────── */

function frameNoun(type: PostType, count: number): string {
  const unit =
    COPY_SHAPE_BY_POST_TYPE[type] === "script"
      ? "one per scene"
      : COPY_SHAPE_BY_POST_TYPE[type] === "slides"
        ? "one per slide"
        : "the single image";
  return `${count} frame${count === 1 ? "" : "s"} (${unit})`;
}

function bannedWordIssues(output: AdapterOutput, matcher: BannedWordMatcher): Issue[] {
  const issues: Issue[] = [];
  output.variants.forEach((variant, v) => {
    variant.frames.forEach((frame, f) => {
      if (!frame.overlay) return;
      for (const hit of matcher.find(frame.overlay.text)) {
        const as = hit.match.toLowerCase() === hit.term.toLowerCase() ? "" : ` (as "${hit.match}")`;
        issues.push({
          path: `variants[${v}].frames[${f}].overlay.text`,
          message: `Uses the banned word "${hit.term}"${as}. Rewrite without it.`,
        });
      }
    });
  });
  return issues;
}

/**
 * ADAPTER.adapt business rules; [] when the plan can be rendered. Exactly one variant per target,
 * in the target's format, with exactly frameCount frames at positions 0…n-1 in order; every frame
 * cut from one of the input masters of a kind the post type takes (for scenes and slides, the
 * master of that scene or slide); overlay text non-blank, at most
 * ADAPTER_LIMITS.overlayTextMaxChars characters and free of the brand's banned words.
 */
export function validateAdapter(
  input: AdapterInput,
  output: AdapterOutput,
  bannedWords: readonly string[] | BannedWordMatcher,
): Issue[] {
  const issues: Issue[] = [];
  const { type } = input.post;
  const targets = new Map(input.targets.map((target) => [target.platform, target]));
  const masters = new Map(input.masters.map((master) => [master.assetId, master]));
  const kinds = adapterMasterKinds(type);
  const targetList = input.targets.map((target) => PLATFORM_LABEL[target.platform]).join(", ");
  const planned = new Set<Platform>();

  output.variants.forEach((variant, v) => {
    const path = `variants[${v}]`;
    const label = PLATFORM_LABEL[variant.platform];
    const target = targets.get(variant.platform);
    if (!target) {
      issues.push({
        path: `${path}.platform`,
        message: `${label} isn't one of this post's targets; plan exactly one variant for each of: ${targetList}.`,
      });
      return;
    }
    if (planned.has(variant.platform)) {
      issues.push({
        path: `${path}.platform`,
        message: `${label} already has a variant; plan exactly one variant per platform.`,
      });
      return;
    }
    planned.add(variant.platform);

    if (variant.format !== target.format) {
      issues.push({
        path: `${path}.format`,
        message: `A ${type} post's ${label} variant is ${target.format}; use "${target.format}".`,
      });
    }
    if (variant.frames.length !== target.frameCount) {
      issues.push({
        path: `${path}.frames`,
        message: `The ${label} variant needs exactly ${frameNoun(type, target.frameCount)}, not ${variant.frames.length}.`,
      });
    }

    variant.frames.forEach((frame, f) => {
      const framePath = `${path}.frames[${f}]`;
      if (frame.position !== f) {
        issues.push({
          path: `${framePath}.position`,
          message: `List the frames in reading order with positions 0 to ${variant.frames.length - 1}; this frame is number ${f}.`,
        });
      }
      const master = masters.get(frame.sourceAssetId);
      if (!master) {
        issues.push({
          path: `${framePath}.sourceAssetId`,
          message: `"${frame.sourceAssetId}" isn't one of the masters; copy the assetId of the master this frame is cut from.`,
        });
      } else if (!kinds.includes(master.kind)) {
        issues.push({
          path: `${framePath}.sourceAssetId`,
          message: `A ${type} frame is a still image and can't be cut from the ${master.kind} master ${master.assetId}; use an IMAGE master.`,
        });
      } else {
        const expected = adapterMasterAt(input, frame.position);
        if (expected && expected.assetId !== master.assetId) {
          const place =
            expected.sceneIndex !== null
              ? `scene ${expected.sceneIndex}`
              : `slide ${expected.slideIndex ?? frame.position}`;
          issues.push({
            path: `${framePath}.sourceAssetId`,
            message: `Frame ${frame.position} shows ${place}, whose master is ${expected.assetId}; cut it from that master.`,
          });
        }
      }
      if (frame.overlay) {
        const { text } = frame.overlay;
        if (text.trim().length === 0) {
          issues.push({
            path: `${framePath}.overlay.text`,
            message: "An overlay needs words; set overlay to null for a clean frame.",
          });
        } else if (text.length > ADAPTER_LIMITS.overlayTextMaxChars) {
          issues.push({
            path: `${framePath}.overlay.text`,
            message: `The overlay runs ${text.length} characters; keep it to ${ADAPTER_LIMITS.overlayTextMaxChars}.`,
          });
        }
      }
    });
  });

  for (const target of input.targets) {
    if (!planned.has(target.platform)) {
      issues.push({
        path: "variants",
        message: `Add the ${PLATFORM_LABEL[target.platform]} variant: ${target.format}, ${frameNoun(type, target.frameCount)}.`,
      });
    }
  }

  const matcher = "scan" in bannedWords ? bannedWords : compileBannedWords(bannedWords);
  issues.push(...bannedWordIssues(output, matcher));
  return issues;
}
