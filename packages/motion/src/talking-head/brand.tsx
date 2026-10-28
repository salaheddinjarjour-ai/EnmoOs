import type { CSSProperties, ReactNode } from "react";
import {
  AbsoluteFill,
  Img,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { AR_BLACK } from "./captions";
import { LineIcon, ramp } from "./fx";
import type { TalkingHeadCutaway, TalkingHeadProps } from "./props";

/*
 * Scenes drawn from data, for a client brand rather than for ENMO's own story: spec counters
 * (stats), a stack of product cards (cards) and a cloud of option chips (chips), all on the
 * client's primary colour; and a light end card that carries the client's full-colour logo.
 * Frames are relative to the scene's start, and the bottom of the frame stays clear for captions.
 */

const NUM = '"ENMO Poppins", Poppins, sans-serif';

type Palette = TalkingHeadProps["palette"];
type SceneData = NonNullable<TalkingHeadCutaway["data"]>;

export function primaryOf(palette: Palette): string {
  return palette.primary ?? "#0A3E9E";
}

/**
 * The client's ground: its primary colour, deepened at the edges, with faint sheet layers. A
 * still (a staticFile name) or a `backplate` node (a take loaded from a URL) shows through it,
 * dimmed.
 */
function Ground({
  palette,
  image,
  backplate,
  length,
}: {
  palette: Palette;
  image: string | null;
  backplate?: ReactNode;
  length: number;
}) {
  const frame = useCurrentFrame();
  const primary = primaryOf(palette);
  const t = frame / Math.max(1, length);
  return (
    <AbsoluteFill style={{ backgroundColor: primary }}>
      {image || backplate ? (
        <AbsoluteFill
          style={{
            transform: `scale(${1.08 + t * 0.08}) translateY(${-t * 30}px)`,
            opacity: 0.55,
          }}
        >
          {image ? (
            <Img
              src={staticFile(image)}
              style={{ width: "100%", height: "100%", objectFit: "cover" }}
            />
          ) : (
            backplate
          )}
        </AbsoluteFill>
      ) : null}
      <AbsoluteFill
        style={{
          background: `radial-gradient(120% 70% at 50% 30%, ${primary}55 0%, ${primary}CC 55%, #020A1F 100%)`,
        }}
      />
      <svg
        viewBox="0 0 1080 1920"
        width={1080}
        height={1920}
        style={{ position: "absolute", opacity: 0.16 }}
      >
        {Array.from({ length: 7 }, (_, i) => (
          <path
            key={i}
            d={`M -100 ${1500 - i * 26 - t * 40} L 1180 ${1180 - i * 26 - t * 40}`}
            stroke="#FFFFFF"
            strokeWidth={2}
            fill="none"
          />
        ))}
      </svg>
    </AbsoluteFill>
  );
}

function Pill({
  children,
  color,
  size = 44,
}: {
  children: ReactNode;
  color: string;
  size?: number;
}) {
  return (
    <div
      dir="rtl"
      style={{
        fontFamily: AR_BLACK,
        fontWeight: 900,
        fontSize: size,
        color: "#fff",
        backgroundColor: color,
        borderRadius: 999,
        padding: "10px 34px 16px",
        boxShadow: `0 10px 30px ${color}66`,
      }}
    >
      {children}
    </div>
  );
}

function Panel({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <div
      style={{
        background: "linear-gradient(160deg, rgba(255,255,255,0.16), rgba(255,255,255,0.05))",
        border: "2px solid rgba(255,255,255,0.22)",
        borderRadius: 40,
        boxShadow: "0 30px 70px rgba(0,0,0,0.35), inset 0 1px 0 rgba(255,255,255,0.25)",
        ...style,
      }}
    >
      {children}
    </div>
  );
}

export function BrandScene({
  cutaway,
  palette,
  backplate,
}: {
  cutaway: TalkingHeadCutaway;
  palette: Palette;
  /** The take behind the scene, loaded by the caller (EnmoDesigned's scenes come as URLs). */
  backplate?: ReactNode;
}) {
  const length = cutaway.to - cutaway.from;
  const data: SceneData = cutaway.data ?? { title: null, items: [], swatches: [], highlight: null };
  return (
    <AbsoluteFill>
      <Ground palette={palette} image={cutaway.image} backplate={backplate} length={length} />
      {cutaway.kind === "stats" ? <Stats data={data} palette={palette} /> : null}
      {cutaway.kind === "cards" ? <Cards data={data} palette={palette} /> : null}
      {cutaway.kind === "chips" ? <Chips data={data} palette={palette} /> : null}
      {cutaway.kind === "rolls" ? <Rolls data={data} palette={palette} /> : null}
    </AbsoluteFill>
  );
}

/** How a roll of film is shaded in each colour: body gradient (left to right) and its top face. */
function rollShade(color: string): { body: string; top: string; edge: string } {
  if (color === "clear") {
    return {
      body: "linear-gradient(90deg, rgba(225,236,250,0.55) 0%, rgba(255,255,255,0.95) 22%, rgba(214,228,246,0.6) 48%, rgba(255,255,255,0.85) 70%, rgba(190,208,232,0.55) 100%)",
      top: "rgba(238,245,255,0.9)",
      edge: "rgba(255,255,255,0.9)",
    };
  }
  if (color === "#FFFFFF" || color.toLowerCase() === "white") {
    return {
      body: "linear-gradient(90deg, #D9DEE7 0%, #FFFFFF 24%, #EEF1F6 52%, #FFFFFF 72%, #C9D0DC 100%)",
      top: "#F4F6FA",
      edge: "#FFFFFF",
    };
  }
  return {
    body: `linear-gradient(90deg, ${color} 0%, color-mix(in srgb, ${color} 70%, white) 24%, ${color} 55%, color-mix(in srgb, ${color} 82%, white) 74%, color-mix(in srgb, ${color} 75%, black) 100%)`,
    top: `color-mix(in srgb, ${color} 85%, white)`,
    edge: `color-mix(in srgb, ${color} 60%, white)`,
  };
}

/**
 * Rolls of film standing side by side, rising in turn from short to tall, each with its size tag
 * on a dotted leader above it (as in a product post), on the client's ground.
 */
function Rolls({ data, palette }: { data: SceneData; palette: Palette }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const n = Math.max(1, data.items.length);
  const gap = 34;
  const width = Math.min(210, (940 - gap * (n - 1)) / n);
  // Title below the platforms' top overlay; the floor above the caption zone at the bottom.
  const floor = 1380;
  const maxHeight = 640;
  const ellipse = width * 0.24;
  return (
    <AbsoluteFill>
      <Title text={data.title} palette={palette} top={330} size={56} />
      {/* The floor's soft shadow. */}
      <div
        style={{
          position: "absolute",
          left: 90,
          right: 90,
          top: floor - 10,
          height: 60,
          borderRadius: "50%",
          background: "radial-gradient(closest-side, rgba(0,0,0,0.45), rgba(0,0,0,0))",
        }}
      />
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: 0,
          height: floor,
          display: "flex",
          flexDirection: "row",
          justifyContent: "center",
          alignItems: "flex-end",
          gap,
        }}
      >
        {data.items.map((item, i) => {
          const s = spring({
            frame: frame - 6 - i * 6,
            fps,
            config: { damping: 13, stiffness: 140 },
          });
          const tag = ramp(frame, 16 + i * 6, 10);
          const height = maxHeight * Math.min(1, Math.max(0.2, item.to ?? 1));
          const shade = rollShade(data.swatches[i] ?? "clear");
          const core = width * 0.3;
          return (
            <div
              key={i}
              style={{
                width,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                transform: `translateY(${(1 - s) * 260}px)`,
                opacity: Math.min(1, s * 1.4),
              }}
            >
              <div
                style={{
                  fontFamily: NUM,
                  fontWeight: 600,
                  fontSize: 46,
                  color: "#fff",
                  whiteSpace: "nowrap",
                  direction: "ltr",
                  opacity: tag,
                  transform: `translateY(${(1 - tag) * 16}px)`,
                }}
              >
                {item.label}
              </div>
              <div
                style={{
                  height: 70,
                  borderLeft: "4px dotted rgba(255,255,255,0.85)",
                  marginTop: 8,
                  marginBottom: 6,
                  opacity: tag,
                }}
              />
              <div style={{ position: "relative", width, height: height + ellipse }}>
                {/* Body. */}
                <div
                  style={{
                    position: "absolute",
                    top: ellipse / 2,
                    left: 0,
                    width,
                    height,
                    background: shade.body,
                    borderRadius: `0 0 ${width / 2}px ${width / 2}px / 0 0 ${ellipse / 2}px ${ellipse / 2}px`,
                    boxShadow: "0 24px 50px rgba(0,0,0,0.35)",
                  }}
                />
                {/* Top face with the cardboard core. */}
                <div
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width,
                    height: ellipse,
                    borderRadius: "50%",
                    background: shade.top,
                    border: `2px solid ${shade.edge}`,
                    boxSizing: "border-box",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <div
                    style={{
                      width: core,
                      height: core * (ellipse / width),
                      borderRadius: "50%",
                      background: "radial-gradient(circle, #6B4A2B 0%, #A8794B 55%, #C99A68 100%)",
                    }}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
}

function Title({
  text,
  palette,
  top = 190,
  size,
}: {
  text: string | null;
  palette: Palette;
  /** Below the platforms' top overlay (about 14% of the frame) when the scene has the room. */
  top?: number;
  size?: number;
}) {
  const frame = useCurrentFrame();
  if (!text) return null;
  const k = ramp(frame, 0, 10);
  return (
    <div
      style={{
        position: "absolute",
        top,
        left: 0,
        right: 0,
        display: "flex",
        justifyContent: "center",
        opacity: k,
        transform: `translateY(${(1 - k) * -30}px)`,
      }}
    >
      <Pill color={palette.accent} size={size}>
        {text}
      </Pill>
    </div>
  );
}

/** Counters: each row slides in from the right and its range counts up; then the swatches pop. */
function Stats({ data, palette }: { data: SceneData; palette: Palette }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const rowAt = (i: number) => 6 + i * 14;
  const swatchAt = rowAt(data.items.length) + 4;
  return (
    <AbsoluteFill>
      <Title text={data.title} palette={palette} />
      <div
        style={{
          position: "absolute",
          top: 340,
          left: 70,
          right: 70,
          display: "flex",
          flexDirection: "column",
          gap: 34,
        }}
      >
        {data.items.map((item, i) => {
          const k = ramp(frame, rowAt(i), 12);
          const c = ramp(frame, rowAt(i) + 2, 22);
          const lo = Math.round((item.from ?? 0) * c);
          const hi = Math.round((item.to ?? 0) * c);
          return (
            <Panel
              key={i}
              style={{
                padding: "30px 44px 34px",
                opacity: k,
                transform: `translateX(${(1 - k) * 120}px)`,
              }}
            >
              <div
                dir="rtl"
                style={{
                  fontFamily: AR_BLACK,
                  fontWeight: 900,
                  fontSize: 54,
                  color: "#fff",
                  opacity: 0.92,
                }}
              >
                {item.label}
              </div>
              <div
                dir="rtl"
                style={{ display: "flex", alignItems: "baseline", gap: 22, marginTop: 4 }}
              >
                <span
                  style={{
                    fontFamily: NUM,
                    fontWeight: 600,
                    fontSize: 132,
                    lineHeight: 1.1,
                    color: palette.accent,
                    direction: "ltr",
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {item.from !== null && item.to !== null ? `${lo}–${hi}` : item.value}
                </span>
                <span
                  style={{ fontFamily: AR_BLACK, fontWeight: 900, fontSize: 56, color: "#fff" }}
                >
                  {item.unit}
                </span>
              </div>
            </Panel>
          );
        })}
        {data.swatches.length > 0 ? (
          <div
            dir="rtl"
            style={{ display: "flex", gap: 22, justifyContent: "center", marginTop: 18 }}
          >
            {data.swatches.map((color, i) => {
              const s = spring({
                frame: frame - swatchAt - i * 3,
                fps,
                config: { damping: 11, stiffness: 170 },
              });
              const custom = color === "custom";
              return (
                <div
                  key={i}
                  style={{
                    width: 92,
                    height: 92,
                    borderRadius: 46,
                    transform: `scale(${s})`,
                    background: custom
                      ? `conic-gradient(${palette.accent}, #FFD23F, #2FBF71, #2F80ED, #9B51E0, ${palette.accent})`
                      : color === "clear"
                        ? "linear-gradient(135deg, rgba(255,255,255,0.55), rgba(255,255,255,0.08))"
                        : color,
                    border: "4px solid rgba(255,255,255,0.85)",
                    boxShadow: "0 10px 24px rgba(0,0,0,0.35)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontFamily: NUM,
                    fontWeight: 600,
                    fontSize: 54,
                    color: "#fff",
                  }}
                >
                  {custom ? "+" : null}
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    </AbsoluteFill>
  );
}

/** A stack of cards, one per item, landing in turn; an item with layers draws its cross-section. */
function Cards({ data, palette }: { data: SceneData; palette: Palette }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <AbsoluteFill>
      <Title text={data.title} palette={palette} />
      <div
        style={{
          position: "absolute",
          top: data.title ? 330 : 230,
          left: 64,
          right: 64,
          display: "flex",
          flexDirection: "column",
          gap: 26,
        }}
      >
        {data.items.map((item, i) => {
          const at = 4 + i * 12;
          const s = spring({ frame: frame - at, fps, config: { damping: 15, stiffness: 150 } });
          const lit = data.highlight === null || data.highlight === i;
          return (
            <Panel
              key={i}
              style={{
                padding: "26px 40px 30px",
                display: "flex",
                alignItems: "center",
                gap: 34,
                opacity: Math.min(1, s * 1.4) * (lit ? 1 : 0.55),
                transform: `translateY(${(1 - s) * 60}px) scale(${0.94 + 0.06 * s})`,
                borderColor: lit && data.highlight !== null ? palette.accent : undefined,
              }}
            >
              <div style={{ flex: 1 }} dir="rtl">
                <div
                  style={{
                    fontFamily: NUM,
                    fontWeight: 600,
                    fontSize: 84,
                    lineHeight: 1.05,
                    color: palette.accent,
                    direction: "ltr",
                    textAlign: "right",
                  }}
                >
                  {item.label}
                </div>
                {item.body ? (
                  <div
                    style={{
                      fontFamily: AR_BLACK,
                      fontWeight: 900,
                      fontSize: 50,
                      lineHeight: 1.45,
                      color: "#fff",
                      marginTop: 6,
                    }}
                  >
                    {item.body}
                  </div>
                ) : null}
              </div>
              {item.layers ? <Layers layers={item.layers} at={at + 8} palette={palette} /> : null}
            </Panel>
          );
        })}
      </div>
    </AbsoluteFill>
  );
}

/** A sheet's cross-section: its layers slide together, the middle one in the accent. */
function Layers({ layers, at, palette }: { layers: string[]; at: number; palette: Palette }) {
  const frame = useCurrentFrame();
  return (
    <div style={{ width: 250, display: "flex", flexDirection: "column", gap: 8 }}>
      {layers.map((name, i) => {
        const k = ramp(frame, at + i * 5, 12);
        const middle = i === Math.floor(layers.length / 2);
        return (
          <div
            key={i}
            style={{
              height: middle ? 58 : 42,
              borderRadius: 10,
              background: middle
                ? `linear-gradient(90deg, ${palette.accent}, ${palette.accent}CC)`
                : "linear-gradient(90deg, rgba(255,255,255,0.75), rgba(255,255,255,0.35))",
              transform: `translateX(${(1 - k) * (i % 2 ? -160 : 160)}px)`,
              opacity: k,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontFamily: NUM,
              fontWeight: 600,
              fontSize: 28,
              color: middle ? "#fff" : primaryOf(palette),
            }}
          >
            {name}
          </div>
        );
      })}
    </div>
  );
}

/** Option chips popping in, wrapping right to left; the highlighted one in the accent. */
function Chips({ data, palette }: { data: SceneData; palette: Palette }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <AbsoluteFill>
      <Title text={data.title} palette={palette} />
      <div
        dir="rtl"
        style={{
          position: "absolute",
          top: 360,
          left: 60,
          right: 60,
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          gap: 26,
        }}
      >
        {data.items.map((item, i) => {
          const s = spring({
            frame: frame - 6 - i * 5,
            fps,
            config: { damping: 12, stiffness: 160 },
          });
          const lit = data.highlight === i;
          return (
            <div
              key={i}
              style={{
                fontFamily: AR_BLACK,
                fontWeight: 900,
                fontSize: 56,
                color: "#fff",
                padding: "18px 40px 26px",
                borderRadius: 999,
                border: `3px solid ${lit ? palette.accent : "rgba(255,255,255,0.7)"}`,
                backgroundColor: lit ? palette.accent : "rgba(255,255,255,0.08)",
                transform: `scale(${s})`,
                boxShadow: lit ? `0 12px 34px ${palette.accent}88` : undefined,
              }}
            >
              {item.label}
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
}

/**
 * The light end card for a client brand: white ground with faint sheet layers, the client's
 * full-colour logo landing, then the call to action in the primary colour and the contact in the
 * accent.
 */
export function LightEndCard({ props, dissolve }: { props: TalkingHeadProps; dissolve: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { endCard, palette } = props;
  const local = frame - endCard.from;
  const primary = primaryOf(palette);
  const logo = spring({ frame: local - 3, fps, config: { damping: 14, stiffness: 120 } });
  const text = ramp(local, 14, 12);
  const rule = ramp(local, 18, 16);
  const contact = ramp(local, 24, 12);
  const sweep = interpolate(local, [0, 90], [0, 60], { extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ opacity: dissolve }}>
      <AbsoluteFill
        style={{
          background: "radial-gradient(110% 70% at 50% 35%, #FFFFFF 0%, #F2F5FB 60%, #DCE4F3 100%)",
        }}
      />
      <svg viewBox="0 0 1080 1920" width={1080} height={1920} style={{ position: "absolute" }}>
        {Array.from({ length: 9 }, (_, i) => (
          <path
            key={i}
            d={`M -100 ${1830 - i * 22 - sweep} L 1180 ${1560 - i * 22 - sweep}`}
            stroke={i === 4 ? palette.accent : primary}
            strokeOpacity={i === 4 ? 0.5 : 0.08}
            strokeWidth={i === 4 ? 4 : 3}
            fill="none"
          />
        ))}
      </svg>
      <AbsoluteFill
        style={{ alignItems: "center", justifyContent: "center", gap: 40, paddingBottom: 120 }}
      >
        {endCard.logo ? (
          <Img
            src={staticFile(endCard.logo)}
            style={{
              width: 640,
              // The logo comes on white; multiply drops its ground into the card's.
              mixBlendMode: "multiply",
              opacity: Math.min(1, logo * 1.3),
              transform: `translateY(${(1 - logo) * 50}px) scale(${0.88 + 0.12 * logo})`,
            }}
          />
        ) : null}
        <div
          style={{ height: 8, width: 260 * rule, borderRadius: 4, backgroundColor: palette.accent }}
        />
        <div
          dir="rtl"
          style={{
            textAlign: "center",
            opacity: text,
            transform: `translateY(${(1 - text) * 18}px)`,
          }}
        >
          <div
            style={{
              fontFamily: AR_BLACK,
              fontWeight: 900,
              fontSize: 66,
              color: primary,
              lineHeight: 1.45,
            }}
          >
            {endCard.cta}
          </div>
          <div
            style={{
              fontFamily: AR_BLACK,
              fontWeight: 900,
              fontSize: 56,
              color: "#5A4038",
              lineHeight: 1.5,
            }}
          >
            {endCard.line}
          </div>
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 20,
            opacity: contact,
            transform: `translateY(${(1 - contact) * 14}px)`,
            backgroundColor: primary,
            borderRadius: 999,
            padding: "16px 44px 18px 36px",
            boxShadow: `0 16px 40px ${primary}55`,
          }}
        >
          <LineIcon icon="phone" size={60} color="#FFFFFF" width={2.4} />
          <div
            style={{
              fontFamily: NUM,
              fontWeight: 600,
              fontSize: 54,
              color: "#FFFFFF",
              direction: "ltr",
            }}
          >
            {endCard.url}
          </div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}
