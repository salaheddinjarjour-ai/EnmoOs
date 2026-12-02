"use client";

import { rich, t } from "@/i18n";
import {
  brandFontForText,
  DEFAULT_VISUAL_STYLE,
  type BrandFont,
  type FrameOverlay,
  type PixelSize,
  type PostDto,
  type VariantFrameDto,
  type VisualStyleTokens,
} from "@enmo/shared";
import { PLATFORM_LABEL } from "@/i18n/shared";
import type { PlayerRef } from "@remotion/player";
import dynamic from "next/dynamic";
import {
  Component,
  useCallback,
  useMemo,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { cx } from "@/components/ui/cx";
import { isRendering, stillUrlOf } from "@/components/vault/media";
import { VideoBadge } from "@/components/vault/TakeBadges";
import { TakeImage } from "@/components/vault/TakeFrame";
import { CarouselViewer } from "./CarouselViewer";
import { playerCompositionOf } from "./reel";
import {
  assembledVideoNote,
  frameName,
  hexAlpha,
  overlayAt,
  overlayInsets,
  pixelsOf,
  SCRIM_ALPHA,
  tabName,
  variantStage,
  type SceneTiming,
  type VariantStage,
  type VariantTab,
  type VideoStage,
} from "./variants";

/*
 * One platform's cut of a post, framed at that platform's native aspect ratio (FORMAT_PIXELS:
 * 4:5, 1:1 or 9:16) so the shape on screen is the shape that goes out. Photo variants show the
 * Adapter's frames, a carousel through CarouselViewer. A video variant plays its assembled video
 * once one has the overlays burned in. Until then, or when the noop assembler kept only the first
 * clip, it plays the reel live: @enmo/motion's EnmoReel in Remotion's Player (ReelPlayer, loaded
 * on demand), every scene with its overlay, as the Remotion engine renders it. While the Player
 * loads, or if it can't, it shows the first clip (or its poster) with the frame's overlay drawn by
 * CSS inside the same safe area the renderer uses. Without frames it shows the master the variant
 * publishes from. `thumb` is the card's small cut: the first frame only, decorative (its button
 * names it). `live` (the Studio's editor) plays the composition in the Player even when a
 * rendered video exists, so an unsaved design shows before any render; `onPlayer` and
 * `onFrame` let the editor's timeline seek it and follow it.
 */

/** Remotion's Player and the composition: client-only, in their own chunk. */
const ReelPlayer = dynamic(() => import("./ReelPlayer"), { ssr: false });

export type VariantPreviewSize = "full" | "thumb";

/** How the Studio's editor drives a video's Player. */
export interface PlayerHooks {
  onPlayer?: (player: PlayerRef | null) => void;
  onFrame?: (frame: number) => void;
  /**
   * A narrow player (an EnmoLab card): only play and the time, so "0:00 / 0:16" stays on one
   * line; the Studio has the full controls.
   */
  compact?: boolean;
}

type PreviewPost = Pick<PostDto, "ref" | "copy" | "currentAssets"> &
  Partial<Pick<PostDto, "placeholderVisuals">>;

/** The full preview's height: the box is as wide as that height allows at its ratio. */
const STAGE_HEIGHT = "24rem";
const THUMB_HEIGHT = "3.5rem";

function boxStyle(
  size: PixelSize,
  preview: VariantPreviewSize,
  stageHeight: string = STAGE_HEIGHT,
): CSSProperties {
  const ratio = `${size.width} / ${size.height}`;
  if (preview === "thumb") {
    return {
      aspectRatio: ratio,
      height: THUMB_HEIGHT,
      width: `calc(${THUMB_HEIGHT} * ${size.width} / ${size.height})`,
    };
  }
  return {
    aspectRatio: ratio,
    width: `min(100%, calc(${stageHeight} * ${size.width} / ${size.height}))`,
  };
}

const BOX_CLASS: Readonly<Record<VariantPreviewSize, string>> = {
  full: "relative shrink-0 overflow-hidden rounded-lg border border-line bg-void",
  thumb: "relative shrink-0 overflow-hidden rounded-[3px] ring-1 ring-line bg-void",
};

export function VariantPreview({
  tab,
  post,
  visualStyle,
  clientName,
  size = "full",
  stageHeight,
  className,
  live = false,
  player,
}: {
  tab: VariantTab;
  post: PreviewPost;
  visualStyle?: VisualStyleTokens | null;
  /** The client's name, which closes a reel's live preview. */
  clientName?: string | null;
  size?: VariantPreviewSize;
  /** The full stage's height, a CSS length; 24rem unless the screen gives it more room (the Studio). */
  stageHeight?: string;
  className?: string;
  /** Play the composition live, whatever video is stored (the editor's unsaved design). */
  live?: boolean;
  player?: PlayerHooks;
}) {
  const scenes: SceneTiming[] | null = post.copy?.script?.scenes ?? null;
  const stage = variantStage(tab, post.currentAssets, scenes);
  if (stage.mode === "unsupported" || tab.format === null) {
    return size === "thumb" ? null : (
      <p className={cx("max-w-sm text-sm text-steel", className)}>
        {rich("{platform} can't take this kind of post, so it doesn't go out there.", {
          platform: PLATFORM_LABEL[tab.platform],
        })}
      </p>
    );
  }
  const pixels = pixelsOf(tab.format);
  const style = boxStyle(pixels, size, stageHeight);
  const box = cx(BOX_CLASS[size], className);

  if (stage.mode === "frames" && stage.frames.length > 1 && size === "full") {
    return (
      <CarouselViewer
        label={t("{tabName} carousel", { tabName: tabName(tab) })}
        style={{ width: style.width }}
        viewportStyle={{ aspectRatio: style.aspectRatio }}
        viewportClassName={BOX_CLASS.full}
        className={cx("shrink-0", className)}
        slides={stage.frames.map((frame, index) => ({
          key: frame.assetId,
          content: (
            <FrameImage
              frame={frame}
              alt={frameAlt(tab, frame, index, stage.frames.length)}
              labelled
              eager={index === 0}
            />
          ),
        }))}
      />
    );
  }

  return (
    <div style={style} className={box}>
      <StageContent
        tab={tab}
        stage={stage}
        pixels={pixels}
        visualStyle={visualStyle}
        size={size}
        reel={{ masters: post.currentAssets, scenes, clientName: clientName ?? null }}
        standIn={post.placeholderVisuals === true}
        live={live}
        player={player}
      />
    </div>
  );
}

/** One frame, small and decorative, at its variant's ratio (a video variant's scene strip). */
export function FrameThumb({
  frame,
  pixels,
  className,
}: {
  frame: VariantFrameDto;
  pixels: PixelSize;
  className?: string;
}) {
  return (
    <div style={boxStyle(pixels, "thumb")} className={cx(BOX_CLASS.thumb, className)}>
      <FrameImage frame={frame} alt="" labelled={false} />
    </div>
  );
}

function frameAlt(tab: VariantTab, frame: VariantFrameDto, index: number, count: number): string {
  const name =
    count > 1
      ? `${tabName(tab)}, ${frameName(tab, index, count).toLowerCase()}`
      : frameName(tab, index, count);
  return frame.overlay ? `${name}: “${frame.overlay.text}”` : name;
}

/** What a video's live preview is made from, besides the variant itself. */
interface ReelSource {
  masters: PreviewPost["currentAssets"];
  scenes: SceneTiming[] | null;
  clientName: string | null;
}

function StageContent({
  tab,
  stage,
  pixels,
  visualStyle,
  size,
  reel,
  standIn,
  live,
  player,
}: {
  tab: VariantTab;
  stage: Exclude<VariantStage, { mode: "unsupported" }>;
  pixels: PixelSize;
  visualStyle?: VisualStyleTokens | null;
  size: VariantPreviewSize;
  reel: ReelSource;
  /** The post's visuals are the test server's stand-ins. */
  standIn: boolean;
  live: boolean;
  player?: PlayerHooks;
}) {
  const full = size === "full";
  switch (stage.mode) {
    case "pending":
      return (
        <Shimmer label={full ? t("{tabName} cut, rendering", { tabName: tabName(tab) }) : null} />
      );
    case "frames": {
      const [first] = stage.frames;
      return first ? (
        <FrameImage
          frame={first}
          alt={full ? frameAlt(tab, first, 0, stage.frames.length) : ""}
          labelled={full}
          eager
        />
      ) : null;
    }
    case "video": {
      const first = tab.variant?.frames[0];
      // A thumbnail shows the first scene's frame, its overlay already set on it.
      if (!full && first) return <FrameImage frame={first} alt="" labelled={false} eager />;
      return (
        <VideoView
          tab={tab}
          video={stage.video}
          pixels={pixels}
          visualStyle={visualStyle}
          reel={reel}
          standIn={standIn}
          live={live}
          player={player}
        />
      );
    }
    case "master": {
      const still = stillUrlOf(stage.take)!;
      const alt = full ? t("{tabName}, the uncut master", { tabName: tabName(tab) }) : "";
      return (
        <>
          {stage.fit === "contain" ? (
            <>
              {/* The master as it goes out, over a blurred wash of itself. */}
              <TakeImage src={still} alt="" className="scale-110 opacity-40 blur-xl" />
              {/* eslint-disable-next-line @next/next/no-img-element -- no image optimiser (TakeImage) */}
              <img
                src={still}
                alt={alt}
                decoding="async"
                draggable={false}
                className="absolute inset-0 size-full object-contain"
              />
            </>
          ) : (
            <TakeImage src={still} alt={alt} eager />
          )}
          {full ? (
            <StageChip
              className="absolute bottom-2 start-2"
              title={t("The Adapter hasn't cut this platform: it goes out from the master")}
            >
              {t("Uncut master")}
            </StageChip>
          ) : null}
        </>
      );
    }
  }
}

function Shimmer({ label }: { label: string | null }) {
  return label ? (
    <div role="img" aria-label={label} className="shimmer absolute inset-0">
      <span
        aria-hidden
        className="absolute inset-x-0 bottom-3 text-center text-xs text-steel font-medium"
      >
        {t("Cutting…")}
      </span>
    </div>
  ) : (
    <div aria-hidden className="shimmer absolute inset-0" />
  );
}

function FrameImage({
  frame,
  alt,
  labelled,
  eager = false,
}: {
  frame: VariantFrameDto;
  alt: string;
  /** Named for assistive tech (the full preview); a thumbnail is decorative. */
  labelled: boolean;
  eager?: boolean;
}) {
  if (isRendering(frame.status))
    return <Shimmer label={labelled ? t("{alt}, rendering", { alt }) : null} />;
  if (frame.status !== "READY" || !frame.url) {
    return (
      <div
        role={labelled ? "img" : undefined}
        aria-label={labelled ? t("{alt}, not cut", { alt }) : undefined}
        className="absolute inset-0 grid place-items-center p-2 text-center"
      >
        <span aria-hidden className="text-xs text-steel font-medium">
          {frame.status === "FAILED" ? t("Cut failed") : t("No cut")}
        </span>
      </div>
    );
  }
  return <TakeImage src={frame.url} alt={alt} eager={eager} />;
}

type PlayerState = "loading" | "ready" | "failed";

function VideoView({
  tab,
  video,
  pixels,
  visualStyle,
  reel,
  standIn,
  live: forceLive,
  player: hooks,
}: {
  tab: VariantTab;
  video: VideoStage;
  pixels: PixelSize;
  visualStyle?: VisualStyleTokens | null;
  reel: ReelSource;
  standIn: boolean;
  live: boolean;
  player?: PlayerHooks;
}) {
  const name = t("{tabName} video", { tabName: tabName(tab) });
  const standInNote = assembledVideoNote(video.assembler, standIn);
  const variant = tab.variant;
  // A video with the overlays burned in is what goes out: it plays as it is, unless the editor
  // wants the composition live.
  const burned = !forceLive && variant?.video?.overlaysBurned === true;
  const { masters, scenes, clientName } = reel;
  // The designed composition once the Visual Director has composed the variant, else the reel.
  const composition = useMemo(
    () =>
      variant && !burned
        ? playerCompositionOf(variant, masters, scenes, visualStyle, clientName)
        : null,
    [variant, burned, masters, scenes, visualStyle, clientName],
  );
  const [player, setPlayer] = useState<PlayerState>("loading");
  const onReady = useCallback(() => setPlayer("ready"), []);
  const onError = useCallback(() => setPlayer("failed"), []);
  const live = composition !== null && player !== "failed";
  const designed = variant?.design !== null && variant?.design !== undefined;

  return (
    <>
      {live && player === "ready" ? null : (
        <CssVideo name={name} video={video} pixels={pixels} visualStyle={visualStyle} />
      )}
      {live ? (
        <ReelBoundary onError={onError}>
          <ReelPlayer
            composition={composition}
            label={t("{name}, motion preview", { name })}
            onReady={onReady}
            onError={onError}
            onPlayer={hooks?.onPlayer}
            onFrame={hooks?.onFrame}
            compact={hooks?.compact ?? false}
          />
        </ReelBoundary>
      ) : null}
      <span className="pointer-events-none absolute inset-x-2 top-2 flex items-start justify-between gap-1.5">
        <span className="flex min-w-0 flex-wrap items-start gap-1.5">
          {standInNote ? (
            <StageChip
              wrap
              title={t(
                "A real video file, joined from pictures the test server drew: a test, not a finished video",
              )}
            >
              {standInNote}
            </StageChip>
          ) : null}
          {designed ? (
            <StageChip
              title={t(
                "The Visual Director composed this reel's motion: its caption cards, cuts, music and end card. The preview plays that design; the Remotion engine renders the same.",
              )}
            >
              {t("Designed")}
            </StageChip>
          ) : null}
          {video.assembler === "noop" ? (
            <StageChip
              wrap
              title={
                live
                  ? t(
                      "Without a video engine on the API the video goes out as its first scene's clip; this preview plays every scene as the Remotion engine renders them",
                    )
                  : t(
                      "Without ffmpeg the video goes out as its first scene's clip; the overlays are drawn here, not burned in",
                    )
              }
            >
              {firstClipLabel(video.durationSec, standIn)}
            </StageChip>
          ) : video.assembler === null ? (
            <StageChip title={t("The scenes are joined into one video once every frame is cut")}>
              {t("Assembling")}
            </StageChip>
          ) : null}
        </span>
        {video.durationSec && video.assembler !== "noop" ? (
          <VideoBadge durationSec={video.durationSec} onMedia />
        ) : null}
      </span>
    </>
  );
}

/**
 * What a video without an engine really is: the player previews every scene, but the file that goes
 * out is the first clip alone, so its length is said here and no second length competes with it.
 * On a test server that "clip" is a picture the server drew, and the label says that instead: a
 * length would describe a video that doesn't exist.
 */
export function firstClipLabel(durationSec: number | null | undefined, standIn = false): string {
  if (standIn) return t("Preview. The file is a stand-in picture, not a video");
  return durationSec
    ? t("Preview. The file is only the first {round} s", { round: Math.round(durationSec) })
    : t("Preview. The file is only the first clip");
}

/** Puts the CSS preview back when the Player's chunk or the composition fails to load. */
class ReelBoundary extends Component<
  { onError: (error: Error) => void; children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(error: Error): void {
    this.props.onError(error);
  }

  override render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}

/** The video (or its still) with the overlay of the scene playing drawn over it by CSS. */
function CssVideo({
  name,
  video,
  pixels,
  visualStyle,
}: {
  name: string;
  video: VideoStage;
  pixels: PixelSize;
  visualStyle?: VisualStyleTokens | null;
}) {
  const [seconds, setSeconds] = useState(0);
  const overlay = overlayAt(video.overlays, seconds);
  const { source } = video;

  return (
    <>
      {source.kind === "video" ? (
        <video
          src={source.url}
          poster={source.posterUrl ?? undefined}
          controls
          playsInline
          preload="metadata"
          aria-label={name}
          onTimeUpdate={(event) => setSeconds(event.currentTarget.currentTime)}
          className="absolute inset-0 size-full object-cover"
        />
      ) : source.kind === "still" ? (
        <TakeImage
          src={source.url}
          alt={
            video.assembler === null || video.assembler === "noop"
              ? t("{name}, first clip", { name })
              : t("{name}, poster", { name })
          }
          eager
        />
      ) : (
        <Shimmer label={t("{name}, rendering", { name })} />
      )}
      {overlay ? (
        <OverlayText overlay={overlay.overlay} pixels={pixels} visualStyle={visualStyle} />
      ) : null}
    </>
  );
}

function StageChip({
  title,
  wrap = false,
  className,
  children,
}: {
  title: string;
  /** A longer note that may run to a second line on a narrow stage. */
  wrap?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      title={title}
      className={cx(
        "inline-flex items-center border border-paper/15 bg-void/75 px-2 text-xs text-paper/90 backdrop-blur-sm font-medium",
        wrap
          ? "max-w-full rounded-lg py-0.5 text-start leading-tight"
          : "h-5 rounded-full whitespace-nowrap",
        className,
      )}
    >
      {children}
    </span>
  );
}

const FONT_CLASS: Readonly<Record<BrandFont, string>> = {
  SPACE_GROTESK: "font-grotesk",
  INTER: "font-sans",
  JETBRAINS_MONO: "font-mono",
  POPPINS: "font-poppins",
  TAJAWAL: "font-tajawal",
};

/** Type sizes as a share of the frame's width, near the renderer's (sized on a 1080-wide frame). */
const TEXT_SIZE: Readonly<Record<FrameOverlay["style"], string>> = {
  headline: "8.6cqw",
  body: "5.6cqw",
  caption: "3.6cqw",
};

const JUSTIFY: Readonly<Record<FrameOverlay["position"], CSSProperties["justifyContent"]>> = {
  top: "flex-start",
  center: "center",
  bottom: "flex-end",
};

function scrimGradient(overlay: FrameOverlay, colour: string): string | null {
  const alpha = SCRIM_ALPHA[overlay.scrim];
  if (alpha === 0) return null;
  const solid = hexAlpha(colour, alpha);
  const clear = hexAlpha(colour, 0);
  switch (overlay.position) {
    case "bottom":
      return `linear-gradient(to top, ${solid} 0%, ${solid} 22%, ${clear} 55%)`;
    case "top":
      return `linear-gradient(to bottom, ${solid} 0%, ${solid} 18%, ${clear} 45%)`;
    case "center":
      return `linear-gradient(to bottom, ${clear} 22%, ${solid} 40%, ${solid} 60%, ${clear} 78%)`;
  }
}

/**
 * A frame's overlay text laid over a video the assembler didn't burn it into: in the client's
 * fonts and text colour, over a scrim in its ground colour, inside the frame's safe area.
 */
export function OverlayText({
  overlay,
  pixels,
  visualStyle,
}: {
  overlay: FrameOverlay;
  pixels: PixelSize;
  visualStyle?: VisualStyleTokens | null;
}) {
  const { palette, typography } = visualStyle ?? DEFAULT_VISUAL_STYLE;
  const insets = overlayInsets(pixels);
  const scrim = scrimGradient(overlay, palette.background);
  // As the renderers do: words with Arabic in them are set in Tajawal.
  const font = brandFontForText(
    overlay.style === "headline" ? typography.display : typography.body,
    overlay.text,
  );
  return (
    <div className="pointer-events-none absolute inset-0 [container-type:size]">
      {scrim ? (
        <div aria-hidden className="absolute inset-0" style={{ background: scrim }} />
      ) : null}
      <div
        className="absolute flex flex-col"
        style={{
          top: `${insets.top * 100}%`,
          right: `${insets.right * 100}%`,
          bottom: `${insets.bottom * 100}%`,
          left: `${insets.left * 100}%`,
          justifyContent: JUSTIFY[overlay.position],
        }}
      >
        <p
          dir="auto"
          className={cx(
            "line-clamp-5 font-medium break-words text-balance",
            font === "TAJAWAL" ? "leading-[1.45]" : "leading-[1.08]",
            FONT_CLASS[font],
          )}
          style={{
            color: palette.text,
            fontSize: TEXT_SIZE[overlay.style],
            textAlign: overlay.align,
          }}
        >
          {overlay.text}
        </p>
      </div>
    </div>
  );
}
