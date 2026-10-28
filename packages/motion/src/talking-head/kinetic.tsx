import { hasArabic } from "@enmo/shared";
import { type CSSProperties, useEffect, useState } from "react";
import {
  cancelRender,
  continueRender,
  delayRender,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { AR_BLACK } from "./captions";
import { LineIcon, ramp } from "./fx";
import type { TalkingHeadCard, TalkingHeadEmphasis, TalkingHeadProps } from "./props";
import { units, withKashida } from "./typing";

/*
 * Kinetic captions in the style of a professional Arabic reel editor. Each card is one idea in one
 * or two lines (often a small line and a big one). Words type on letter by letter as they are
 * spoken, about a letter a frame: the word keeps its Arabic joining as it grows, and the newest
 * letter pops in raised and larger, then settles. A line can instead rise in whole. Key words take
 * the accent or the alert colour; kashida words stretch once typed; two of them get a line icon
 * that flies in on a curve and draws itself onto the stretch. Hand-drawn strokes (an underline, a
 * loop swoosh, a circle round the line, a strike through a word) draw themselves after the words.
 * A card leaves by sliding up and fading as the next one comes in.
 */

const FONT_PROBE = '900 40px "ENMO Tajawal Black"';
/** The word box's line height, in ems. Rows are trimmed back to their ink, so it only sets room. */
const LINE = 1.6;
/** How far a word's clip reaches past its box, so its text shadow (24 px blur) is never cut. */
const BLEED = 48;

let canvas: HTMLCanvasElement | null = null;
const widths = new Map<string, number>();
const boxes = new Map<string, { top: number; bottom: number; baseline: number }>();

function context(size: number): CanvasRenderingContext2D {
  canvas ??= document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  ctx.font = `900 ${size}px "ENMO Tajawal Black"`;
  return ctx;
}

/** Whether the caption face is loaded, so canvas metrics are its own and safe to keep. */
function faceLoaded(): boolean {
  return document.fonts.check(FONT_PROBE, "عربي Latin");
}

/** The rendered width of a string in the caption face (canvas metrics, Arabic shaping included). */
function measure(text: string, size: number): number {
  const key = `${size}|${text}`;
  const hit = widths.get(key);
  if (hit !== undefined) return hit;
  const w = context(size).measureText(text).width;
  if (faceLoaded()) widths.set(key, w);
  return w;
}

/**
 * Where a string's ink sits inside a word box of height LINE x size: its top and bottom edges and
 * the baseline (CSS centres the font's ascent + descent in the line box; canvas reports both).
 */
function inkBox(text: string, size: number): { top: number; bottom: number; baseline: number } {
  const key = `${size}|${text}`;
  const hit = boxes.get(key);
  if (hit) return hit;
  const m = context(size).measureText(text);
  const ascent = m.fontBoundingBoxAscent;
  const baseline = (LINE * size - (ascent + m.fontBoundingBoxDescent)) / 2 + ascent;
  const box = {
    top: baseline - m.actualBoundingBoxAscent,
    bottom: baseline + m.actualBoundingBoxDescent,
    baseline,
  };
  if (faceLoaded()) boxes.set(key, box);
  return box;
}

/**
 * Resolves once the caption face is really loaded. `document.fonts.load` resolves at once, with no
 * faces, when the face hasn't been added yet (loadFont adds it asynchronously); a render tab that
 * measured then laid one card out with a fallback face's metrics and jumped on every frame it drew.
 */
async function captionFace(): Promise<void> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const faces = await document.fonts.load(FONT_PROBE, "عربي Latin");
    if (faces.length > 0 && faceLoaded()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("the caption face (ENMO Tajawal Black) did not load within 10 s");
}

/** Scales an absolute path (M, C, S, L with x,y pairs only) from a 0-1 design square to pixels. */
function scalePath(d: string, sx: number, sy: number): string {
  let i = 0;
  return d.replace(/-?\d*\.?\d+/g, (n) => (Number(n) * (i++ % 2 === 0 ? sx : sy)).toFixed(1));
}

/**
 * Holds the first frame until the caption face has loaded, then drops any widths measured before
 * (each render tab runs this once; a tab that measured with a fallback face would lay words out
 * too narrow).
 */
function useFontReady(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (ready) return;
    const handle = delayRender("caption font");
    void captionFace()
      .then(() => document.fonts.ready)
      .then(() => {
        widths.clear();
        boxes.clear();
        setReady(true);
        continueRender(handle);
      })
      // Otherwise the render dies after delayRender's timeout with no word of why.
      .catch((error: unknown) => cancelRender(error));
  }, [ready]);
  return ready;
}

