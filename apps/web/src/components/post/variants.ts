import { intlLocale, t, tPlural, apart } from "@/i18n";
import {
  COPY_SHAPE_BY_POST_TYPE,
  FORMAT_PIXELS,
  PLATFORM_LIMITS,
  VARIANT_FORMAT_ASPECT_RATIO,
  publishedTextFit,
  variantFormat,
  variantTextOf,
  type AspectRatio,
  type AssetThumbDto,
  type FrameOverlay,
  type PixelSize,
  type Platform,
  type PostDto,
  type PostPlatformPublishDto,
  type PostType,
  type PostVariantDto,
  type PublishedTextFit,
  type VariantFormat,
  type VariantFrameDto,
  type VariantText,
  type VideoAssemblerName,
} from "@enmo/shared";
import { PLATFORM_LABEL } from "@/i18n/shared";
import { playableVideoUrl, stillUrlOf } from "@/components/vault/media";
import { formatPixels } from "./format";

/*
 * The per-platform view of a post (DESIGN §F "Adapter formats", MASTER_PLAN §03): one tab per
 * platform the post goes to, each with its native format (variantFormat: 4:5 or 1:1 in the feeds,
 * 9:16 full screen), the Adapter's frames cut for it, what a video variant plays, the text it goes
 * out with measured against the platform's limits, and its publish job. Pure, so it is unit-tested.
 */

/* ── Tabs ────────────────────────────────────────────────────────────────────────────────────── */

/** How a variant is shown: one video (REEL, TIKTOK), a set of slides, or a single image. */
export type VariantKind = "video" | "carousel" | "single";

export function variantKindOf(type: PostType): VariantKind {
  switch (COPY_SHAPE_BY_POST_TYPE[type]) {
    case "script":
      return "video";
    case "slides":
      return "carousel";
    case "onScreenText":
      return "single";
  }
}

export interface VariantTab {
  platform: Platform;
  /** The platform's native format for the post; null when it can't take the post type at all. */
  format: VariantFormat | null;
  kind: VariantKind;
  /** The variant, once the Adapter (or the Publisher) made one. */
  variant: PostVariantDto | null;
  publish: PostPlatformPublishDto | null;
  /** What goes out there: the variant's own text, else what the copy gives the platform. */
  text: VariantText | null;
}

export type VariantPost = Pick<PostDto, "type" | "platforms" | "variants" | "publishing" | "copy">;

/** One tab per platform of the post, in its `platforms` order. */
export function variantTabs(post: VariantPost): VariantTab[] {
  return post.platforms.map((platform) => {
    const variant = post.variants.find((candidate) => candidate.platform === platform) ?? null;
    return {
      platform,
      format: variant?.format ?? variantFormat(post.type, platform),
      kind: variantKindOf(post.type),
      variant,
      publish: post.publishing.find((entry) => entry.platform === platform) ?? null,
      text: variant
        ? { caption: variant.caption, hashtags: [...variant.hashtags] }
        : post.copy
          ? variantTextOf(post.copy, platform)
          : null,
    };
  });
}

/** Whether the Adapter has cut the post for any platform yet. */
export function hasCutFrames(post: Pick<PostDto, "variants">): boolean {
  return post.variants.some((variant) => variant.frames.length > 0);
}

export function aspectOf(format: VariantFormat): AspectRatio {
  return VARIANT_FORMAT_ASPECT_RATIO[format];
}

export function pixelsOf(format: VariantFormat): PixelSize {
  const { width, height } = FORMAT_PIXELS[format];
  return { width, height };
}

/** "Instagram 4:5", or the platform alone when it has no format for the post. */
export function tabName(tab: Pick<VariantTab, "platform" | "format">): string {
  const label = PLATFORM_LABEL[tab.platform];
  return tab.format ? `${label} ${aspectOf(tab.format)}` : label;
}

