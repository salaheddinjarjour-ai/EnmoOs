"use client";

import {
  DEFAULT_VISUAL_STYLE,
  PLATFORM_LABEL,
  type BrandFont,
  type FrameOverlay,
  type PixelSize,
  type PostDto,
  type VariantFrameDto,
  type VisualStyleTokens,
} from "@enmo/shared";
import { useState, type CSSProperties, type ReactNode } from "react";
import { cx } from "@/components/ui/cx";
import { isRendering, stillUrlOf } from "@/components/vault/media";
import { VideoBadge } from "@/components/vault/TakeBadges";
import { TakeImage } from "@/components/vault/TakeFrame";
import { CarouselViewer } from "./CarouselViewer";
import {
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
 * Adapter's frames, a carousel through CarouselViewer. A video variant plays its assembled video;
 * until there is one, or when the noop assembler kept only the first clip, it shows that clip (or
 * its poster) with the frame's overlay drawn by CSS inside the same safe area the renderer uses.
 * Without frames it shows the master the variant publishes from. `thumb` is the card's small cut:
 * the first frame only, decorative (its button names it).
 */

export type VariantPreviewSize = "full" | "thumb";

type PreviewPost = Pick<PostDto, "ref" | "copy" | "currentAssets">;

/** The full preview's height: the box is as wide as that height allows at its ratio. */
const STAGE_HEIGHT = "24rem";
const THUMB_HEIGHT = "3.5rem";

function boxStyle(size: PixelSize, preview: VariantPreviewSize): CSSProperties {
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
    width: `min(100%, calc(${STAGE_HEIGHT} * ${size.width} / ${size.height}))`,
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
  size = "full",
  className,
}: {
  tab: VariantTab;
  post: PreviewPost;
  visualStyle?: VisualStyleTokens | null;
  size?: VariantPreviewSize;
  className?: string;
}) {
  const scenes: SceneTiming[] | null = post.copy?.script?.scenes ?? null;
  const stage = variantStage(tab, post.currentAssets, scenes);
  if (stage.mode === "unsupported" || tab.format === null) {
    return size === "thumb" ? null : (
      <p className={cx("max-w-sm text-sm text-steel", className)}>
        {PLATFORM_LABEL[tab.platform]} can&apos;t take this kind of post, so it doesn&apos;t go out
        there.
      </p>
    );
  }
  const pixels = pixelsOf(tab.format);
  const style = boxStyle(pixels, size);
  const box = cx(BOX_CLASS[size], className);

  if (stage.mode === "frames" && stage.frames.length > 1 && size === "full") {
    return (
      <CarouselViewer
        label={`${tabName(tab)} carousel`}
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
      <StageContent tab={tab} stage={stage} pixels={pixels} visualStyle={visualStyle} size={size} />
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

function StageContent({
  tab,
  stage,
  pixels,
  visualStyle,
  size,
}: {
  tab: VariantTab;
  stage: Exclude<VariantStage, { mode: "unsupported" }>;
  pixels: PixelSize;
  visualStyle?: VisualStyleTokens | null;
  size: VariantPreviewSize;
}) {
  const full = size === "full";
  switch (stage.mode) {
    case "pending":
      return <Shimmer label={full ? `${tabName(tab)} cut, rendering` : null} />;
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
      return <VideoView tab={tab} video={stage.video} pixels={pixels} visualStyle={visualStyle} />;
    }
    case "master": {
      const still = stillUrlOf(stage.take)!;
      const alt = full ? `${tabName(tab)}, the uncut master` : "";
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
              className="absolute bottom-2 left-2"
              title="The Adapter hasn't cut this platform: it goes out from the master"
            >
              Uncut master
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
        className="absolute inset-x-0 bottom-3 text-center font-mono text-[10px] tracking-[0.16em] text-steel uppercase"
      >
        Cutting…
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
  if (isRendering(frame.status)) return <Shimmer label={labelled ? `${alt}, rendering` : null} />;
  if (frame.status !== "READY" || !frame.url) {
    return (
      <div
        role={labelled ? "img" : undefined}
        aria-label={labelled ? `${alt}, not cut` : undefined}
        className="absolute inset-0 grid place-items-center p-2 text-center"
      >
        <span
          aria-hidden
          className="font-mono text-[10px] tracking-[0.14em] text-steel/80 uppercase"
        >
          {frame.status === "FAILED" ? "Cut failed" : "No cut"}
        </span>
      </div>
    );
  }
  return <TakeImage src={frame.url} alt={alt} eager={eager} />;
}

function VideoView({
  tab,
  video,
  pixels,
  visualStyle,
}: {
  tab: VariantTab;
  video: VideoStage;
  pixels: PixelSize;
  visualStyle?: VisualStyleTokens | null;
}) {
  const [seconds, setSeconds] = useState(0);
  const overlay = overlayAt(video.overlays, seconds);
  const name = `${tabName(tab)} video`;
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
          alt={`${name}, ${video.assembler === "ffmpeg" ? "poster" : "first clip"}`}
          eager
        />
      ) : (
        <Shimmer label={`${name}, rendering`} />
      )}
      {overlay ? (
        <OverlayText overlay={overlay.overlay} pixels={pixels} visualStyle={visualStyle} />
      ) : null}
      <span className="pointer-events-none absolute inset-x-2 top-2 flex items-start justify-between gap-1.5">
        {video.assembler === "noop" ? (
          <StageChip title="Without ffmpeg the video goes out as its first scene's clip; the overlays are drawn here, not burned in">
            First clip only
          </StageChip>
        ) : video.assembler === null ? (
          <StageChip title="The scenes are joined into one video once every frame is cut">
            Assembling
          </StageChip>
        ) : (
          <span />
        )}
        {video.durationSec ? <VideoBadge durationSec={video.durationSec} onMedia /> : null}
      </span>
    </>
  );
}

function StageChip({
  title,
  className,
  children,
}: {
  title: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      title={title}
      className={cx(
        "inline-flex h-5 items-center rounded-full border border-paper/15 bg-void/75 px-2 font-mono text-[9px] tracking-[0.12em] whitespace-nowrap text-paper/90 uppercase backdrop-blur-sm",
        className,
      )}
    >
      {children}
    </span>
  );
}

const FONT_CLASS: Readonly<Record<BrandFont, string>> = {
  SPACE_GROTESK: "font-display",
  INTER: "font-sans",
  JETBRAINS_MONO: "font-mono",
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
function OverlayText({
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
  const font = overlay.style === "headline" ? typography.display : typography.body;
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
          className={cx(
            "line-clamp-5 leading-[1.08] font-medium break-words text-balance",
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