/**
 * What the kinetic captions need: the words, the cards, the emphasis and the palette, and the
 * frame from which no card shows (the end card's first frame). TalkingHeadReel passes its own
 * props; EnmoDesigned maps the Designer's spec onto the same shape.
 */
export type KineticCaptionsProps = Pick<
  TalkingHeadProps,
  "words" | "cards" | "emphasis" | "palette" | "captionPlate"
> & {
  /** Cards hide from this frame on. */
  until: number;
};

export function KineticCaptions(props: KineticCaptionsProps) {
  const frame = useCurrentFrame();
  const ready = useFontReady();
  if (!ready || frame >= props.until) return null;
  return (
    <>
      {props.cards.map((card, index) =>
        frame >= card.from && frame < card.to ? <Card key={index} card={card} {...props} /> : null,
      )}
    </>
  );
}

type Palette = TalkingHeadProps["palette"];

/** The palette's ink colour (#RRGGBB) at an alpha. */
function ink(palette: Palette, alpha: number): string {
  const hex = palette.ink.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
}

function Card({
  card,
  words,
  emphasis,
  palette,
  captionPlate,
}: { card: TalkingHeadCard } & Pick<
  TalkingHeadProps,
  "words" | "emphasis" | "palette" | "captionPlate"
>) {
  const frame = useCurrentFrame();
  // A card's own plate when it has one, else the reel's.
  const plate = card.plate ?? captionPlate;
  // Out fast (4 frames, ending as the next card starts) so two cards never overlap long.
  const leave = ramp(frame, card.to - 4, 4);
  // When each word starts typing: as it is spoken, but never before the word before it is done.
  let free = -Infinity;
  const plan = card.lines.map((line) => {
    if (line.anim === "rise") {
      const at = words[line.words[0]!]!.from - 2;
      return { at, starts: line.words.map(() => at), end: at + 6 };
    }
    const starts = line.words.map((w) => {
      const begin = Math.max(words[w]!.from - 1, free);
      free = begin + units(words[w]!.text).length + 1;
      return begin;
    });
    return { at: starts[0]!, starts, end: free };
  });
  return (
    <div
      dir="rtl"
      style={{
        position: "absolute",
        left: 70,
        right: 70,
        bottom: card.bottom,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: Math.round(Math.min(...card.lines.map((l) => l.size)) * 0.2),
        opacity: 1 - leave,
        transform: `translateY(${-leave * 36}px)`,
        filter: leave > 0.01 ? `blur(${leave * 6}px)` : undefined,
      }}
    >
      {plate > 0 ? (
        // A soft dark pool under the words, for light or busy footage (a shirt, a white product).
        <div
          style={{
            position: "absolute",
            inset: "-70px -80px",
            background: `radial-gradient(closest-side, ${ink(palette, plate)}, ${ink(palette, plate * 0.55)} 55%, rgba(0,0,0,0) 100%)`,
            opacity: ramp(frame, plan[0]!.at - 2, 6),
          }}
        />
      ) : null}
      {card.lines.map((line, li) => {
        const { at, starts, end } = plan[li]!;
        const rise = line.anim === "rise" ? ramp(frame, at, 6) : 1;
        const gap = line.size * 0.3;
        const lineWidth =
          line.words.reduce((sum, w) => sum + measure(words[w]!.text, line.size), 0) +
          (line.words.length - 1) * gap;
        // Trim the row to its words' ink, so the space between lines is the card's gap whatever
        // their sizes.
        const ink = inkBox(line.words.map((w) => words[w]!.text).join(" "), line.size);
        // A line with no Arabic in it reads left to right: its words sit in that order.
        const rtl = line.words.some((w) => hasArabic(words[w]!.text));
        return (
          <div
            key={li}
            dir={rtl ? "rtl" : "ltr"}
            style={{
              position: "relative",
              display: "flex",
              justifyContent: "center",
              alignItems: "flex-end",
              columnGap: gap,
              // A line carrying a flying icon needs room above it for the icon to land.
              marginTop:
                -ink.top +
                (li > 0 &&
                line.words.some((w) => emphasis.find((e) => e.word === w)?.kind === "icon")
                  ? line.size * 0.75
                  : 0),
              marginBottom: -(LINE * line.size - ink.bottom),
              opacity: rise,
              transform: `translateY(${(1 - rise) * 34}px)`,
            }}
          >
            {line.words.map((w, wi) => (
              <TypeWord
                key={w}
                text={words[w]!.text}
                spoken={words[w]!.from}
                start={starts[wi]!}
                instant={line.anim === "rise"}
                size={line.size}
                emphasis={emphasis.find((e) => e.word === w) ?? null}
                palette={palette}
              />
            ))}
            {card.deco
              .filter((d) => d.line === li)
              .map((d, di) => (
                <Stroke
                  key={di}
                  kind={d.kind}
                  at={end + 2 + d.delay}
                  width={lineWidth}
                  size={line.size}
                  color={
                    d.tone === "alert"
                      ? palette.alert
                      : d.tone === "accent"
                        ? palette.accent
                        : "#FFFFFF"
                  }
                />
              ))}
          </div>
        );
      })}
    </div>
  );
}

