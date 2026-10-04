import type { CSSProperties, ReactNode } from "react";
import {
  AbsoluteFill,
  Easing,
  Img,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import type { TalkingHeadCutaway } from "./props";

/*
 * The full-screen moments between the speaker's shots: each a small motion-graphics scene drawn
 * over a still (the Visual Director's Higgsfield render) or on the brand's ground, in the brand's
 * Arabic face and accent. Frames are relative to the cutaway's start; `length` is its duration.
 */

const AR = '"ENMO Tajawal", Tajawal, sans-serif';
const EASE = Easing.bezier(0.22, 1, 0.36, 1);
const ramp = (frame: number, start: number, length: number) =>
  interpolate(frame, [start, start + length], [0, 1], {
    easing: EASE,
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

interface SceneProps {
  cutaway: TalkingHeadCutaway;
  accent: string;
  text: string;
}

export function Cutaway({ cutaway, accent, text }: SceneProps) {
  const frame = useCurrentFrame();
  const length = cutaway.to - cutaway.from;
  // In: slides in from the side, sharpening; out: grows and fades.
  const enter = ramp(frame, 0, 8);
  const leave = ramp(frame, length - 7, 7);
  const style: CSSProperties = {
    opacity: enter * (1 - leave),
    transform: `translateX(${(1 - enter) * 180}px) scale(${1 + leave * 0.12})`,
    filter: `blur(${(1 - enter) * 14 + leave * 10}px)`,
    backgroundColor: "#0A0710",
  };
  return (
    <AbsoluteFill style={style}>
      {cutaway.image ? <Backplate src={cutaway.image} length={length} /> : null}
      <AbsoluteFill
        style={{
          background:
            "linear-gradient(to bottom, rgba(10,7,16,0.55), rgba(10,7,16,0.05) 35%, rgba(10,7,16,0.15) 70%, rgba(10,7,16,0.7))",
        }}
      />
      {cutaway.title ? <Title text={cutaway.title} accent={accent} color={text} /> : null}
      {cutaway.kind === "likes" ? <Likes accent={accent} length={length} /> : null}
      {cutaway.kind === "designs" ? (
        <Designs length={length} stampAt={cutaway.markAt ?? Math.round(length * 0.55)} />
      ) : null}
      {cutaway.kind === "funnel" ? <Funnel accent={accent} length={length} /> : null}
      {cutaway.kind === "growth" ? <Growth accent={accent} length={length} /> : null}
      {cutaway.kind === "method" ? <Method accent={accent} length={length} /> : null}
      {cutaway.kind === "mascot" ? null : null}
    </AbsoluteFill>
  );
}

/** The still, slowly pushing in and drifting up: a camera move on a frozen frame. */
function Backplate({ src, length }: { src: string; length: number }) {
  const frame = useCurrentFrame();
  const t = frame / Math.max(1, length);
  return (
    <AbsoluteFill style={{ transform: `scale(${1.08 + t * 0.1}) translateY(${-t * 30}px)` }}>
      <Img src={staticFile(src)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
    </AbsoluteFill>
  );
}

function Title({ text, accent, color }: { text: string; accent: string; color: string }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame: frame - 3, fps, config: { damping: 12, stiffness: 160 } });
  return (
    <div
      style={{
        position: "absolute",
        top: 230,
        left: 70,
        right: 130,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 16,
      }}
    >
      <div
        dir="rtl"
        style={{
          fontFamily: AR,
          fontWeight: 700,
          fontSize: 86,
          lineHeight: 1.3,
          color,
          textAlign: "center",
          transform: `scale(${0.7 + 0.3 * Math.min(1, pop)})`,
          opacity: Math.min(1, pop),
          textShadow: "0 6px 30px rgba(0,0,0,0.5)",
        }}
      >
        {text}
      </div>
      <div
        style={{
          height: 8,
          width: 160 * ramp(frame, 6, 14),
          borderRadius: 4,
          backgroundColor: accent,
        }}
      />
    </div>
  );
}

function Glass({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <div
      style={{
        background: "rgba(16,12,24,0.62)",
        border: "1.5px solid rgba(255,255,255,0.22)",
        borderRadius: 36,
        backdropFilter: "blur(18px)",
        boxShadow: "0 24px 60px rgba(0,0,0,0.4)",
        ...style,
      }}
    >
      {children}
    </div>
  );
}

function count(frame: number, start: number, length: number, to: number): string {
  const v = Math.round(to * ramp(frame, start, length));
  return v >= 1000 ? `${(v / 1000).toFixed(1)}K` : String(v);
}

const HEART =
  "M12 20s-7.5-4.6-7.5-10.2A4.1 4.1 0 0 1 12 7.4a4.1 4.1 0 0 1 7.5 2.4C19.5 15.4 12 20 12 20Z";
const EYE =
  "M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12Z M12 9a3 3 0 1 0 0 6 3 3 0 1 0 0-6Z";
const COIN =
  "M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18Z M12 7v10 M15 9.5c0-1.4-1.3-2-3-2s-3 .6-3 2 1.3 1.8 3 2.2 3 .8 3 2.3-1.3 2-3 2-3-.6-3-2";

function Icon({ d, size, color }: { d: string; size: number; color: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none">
      {d.split(" M").map((part, i) => (
        <path
          key={i}
          d={i === 0 ? part : `M${part}`}
          stroke={color}
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}

/** Likes and views race up; results stay at zero. */
function Likes({ accent, length }: { accent: string; length: number }) {
  const frame = useCurrentFrame();
  const row = (label: string, d: string, value: string, color: string, at: number) => (
    <div
      dir="rtl"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 26,
        opacity: ramp(frame, at, 6),
        transform: `translateY(${(1 - ramp(frame, at, 8)) * 30}px)`,
      }}
    >
      <Icon d={d} size={84} color={color} />
      <div style={{ fontFamily: AR, fontWeight: 700, fontSize: 52, color: "#fff", width: 300 }}>
        {label}
      </div>
      <div
        style={{
          fontFamily: '"ENMO Poppins", Poppins, sans-serif',
          fontWeight: 600,
          fontSize: 76,
          color,
          direction: "ltr",
          minWidth: 260,
          textAlign: "left",
        }}
      >
        {value}
      </div>
    </div>
  );
  return (
    <div
      style={{
        position: "absolute",
        top: 540,
        left: 0,
        right: 0,
        display: "flex",
        justifyContent: "center",
      }}
    >
      <Glass style={{ padding: "44px 56px", display: "flex", flexDirection: "column", gap: 30 }}>
        {row("اللايكات", HEART, count(frame, 4, length - 16, 24800), "#FF6B9A", 2)}
        {row("المشاهدات", EYE, count(frame, 8, length - 16, 186000), "#FFFFFF", 6)}
        <div style={{ height: 1.5, background: "rgba(255,255,255,0.2)" }} />
        {row("النتائج", COIN, "0", accent, 14)}
      </Glass>
    </div>
  );
}

/** Eye-catching designs, then the stamp: they don't sell. */
function Designs({ length, stampAt }: { length: number; stampAt: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const stamp = spring({ frame: frame - stampAt, fps, config: { damping: 10, stiffness: 200 } });
  void length;
  return (
    <div
      style={{
        position: "absolute",
        top: 1010,
        left: 0,
        right: 0,
        display: "flex",
        justifyContent: "center",
      }}
    >
      <div
        dir="rtl"
        style={{
          fontFamily: AR,
          fontWeight: 700,
          fontSize: 72,
          color: "#FF5A6E",
          border: "6px solid #FF5A6E",
          borderRadius: 24,
          padding: "10px 40px",
          opacity: frame >= stampAt ? Math.min(1, stamp) : 0,
          transform: `rotate(-8deg) scale(${2 - Math.min(1, stamp)})`,
          background: "rgba(10,7,16,0.55)",
        }}
      >
        ما بتبيع
      </div>
    </div>
  );
}

/** Views pour into a funnel; a couple of coins drip out. */
function Funnel({ accent, length }: { accent: string; length: number }) {
  const frame = useCurrentFrame();
  const drops = Array.from({ length: 14 }, (_, i) => i);
  return (
    <AbsoluteFill>
      <svg
        viewBox="0 0 1080 1920"
        width={1080}
        height={1920}
        style={{ position: "absolute", inset: 0 }}
      >
        <path
          d="M290 640 H790 L600 960 V1140 H480 V960 Z"
          fill="rgba(255,255,255,0.08)"
          stroke="rgba(255,255,255,0.55)"
          strokeWidth={5}
          strokeLinejoin="round"
        />
        {drops.map((i) => {
          const start = i * 2.2;
          const t = ramp(frame, start, 18);
          const x = 330 + ((i * 97) % 420);
          const y = 400 + t * 420;
          const fade = 1 - ramp(frame, start + 14, 6);
          return (
            <g
              key={i}
              transform={`translate(${x + (540 - x) * t * 0.7} ${y}) scale(2.1)`}
              opacity={t > 0 ? fade : 0}
            >
              <path
                d={EYE.split(" M")[0]}
                fill="none"
                stroke="#fff"
                strokeWidth={1.6}
                transform="translate(-12 -12)"
              />
            </g>
          );
        })}
        {[0, 1].map((i) => {
          const start = length * 0.45 + i * 10;
          const t = ramp(frame, start, 14);
          return (
            <g
              key={i}
              transform={`translate(${540 + (i ? 26 : -26)} ${1130 + t * 200}) scale(2.6)`}
              opacity={t > 0 ? 1 : 0}
            >
              <circle cx={0} cy={0} r={10} fill={accent} />
            </g>
          );
        })}
      </svg>
      <div
        dir="rtl"
        style={{
          position: "absolute",
          top: 1350,
          left: 0,
          right: 0,
          textAlign: "center",
          fontFamily: AR,
          fontWeight: 700,
          fontSize: 54,
          color: accent,
          opacity: ramp(frame, length * 0.5, 8),
        }}
      >
        أرباح قليلة
      </div>
    </AbsoluteFill>
  );
}

/** The bars of the still rise with a glow line drawn over them. */
function Growth({ accent, length }: { accent: string; length: number }) {
  const frame = useCurrentFrame();
  const draw = ramp(frame, 4, length - 12);
  return (
    <svg
      viewBox="0 0 1080 1920"
      width={1080}
      height={1920}
      style={{ position: "absolute", inset: 0 }}
    >
      <path
        d="M330 1330 L480 1180 L620 1240 L930 820"
        fill="none"
        stroke={accent}
        strokeWidth={14}
        strokeLinecap="round"
        strokeLinejoin="round"
        pathLength={1}
        strokeDasharray={1}
        strokeDashoffset={1 - draw}
        style={{ filter: `drop-shadow(0 0 18px ${accent})` }}
      />
      <path
        d="M860 820 H930 V890"
        fill="none"
        stroke={accent}
        strokeWidth={14}
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={draw > 0.95 ? 1 : 0}
      />
    </svg>
  );
}

const METHOD = ["استراتيجية", "تصميم", "تنفيذ", "قياس", "تحسين"];

/** ENMO's method: five steps join into one ring, which becomes the mark. */
function Method({ accent, length }: { accent: string; length: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const cx = 580,
    cy = 860,
    r = 270;
  // Timed to the cutaway's length: the steps, then the ring, then the mark.
  const ring = ramp(frame, length * 0.3, length * 0.4);
  const mark = spring({
    frame: frame - Math.round(length * 0.72),
    fps,
    config: { damping: 200 },
    durationInFrames: 12,
  });
  return (
    <AbsoluteFill>
      <svg
        viewBox="0 0 1080 1920"
        width={1080}
        height={1920}
        style={{ position: "absolute", inset: 0 }}
      >
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill="none"
          stroke={accent}
          strokeWidth={10}
          pathLength={1}
          strokeDasharray={1}
          strokeDashoffset={1 - ring}
          transform={`rotate(-90 ${cx} ${cy})`}
          style={{ filter: `drop-shadow(0 0 16px ${accent})` }}
        />
      </svg>
      {METHOD.map((step, i) => {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / METHOD.length;
        const at = 1 + i * Math.max(2, Math.round(length * 0.05));
        const show = ramp(frame, at, 8);
        return (
          <div
            key={step}
            dir="rtl"
            style={{
              position: "absolute",
              left: cx + r * Math.cos(a) - 130,
              top: cy + r * Math.sin(a) - 40,
              width: 260,
              textAlign: "center",
              opacity: show * (1 - mark),
              transform: `scale(${0.6 + 0.4 * show})`,
            }}
          >
            <span
              style={{
                fontFamily: AR,
                fontWeight: 700,
                fontSize: 46,
                color: "#fff",
                background: "rgba(16,12,24,0.75)",
                border: `2px solid ${accent}`,
                borderRadius: 999,
                padding: "8px 26px",
              }}
            >
              {step}
            </span>
          </div>
        );
      })}
      <Img
        src={staticFile("enmo-icon-white.svg")}
        style={{
          position: "absolute",
          left: cx - 170,
          top: cy - 170,
          width: 340,
          opacity: mark,
          transform: `scale(${0.6 + 0.4 * mark})`,
        }}
      />
    </AbsoluteFill>
  );
}