function frameCount(kind: VariantKind, count: number): string {
  switch (kind) {
    case "video":
      return tPlural(count, { one: "{count} scene", other: "{count} scenes" });
    case "carousel":
      return tPlural(count, { one: "{count} slide", other: "{count} slides" });
    case "single":
      return tPlural(count, { one: "{count} frame", other: "{count} frames" });
  }
}

/** "4:5 · 1080×1350 · 5 slides" */
export function formatFacts(format: VariantFormat, kind: VariantKind, frames: number): string {
  const { width, height } = FORMAT_PIXELS[format];
  const parts = [aspectOf(format), formatPixels(width, height)];
  if (frames > 0) parts.push(frameCount(kind, frames));
  return parts.map(apart).join(" · ");
}

/** "Slide 2 of 5", "Scene 1 of 4", "Instagram 4:5 cut". */
export function frameName(tab: VariantTab, position: number, count: number): string {
  if (count <= 1 || tab.kind === "single") return t("{tabName} cut", { tabName: tabName(tab) });
  const place = { position: position + 1, count };
  return tab.kind === "video"
    ? t("Scene {position} of {count}", place)
    : t("Slide {position} of {count}", place);
}

/** "Instagram 4:5, slide 2 of 5", and the words set on it: the frame for who can't see it. */
export function frameAlt(
  tab: VariantTab,
  frame: Pick<VariantFrameDto, "overlay">,
  position: number,
  count: number,
): string {
  const place = { tabName: tabName(tab), position: position + 1, count };
  const name =
    count <= 1 || tab.kind === "single"
      ? frameName(tab, position, count)
      : tab.kind === "video"
        ? t("{tabName}, scene {position} of {count}", place)
        : t("{tabName}, slide {position} of {count}", place);
  return frame.overlay ? t("{name}: “{words}”", { name, words: frame.overlay.text }) : name;
}

/* ── Text against the platform's limits ──────────────────────────────────────────────────────── */

const COUNT = new Intl.NumberFormat(intlLocale("en-GB"));

export interface TextFit extends PublishedTextFit {
  /** "184 / 2,200" */
  chars: string;
  /** "5 / 30 hashtags", or "5 hashtags" where the platform sets no cap. */
  tags: string;
  overChars: boolean;
  overTags: boolean;
}

/** How the text a variant publishes (caption plus appended hashtags) fits its platform. */
export function textFit(platform: Platform, text: VariantText): TextFit {
  const fit = publishedTextFit(platform, text.caption, text.hashtags);
  return {
    ...fit,
    chars: `${COUNT.format(fit.length)} / ${COUNT.format(fit.maxChars)}`,
    tags:
      fit.maxHashtags === null
        ? tPlural(fit.hashtags, { one: "{count} hashtag", other: "{count} hashtags" })
        : t("{hashtags} / {maxHashtags} hashtags", {
            hashtags: fit.hashtags,
            maxHashtags: fit.maxHashtags,
          }),
    overChars: fit.length > fit.maxChars,
    overTags: fit.maxHashtags !== null && fit.hashtags > fit.maxHashtags,
  };
}

/** Hashtags as they read under a caption: "#iced #coffee". */
export function hashtagLine(hashtags: readonly string[]): string {
  return hashtags
    .map((tag) => tag.trim())
    .filter(Boolean)
    .map((tag) => (tag.startsWith("#") ? tag : `#${tag}`))
    .join(" ");
}

/* ── What the preview draws ──────────────────────────────────────────────────────────────────── */

/** A scene's timing in the script (Scene.startSec, Scene.durationSec). */
export interface SceneTiming {
  startSec: number;
  durationSec: number;
}

/** An overlay drawn over a video by CSS while its scene plays; `endSec` null runs to the end. */
export interface TimedOverlay {
  position: number;
  overlay: FrameOverlay;
  startSec: number;
  endSec: number | null;
}