/** A word typing on letter by letter; key words coloured, kashida words stretching once typed. */
function TypeWord({
  text,
  spoken,
  start,
  instant,
  size,
  emphasis,
  palette,
}: {
  text: string;
  spoken: number;
  start: number;
  instant: boolean;
  size: number;
  emphasis: TalkingHeadEmphasis | null;
  palette: Palette;
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const kind = emphasis?.kind ?? null;
  const keyed = kind === "key" || kind === "stretch" || kind === "icon" || kind === "pop";
  const color = keyed
    ? emphasis?.tone === "alert"
      ? palette.alert
      : palette.accent
    : palette.text;
  const parts = units(text);
  const t = frame - start;
  const n = instant ? parts.length : Math.max(0, Math.min(parts.length, Math.floor(t) + 1));
  const typedAt = instant ? start : start + parts.length;
  const stretching = kind === "stretch" || kind === "icon";
  const count = stretching
    ? Math.round(ramp(frame, typedAt + 1, 9) * (kind === "icon" ? 6 : 4))
    : 0;
  const shownText =
    count > 0 ? withKashida(text, emphasis!.split, count) : parts.slice(0, n).join("");
  // Widths only place the newest letter's pop; the word's box is sized by the browser itself.
  const shown = n > 0 ? measure(shownText, size) : 0;
  // The newest letter's slot (in RTL it is the leftmost part of what is typed).
  const before =
    instant || count > 0 || (n === parts.length && t >= parts.length + 2)
      ? shown
      : n > 1
        ? measure(parts.slice(0, n - 1).join(""), size)
        : 0;
  const pop = Math.min(1, Math.max(0, (t - (n - 1) + 0.5) / 3));
  const land =
    keyed && frame >= spoken
      ? spring({ frame: frame - spoken, fps, config: { damping: 12, stiffness: 220 } })
      : 1;
  const textStyle: CSSProperties = {
    position: "absolute",
    right: 0,
    top: 0,
    whiteSpace: "nowrap",
    fontFamily: AR_BLACK,
    fontWeight: 900,
    fontSize: size,
    lineHeight: LINE,
    color,
    // A tight dark edge and a soft drop, so the words read on bright footage as on the curtain.
    textShadow: keyed
      ? `0 2px 3px rgba(0,0,0,0.5), 0 6px 24px rgba(0,0,0,0.55), 0 0 26px ${color}44`
      : "0 2px 3px rgba(0,0,0,0.5), 0 6px 24px rgba(0,0,0,0.55)",
  };
  const slot = Math.max(0, shown - before);
  const ltr = /[A-Za-z]/.test(text);
  const anchor: CSSProperties = ltr ? { left: 0, right: "auto", direction: "ltr" } : {};
  return (
    <span
      style={{
        position: "relative",
        display: "inline-block",
        transform: `scale(${1 + 0.08 * (1 - land)})`,
        transformOrigin: "50% 70%",
        opacity: kind === "strike" ? 1 - 0.45 * ramp(frame, typedAt + 6, 6) : 1,
      }}
    >
      {/* the finished word, invisible, holds the word's place in the line from the first frame */}
      <span
        style={{
          ...textStyle,
          ...anchor,
          position: "relative",
          visibility: "hidden",
          textShadow: "none",
        }}
      >
        {count > 0 ? shownText : text}
      </span>
      {n > 0 ? (
        <>
          {/* everything typed so far but the newest letter (leftmost in RTL, rightmost in LTR) */}
          <span
            style={{
              ...textStyle,
              ...anchor,
              // Only the typing edge is cut; the outer edges reach past the shadow, so a finished
              // word's shadow is never clipped into a visible box on smooth footage.
              clipPath: ltr
                ? `inset(-40% ${slot > 0.5 ? `${slot}px` : `-${BLEED}px`} -40% -${BLEED}px)`
                : `inset(-40% -${BLEED}px -40% ${slot > 0.5 ? `${slot}px` : `-${BLEED}px`})`,
            }}
          >
            {shownText}
          </span>
          {slot > 0.5 ? (
            <span
              style={{
                ...textStyle,
                ...anchor,
                clipPath: ltr
                  ? `inset(-40% -${BLEED}px -40% ${before}px)`
                  : `inset(-40% ${before}px -40% -${BLEED}px)`,
                opacity: Math.min(1, 0.35 + pop),
                transform: `translateY(${-(1 - pop) * size * 0.2}px) scale(${1 + 0.2 * (1 - pop)})`,
                transformOrigin: ltr ? `${before + slot / 2}px 60%` : `${slot / 2}px 60%`,
              }}
            >
              {shownText}
            </span>
          ) : null}
        </>
      ) : null}
      {kind === "icon" && emphasis!.icon ? (
        <FlyingIcon
          icon={emphasis!.icon}
          at={typedAt + 2}
          size={size}
          right={measure(text, size) * (emphasis!.split / text.length)}
          color={palette.accent}
        />
      ) : null}
      {kind === "strike" ? (
        <StrikeLine
          at={typedAt + 3}
          color={palette.alert}
          width={measure(text, size)}
          size={size}
          y={inkBox(text, size).baseline - size * 0.27}
        />
      ) : null}
    </span>
  );
}

/** A line icon that pops in below the word as a dot and flies up on a curve onto the stretch. */
function FlyingIcon({
  icon,
  at,
  size,
  right,
  color,
}: {
  icon: NonNullable<TalkingHeadEmphasis["icon"]>;
  at: number;
  size: number;
  right: number;
  color: string;
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  if (frame < at) return null;
  const fly = ramp(frame, at, 9);
  const settle =
    frame >= at + 7
      ? spring({ frame: frame - at - 7, fps, config: { damping: 9, stiffness: 200 } })
      : 0;
  // A quadratic curve from below and to the left of the word, up into its place on the stretch.
  const x0 = size * 1.2;
  const y0 = size * 1.7;
  const cx = size * 1.5;
  const cy = -size * 0.15;
  const x = (1 - fly) ** 2 * x0 + 2 * (1 - fly) * fly * cx;
  const y = (1 - fly) ** 2 * y0 + 2 * (1 - fly) * fly * cy;
  const iconSize = size * 1.05;
  const scale = (0.35 + 0.65 * fly) * (1 + 0.1 * Math.sin(Math.min(1, settle) * Math.PI));
  return (
    <span
      style={{
        position: "absolute",
        right: right - iconSize / 2,
        bottom: size * 0.95,
        width: iconSize,
        height: iconSize,
        transform: `translate(${-x}px, ${y}px) scale(${scale})`,
        filter: `drop-shadow(0 0 16px ${color}99)`,
      }}
    >
      {fly < 0.6 ? (
        <span
          style={{
            position: "absolute",
            inset: iconSize * 0.3,
            borderRadius: "50%",
            background: "#FFFFFF",
            opacity: 1 - fly / 0.6,
          }}
        />
      ) : null}
      <LineIcon
        icon={icon}
        size={iconSize}
        color={color}
        draw={ramp(frame, at + 4, 12)}
        width={2.2}
      />
    </span>
  );
}

/** A solid marker line through the middle of the word's letters, drawn right to left. */
function StrikeLine({
  at,
  color,
  width,
  size,
  y,
}: {
  at: number;
  color: string;
  width: number;
  size: number;
  y: number;
}) {
  const frame = useCurrentFrame();
  const draw = ramp(frame, at, 7);
  if (draw <= 0) return null;
  const thick = Math.max(8, size * 0.1);
  return (
    <span
      style={{
        position: "absolute",
        right: -size * 0.1,
        width: width + size * 0.2,
        top: y - thick / 2,
        height: thick,
        borderRadius: thick,
        backgroundColor: color,
        transform: `rotate(-2deg) scaleX(${draw})`,
        transformOrigin: "100% 50%",
        boxShadow: "0 2px 6px rgba(0,0,0,0.35)",
      }}
    />
  );
}

/** Hand-drawn strokes around a line, drawn right to left, the way the line reads. */
function Stroke({
  kind,
  at,
  width,
  size,
  color,
}: {
  kind: TalkingHeadCard["deco"][number]["kind"];
  at: number;
  width: number;
  size: number;
  color: string;
}) {
  const frame = useCurrentFrame();
  const draw = ramp(frame, at, kind === "swoosh" ? 14 : 9);
  if (draw <= 0) return null;
  const w = width + size * 0.4;
  // Each stroke: its pixel box, where it sits on the row, and its path in a 0-1 square.
  const spec =
    kind === "circle"
      ? {
          W: w * 1.08,
          H: size * 1.5,
          style: { left: "50%", top: "50%", transform: "translate(-50%, -50%) rotate(-3deg)" },
          d: "M0.75 0.06 C 0.95 0.12, 0.99 0.58, 0.8 0.84 C 0.6 1.03, 0.2 1.0, 0.06 0.7 C -0.04 0.42, 0.15 0.08, 0.48 0.05 C 0.64 0.03, 0.75 0.08, 0.83 0.2",
          stroke: Math.max(5, size * 0.05),
        }
      : kind === "swoosh"
        ? {
            W: Math.max(w * 0.6, size * 2.6),
            H: size * 0.5,
            style: { left: "50%", bottom: -size * 0.55, transform: "translateX(-50%)" },
            d: "M0.98 0.35 C 0.75 0.1, 0.45 0.75, 0.3 0.55 C 0.17 0.38, 0.2 0.05, 0.29 0.15 C 0.38 0.25, 0.35 0.8, 0.15 0.85 C 0.09 0.87, 0.04 0.8, 0.01 0.7",
            stroke: Math.max(4, size * 0.04),
          }
        : {
            W: w * 0.9,
            H: size * 0.24,
            style: { left: "50%", bottom: -size * 0.32, transform: "translateX(-50%)" },
            d: "M0.99 0.4 C 0.7 0.7, 0.4 0.2, 0.01 0.5",
            stroke: Math.max(5, size * 0.05),
          };
  return (
    <svg
      width={spec.W}
      height={spec.H}
      viewBox={`0 0 ${spec.W} ${spec.H}`}
      style={{ position: "absolute", overflow: "visible", ...spec.style }}
    >
      <path
        d={scalePath(spec.d, spec.W, spec.H)}
        fill="none"
        stroke={color}
        strokeWidth={spec.stroke}
        strokeLinecap="round"
        strokeLinejoin="round"
        pathLength={1}
        strokeDasharray="1 1"
        strokeDashoffset={1 - draw}
        style={{ filter: "drop-shadow(0 3px 6px rgba(0,0,0,0.4))" }}
      />
    </svg>
  );
}
