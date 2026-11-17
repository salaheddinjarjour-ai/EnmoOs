import { keepNumbersTogether, type FrameOverlay, type FrameOverlayPosition } from "@enmo/shared";
import type { CSSProperties } from "react";
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from "remotion";
import { ENMO_EASE, REEL_SCRIM_OPACITY, reelSafeArea } from "./constants";
import { brandFontStack, BRAND_FONT_FACES } from "./fonts";
import { overlayType } from "./layout";
import type { ReelFonts, ReelPalette } from "./props";

/*
 * A scene's words, set inside the 9:16 safe zone in the brand's fonts and text colour, over a
 * gradient scrim in its ground colour (a soft shadow instead when the overlay has none, as the
 * ffmpeg overlays do). How they arrive depends on the style, always on ENMO's ease and never with
 * a spring: a headline slides up into place as it fades in, body text fades in, and a caption
 * comes in word by word.
 */

const ease = Easing.bezier(...ENMO_EASE);

/** Frames after the scene starts before its words begin to arrive (the crossfade is under way). */
const ENTER_DELAY = 3;
const HEADLINE_FRAMES = 16;
/** How far a headline travels into place, in pixels of the 1920-tall reel. */
const HEADLINE_RISE = 56;
const BODY_FRAMES = 14;
const WORD_FRAMES = 10;
const WORD_RISE = 14;
/** A word follows the one before it this many frames later, at most... */
const WORD_STAGGER_MAX = 4;
/** ...and the last word starts within this share of the scene. */
const WORD_REVEAL_SHARE = 0.5;
const SCRIM_FRAMES = 10;

const JUSTIFY: Readonly<Record<FrameOverlayPosition, CSSProperties["justifyContent"]>> = {
  top: "flex-start",
  center: "center",
  bottom: "flex-end",
};

function progress(frame: number, start: number, length: number): number {
  return interpolate(frame, [start, start + length], [0, 1], {
    easing: ease,
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
}

/** "#0A0B0C" at `alpha` as a CSS colour. */
function rgba(hex: string, alpha: number): string {
  const [r, g, b] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** The scrim's gradient for where the words sit (the web preview's CSS scrim, as a layer). */
export function scrimGradient(position: FrameOverlayPosition, colour: string, alpha: number) {
  const solid = rgba(colour, alpha);
  const clear = rgba(colour, 0);
  switch (position) {
    case "bottom":
      return `linear-gradient(to top, ${solid} 0%, ${solid} 22%, ${clear} 55%)`;
    case "top":
      return `linear-gradient(to bottom, ${solid} 0%, ${solid} 18%, ${clear} 45%)`;
    case "center":
      return `linear-gradient(to bottom, ${clear} 22%, ${solid} 40%, ${solid} 60%, ${clear} 78%)`;
  }
}

/** Frames between one caption word and the next, so the last starts within the scene's first half. */
export function wordStagger(words: number, sceneFrames: number): number {
  if (words <= 1) return 0;
  const room = Math.floor((sceneFrames * WORD_REVEAL_SHARE) / (words - 1));
  return Math.max(1, Math.min(WORD_STAGGER_MAX, room));
}

export function SceneOverlay({
  overlay,
  palette,
  fonts,
  sceneFrames,
}: {
  overlay: FrameOverlay;
  palette: ReelPalette;
  fonts: ReelFonts;
  /** The scene's own length, which a caption's reveal fits into. */
  sceneFrames: number;
}) {
  const frame = useCurrentFrame();
  const type = overlayType(overlay, fonts);
  const safe = reelSafeArea();
  const scrimAlpha = REEL_SCRIM_OPACITY[overlay.scrim];
  const text = keepNumbersTogether(overlay.text);

  let textStyle: CSSProperties = {};
  let words: string[] | null = null;
  switch (overlay.style) {
    case "headline": {
      const p = progress(frame, ENTER_DELAY, HEADLINE_FRAMES);
      textStyle = { opacity: p, transform: `translateY(${(1 - p) * HEADLINE_RISE}px)` };
      break;
    }
    case "body":
      textStyle = { opacity: progress(frame, ENTER_DELAY, BODY_FRAMES) };
      break;
    case "caption":
      // Plain spaces only: a number's no-break spaces keep it one word.
      words = text.split(/[ \t\r\n]+/).filter(Boolean);
      break;
  }
  const stagger = words ? wordStagger(words.length, sceneFrames) : 0;

  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      {scrimAlpha > 0 ? (
        <AbsoluteFill
          style={{
            background: scrimGradient(overlay.position, palette.background, scrimAlpha),
            opacity: progress(frame, 0, SCRIM_FRAMES),
          }}
        />
      ) : null}
      <div
        style={{
          position: "absolute",
          left: safe.left,
          top: safe.top,
          width: safe.width,
          height: safe.height,
          display: "flex",
          flexDirection: "column",
          justifyContent: JUSTIFY[overlay.position],
        }}
      >
        <p
          dir="auto"
          style={{
            margin: 0,
            fontFamily: brandFontStack(type.font),
            fontWeight: BRAND_FONT_FACES[type.font].weight,
            fontSize: type.fontSize,
            lineHeight: type.lineHeight,
            letterSpacing: overlay.style === "headline" ? "-0.02em" : "-0.005em",
            color: palette.text,
            textAlign: overlay.align,
            textWrap: "balance",
            overflowWrap: "anywhere",
            textShadow: scrimAlpha > 0 ? undefined : "0 2px 14px rgba(0, 0, 0, 0.6)",
            ...textStyle,
          }}
        >
          {words
            ? words.map((word, index) => {
                const p = progress(frame, ENTER_DELAY + index * stagger, WORD_FRAMES);
                return (
                  <span key={index}>
                    {index > 0 ? " " : null}
                    <span
                      style={{
                        display: "inline-block",
                        opacity: p,
                        transform: `translateY(${(1 - p) * WORD_RISE}px)`,
                      }}
                    >
                      {word}
                    </span>
                  </span>
                );
              })
            : text}
        </p>
      </div>
    </AbsoluteFill>
  );
}