export type VideoSource =
  /** A real clip to play (an assembled video, or a provider's first clip). */
  | { kind: "video"; url: string; posterUrl: string | null }
  /** A still standing in for the clip (a poster, or MockProvider's poster-only "video"). */
  | { kind: "still"; url: string }
  /** Nothing to show yet: the first clip is still rendering. */
  | { kind: "rendering" };

export interface VideoStage {
  source: VideoSource;
  /** The overlays drawn over it by CSS, in scene order; empty when they are burned in. */
  overlays: TimedOverlay[];
  /** Who assembled the video; null until video.assemble has run. */
  assembler: VideoAssemblerName | null;
  durationSec: number | null;
}

/** Said beside an assembled video whose scenes are the test server's stand-in pictures. */
export const STAND_IN_VIDEO_NOTE = t("Test video made from stand-in pictures");

/**
 * What an assembled video has to say about itself: a real file joined by ffmpeg or Remotion from
 * stand-in pictures plays like a video, and is a test. Nothing for real visuals, before assembly,
 * or for the first-clip-only file (which has its own label).
 */
export function assembledVideoNote(
  assembler: VideoStage["assembler"],
  placeholderVisuals: boolean,
): string | null {
  return placeholderVisuals && assembler !== null && assembler !== "noop"
    ? STAND_IN_VIDEO_NOTE
    : null;
}

export type VariantStage =
  /** The platform can't take the post type (TikTok has no stories). */
  | { mode: "unsupported" }
  /** Nothing to show yet: no frames and no master still. */
  | { mode: "pending" }
  /** The Adapter's frames: one image, or one per slide. */
  | { mode: "frames"; frames: readonly VariantFrameDto[] }
  | { mode: "video"; video: VideoStage }
  /**
   * No frames were cut: the variant goes out from the master. Instagram's feed only takes 4:5 to
   * 1.91:1, so it gets a centre crop (`cover`); the others take the master as it is (`contain`).
   */
  | { mode: "master"; take: AssetThumbDto; fit: "cover" | "contain" };

const VIDEO_FILE = /\.(?:mp4|m4v|mov|webm)(?:$|[?#])/i;

/** Whether `url` is a video file: its master says so, else its extension does. */
export function isVideoFile(url: string, masters: readonly AssetThumbDto[]): boolean {
  const master = masters.find((take) => take.url === url);
  if (master?.mimeType) return master.mimeType.startsWith("video/");
  return VIDEO_FILE.test(url);
}

/**
 * What a video variant plays: the assembled video when it is a real clip; else a still of it
 * (the noop assembler over MockProvider's poster-only clips); else the first scene's master, as a
 * clip or a still, until video.assemble has run.
 */
export function videoSourceOf(
  variant: Pick<PostVariantDto, "frames" | "video">,
  masters: readonly AssetThumbDto[],
): VideoSource {
  const { video } = variant;
  if (video?.url && isVideoFile(video.url, masters)) {
    return { kind: "video", url: video.url, posterUrl: video.posterUrl };
  }
  const still = video?.posterUrl ?? video?.url ?? null;
  if (still) return { kind: "still", url: still };
  const firstClip = masters.find((take) => take.id === variant.frames[0]?.sourceAssetId);
  if (firstClip) {
    const clip = playableVideoUrl(firstClip);
    if (clip) return { kind: "video", url: clip, posterUrl: stillUrlOf(firstClip) };
    const poster = stillUrlOf(firstClip);
    if (poster) return { kind: "still", url: poster };
  }
  return { kind: "rendering" };
}

/**
 * The frames' overlays, timed to their scenes (frame `position` is its scene's index). A video that
 * is only the first scene's clip (the noop assembler, or no video yet) shows the first frame's
 * overlay throughout.
 */
export function sceneOverlays(
  frames: readonly VariantFrameDto[],
  scenes: readonly SceneTiming[] | null,
  firstClipOnly: boolean,
): TimedOverlay[] {
  if (firstClipOnly) {
    const first = frames[0];
    return first?.overlay
      ? [{ position: first.position, overlay: first.overlay, startSec: 0, endSec: null }]
      : [];
  }
  return frames.flatMap((frame, index) => {
    if (!frame.overlay) return [];
    const scene = scenes?.[frame.position];
    const startSec = scene?.startSec ?? index;
    const endSec = scene ? scene.startSec + scene.durationSec : null;
    return [{ position: frame.position, overlay: frame.overlay, startSec, endSec }];
  });
}

/** The overlay on screen `seconds` into the video (the latest one that started), or null. */
export function overlayAt(overlays: readonly TimedOverlay[], seconds: number): TimedOverlay | null {
  let current: TimedOverlay | null = null;
  for (const entry of overlays) {
    if (entry.startSec > seconds) break;
    if (entry.endSec === null || seconds < entry.endSec) current = entry;
  }
  return current;
}

function videoStage(
  variant: PostVariantDto,
  masters: readonly AssetThumbDto[],
  scenes: readonly SceneTiming[] | null,
): VideoStage {
  const { video } = variant;
  const burned = video?.overlaysBurned === true;
  const firstClipOnly = video === null || video.assembler === "noop";
  return {
    source: videoSourceOf(variant, masters),
    overlays: burned ? [] : sceneOverlays(variant.frames, scenes, firstClipOnly),
    assembler: video?.assembler ?? null,
    durationSec: video?.durationSec ?? null,
  };
}

/** What a tab's preview draws, from the variant, the post's masters and its script's timing. */
export function variantStage(
  tab: VariantTab,
  masters: readonly AssetThumbDto[],
  scenes: readonly SceneTiming[] | null,
): VariantStage {
  if (tab.format === null) return { mode: "unsupported" };
  const variant = tab.variant;
  if (variant && variant.frames.length > 0) {
    return tab.kind === "video"
      ? { mode: "video", video: videoStage(variant, masters, scenes) }
      : { mode: "frames", frames: variant.frames };
  }
  const master = masters.find((take) => stillUrlOf(take) !== null);
  if (!master) return { mode: "pending" };
  return {
    mode: "master",
    take: master,
    fit: PLATFORM_LIMITS[tab.platform].feedImageAspect === null ? "contain" : "cover",
  };
}

/* ── Overlay geometry ────────────────────────────────────────────────────────────────────────── */

/** Margins kept free of overlay text, as fractions of the frame's width (sides) or height. */
export interface SafeInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/*
 * The same safe areas the Adapter's renderer sets text in (OVERLAY_SAFE_ZONES in
 * @enmo/providers imaging/adapt-overlay, which the browser can't import): feed frames keep a 6%
 * margin all round; full-screen 9:16 frames keep clear of the apps' header, the caption and buttons
 * at the bottom, and the action rail down the right edge.
 */
const FEED_INSETS: SafeInsets = { top: 0.06, right: 0.06, bottom: 0.06, left: 0.06 };
const FULL_SCREEN_INSETS: SafeInsets = { top: 0.12, right: 0.12, bottom: 0.2, left: 0.06 };
const FULL_SCREEN_MIN_RATIO = 1.5;

export function overlayInsets(size: PixelSize): SafeInsets {
  return size.height >= size.width * FULL_SCREEN_MIN_RATIO ? FULL_SCREEN_INSETS : FEED_INSETS;
}

/** The scrim's opacity under the text, as the renderer lays it (SCRIM_OPACITY). */
export const SCRIM_ALPHA: Readonly<Record<FrameOverlay["scrim"], number>> = {
  none: 0,
  soft: 0.55,
  strong: 0.82,
};

/** "#0A0B0C" at `alpha` as a CSS colour. */
export function hexAlpha(hex: string, alpha: number): string {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) return `rgb(6 6 6 / ${alpha})`;
  const [r, g, b] = match.slice(1).map((part) => parseInt(part, 16));
  return `rgb(${r} ${g} ${b} / ${alpha})`;
}
