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
import { BrandScene } from "./brand";
import { AR_BLACK } from "./captions";
import { combinePunches, LineIcon, punchAt, rand, ramp } from "./fx";
import type { TalkingHeadCutaway, TalkingHeadProps } from "./props";

/*
 * The full-screen scenes the edit cuts to while the speaker keeps talking (his captions carry on
 * over them): each lands and leaves with the same zoom-blur punch as the cuts, over a still from
 * the Visual Director (a Higgsfield render) or on the brand's dark ground. Frames are relative to
 * the scene's start; the bottom of the frame is kept clear for the captions.
 */

const NUM = '"ENMO Poppins", Poppins, sans-serif';
const GROUND = "#0B0614";

type Palette = TalkingHeadProps["palette"];

export function Cutaway({ cutaway, palette }: { cutaway: TalkingHeadCutaway; palette: Palette }) {
  const frame = useCurrentFrame();
  const length = cutaway.to - cutaway.from;
  const punch = combinePunches([punchAt(frame, 0, "in"), punchAt(frame, length, "out")]);
  return (
    <AbsoluteFill
      style={{
        backgroundColor: GROUND,
        transform: `scale(${punch.scale})`,
        filter: punch.blur > 0.1 ? `blur(${punch.blur}px) brightness(${punch.bright})` : undefined,
      }}
    >
      {cutaway.image && !["stats", "cards", "chips", "rolls"].includes(cutaway.kind) ? (
        <Backplate src={cutaway.image} length={length} dim={0.62} />
      ) : null}
      {cutaway.kind === "likes" ? (
        <Likes length={length} palette={palette} markAt={cutaway.markAt} />
      ) : null}
      {cutaway.kind === "designs" ? (
        <Designs palette={palette} stampAt={cutaway.markAt ?? Math.round(length * 0.6)} />
      ) : null}
      {cutaway.kind === "funnel" ? (
        <Funnel length={length} palette={palette} markAt={cutaway.markAt} />
      ) : null}
      {cutaway.kind === "method" ? <Method length={length} palette={palette} /> : null}
      {cutaway.kind === "stats" ||
      cutaway.kind === "cards" ||
      cutaway.kind === "chips" ||
      cutaway.kind === "rolls" ? (
        <BrandScene cutaway={cutaway} palette={palette} />
      ) : null}
      {/* Shade at the bottom, under the captions. */}
      <AbsoluteFill
        style={{
          background:
            "linear-gradient(to bottom, rgba(11,6,20,0) 58%, rgba(11,6,20,0.55) 78%, rgba(11,6,20,0.8) 100%)",
        }}
      />
    </AbsoluteFill>
  );
}

/** The still, slowly pushing in and drifting: a camera move on a frozen frame. */
function Backplate({ src, length, dim }: { src: string; length: number; dim: number }) {
  const frame = useCurrentFrame();
  const t = frame / Math.max(1, length);
  return (
    <AbsoluteFill
      style={{
        transform: `scale(${1.06 + t * 0.12}) translateY(${-t * 36}px) rotate(${t * 1.2}deg)`,
        filter: `brightness(${dim}) saturate(1.1)`,
      }}
    >
      <Img src={staticFile(src)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
    </AbsoluteFill>
  );
}

function Glass({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <div
      style={{
        background: "linear-gradient(160deg, rgba(36,24,52,0.78), rgba(14,9,22,0.78))",
        border: "2px solid rgba(255,255,255,0.18)",
        borderRadius: 44,
        boxShadow: "0 30px 80px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.15)",
        backdropFilter: "blur(20px)",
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

/**
 * Likes and views race up while hearts float past; results stay at zero, and pulse red. The rows
 * can stand in for the caption: the results row comes in as the word is spoken (markAt).
 */
function Likes({
  length,
  palette,
  markAt,
}: {
  length: number;
  palette: Palette;
  markAt: number | null;
}) {
  const frame = useCurrentFrame();
  const mark = markAt ?? Math.round(length * 0.65);
  const pulse = frame >= mark ? Math.max(0, 1 - (frame - mark) / 14) : 0;
  const row = (
    label: string,
    icon: "heart" | "eye" | "coin",
    value: string,
    color: string,
    at: number,
    extra?: CSSProperties,
  ) => (
    <div
      dir="rtl"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 30,
        opacity: ramp(frame, at, 6),
        transform: `translateX(${(1 - ramp(frame, at, 10)) * -60}px)`,
        ...extra,
      }}
    >
      <LineIcon icon={icon} size={92} color={color} width={2.2} />
      <div
        style={{ fontFamily: AR_BLACK, fontWeight: 900, fontSize: 62, color: "#fff", width: 330 }}
      >
        {label}
      </div>
      <div
        style={{
          fontFamily: NUM,
          fontWeight: 600,
          fontSize: 96,
          color,
          direction: "ltr",
          minWidth: 270,
          textAlign: "left",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {value}
      </div>
    </div>
  );
  return (
    <AbsoluteFill>
      <Hearts />
      <div
        style={{
          position: "absolute",
          top: 470,
          left: 0,
          right: 0,
          display: "flex",
          justifyContent: "center",
        }}
      >
        <Glass style={{ padding: "52px 64px", display: "flex", flexDirection: "column", gap: 34 }}>
          {row("اللايكات", "heart", count(frame, 3, Math.max(1, length - 18), 24800), "#FF5FA2", 1)}
          {row("المشاهدات", "eye", count(frame, 6, Math.max(1, length - 18), 186000), "#FFFFFF", 4)}
          <div style={{ height: 2, background: "rgba(255,255,255,0.18)" }} />
          {row("النتائج", "coin", "0", palette.alert, Math.max(10, mark - 3), {
            transform: `translateX(${Math.sin(pulse * 18) * pulse * 14}px)`,
            filter: pulse > 0 ? `drop-shadow(0 0 ${30 * pulse}px ${palette.alert})` : undefined,
          })}
        </Glass>
      </div>
    </AbsoluteFill>
  );
}

const HEART =
  "M12 20s-7.5-4.6-7.5-10.2A4.1 4.1 0 0 1 12 7.4a4.1 4.1 0 0 1 7.5 2.4C19.5 15.4 12 20 12 20Z";

function Hearts() {
  const frame = useCurrentFrame();
  return (
    <svg viewBox="0 0 1080 1920" width={1080} height={1920} style={{ position: "absolute" }}>
      {Array.from({ length: 16 }, (_, i) => {
        const start = rand(i) * 30;
        if (frame < start) return null;
        const t = (frame - start) / (36 + rand(i + 4) * 24);
        if (t > 1) return null;
        const x = 60 + rand(i + 11) * 960 + Math.sin(t * 6 + i) * 30;
        const y = 1500 - t * 1300;
        const s = 1.6 + rand(i + 2) * 2.6;
        return (
          <path
            key={i}
            d={HEART}
            transform={`translate(${x} ${y}) scale(${s}) translate(-12 -12)`}
            fill="#FF5FA2"
            opacity={(1 - t) * 0.85}
            style={{ filter: "drop-shadow(0 0 8px #FF5FA2)" }}
          />
        );
      })}
    </svg>
  );
}

/** Eye-catching designs, then the stamp slams down: they don't sell. */
function Designs({ palette, stampAt }: { palette: Palette; stampAt: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  if (frame < stampAt) return null;
  const slam = spring({ frame: frame - stampAt, fps, config: { damping: 9, stiffness: 260 } });
  const flash = Math.max(0, 1 - (frame - stampAt) / 8);
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ boxShadow: `inset 0 0 ${260 * flash}px ${palette.alert}` }} />
      <svg viewBox="0 0 1080 1920" width={1080} height={1920} style={{ position: "absolute" }}>
        {Array.from({ length: 14 }, (_, i) => {
          const a = (i / 14) * Math.PI * 2 + rand(i) * 0.4;
          const d = ramp(frame, stampAt, 14) * (160 + rand(i + 3) * 220);
          return (
            <circle
              key={i}
              cx={540 + Math.cos(a) * (300 + d)}
              cy={960 + Math.sin(a) * (110 + d * 0.6)}
              r={4 + rand(i + 8) * 6}
              fill="#F2E9F7"
              opacity={0.8 * (1 - ramp(frame, stampAt + 4, 12))}
            />
          );
        })}
      </svg>
      <div
        style={{
          position: "absolute",
          top: 860,
          left: 0,
          right: 0,
          display: "flex",
          justifyContent: "center",
        }}
      >
        <div
          dir="rtl"
          style={{
            fontFamily: AR_BLACK,
            fontWeight: 900,
            fontSize: 120,
            lineHeight: 1.35,
            color: palette.alert,
            border: `12px solid ${palette.alert}`,
            borderRadius: 34,
            padding: "6px 56px 0",
            background: "rgba(11,6,20,0.72)",
            transform: `rotate(-9deg) scale(${2.6 - 1.6 * Math.min(1.08, slam)})`,
            opacity: Math.min(1, slam * 2),
            boxShadow: `0 20px 60px rgba(0,0,0,0.6), 0 0 40px ${palette.alert}55`,
          }}
        >
          ما بتبيع
        </div>
      </div>
    </AbsoluteFill>
  );
}

const EYE = "M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12Z";

/** Views pour into a glass funnel; only a couple of coins drop out of it. */
function Funnel({
  length,
  palette,
  markAt,
}: {
  length: number;
  palette: Palette;
  markAt: number | null;
}) {
  const frame = useCurrentFrame();
  const first = markAt ?? Math.round(length * 0.6);
  const coins = [first, first + 10];
  const label = ramp(frame, coins[0]! + 6, 8);
  return (
    <AbsoluteFill>
      <AbsoluteFill
        style={{
          background:
            "radial-gradient(60% 40% at 50% 36%, rgba(124,77,255,0.55), transparent 72%), radial-gradient(45% 28% at 50% 64%, rgba(81,208,125,0.22), transparent 70%)",
        }}
      />
      <svg viewBox="0 0 1080 1920" width={1080} height={1920} style={{ position: "absolute" }}>
        <defs>
          <linearGradient id="glass" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#ffffff" stopOpacity={0.08} />
            <stop offset="35%" stopColor="#ffffff" stopOpacity={0.34} />
            <stop offset="65%" stopColor="#ffffff" stopOpacity={0.1} />
            <stop offset="100%" stopColor="#ffffff" stopOpacity={0.26} />
          </linearGradient>
        </defs>
        {Array.from({ length: 64 }, (_, i) => {
          const start = ((i * 0.95) % (length * 0.8)) - 6;
          const t = ramp(frame, start, 22);
          if (t <= 0 || t >= 1) return null;
          const x0 = 120 + rand(i) * 840;
          const x = x0 + (540 - x0) * t * t;
          const y = 120 + t * 700;
          const s = (3 + rand(i + 5) * 1.6) * (1 - t * 0.75);
          const heart = i % 3 === 0;
          return (
            <path
              key={i}
              d={heart ? HEART : EYE}
              transform={`translate(${x} ${y}) scale(${s}) translate(-12 -12)`}
              fill={heart ? "#FF5FA2" : "none"}
              stroke={heart ? "none" : "#fff"}
              strokeWidth={1.7}
              opacity={1 - t * 0.5}
            />
          );
        })}
        <g
          transform="translate(540 760) scale(1.3) translate(-540 -760)"
          style={{ filter: "drop-shadow(0 0 30px rgba(179,140,255,0.45))" }}
        >
          <ellipse
            cx={540}
            cy={560}
            rx={300}
            ry={56}
            fill="rgba(255,255,255,0.1)"
            stroke="rgba(255,255,255,0.85)"
            strokeWidth={5}
          />
          <path
            d="M240 560 Q 300 620 470 850 L470 1010 Q 540 1030 610 1010 L610 850 Q 780 620 840 560 Q 540 660 240 560 Z"
            fill="url(#glass)"
            stroke="rgba(255,255,255,0.85)"
            strokeWidth={5}
            strokeLinejoin="round"
          />
        </g>
        {coins.map((at, i) => {
          const t = ramp(frame, at, 12);
          if (t <= 0) return null;
          const bounce =
            frame - at > 12
              ? Math.abs(Math.sin((frame - at - 12) / 3)) *
                10 *
                Math.max(0, 1 - (frame - at - 12) / 12)
              : 0;
          return (
            <g key={i} transform={`translate(${540 + (i ? 46 : -46)} ${1085 + t * 110 - bounce})`}>
              <circle
                r={38}
                fill={palette.accent}
                style={{ filter: `drop-shadow(0 0 18px ${palette.accent})` }}
              />
              <circle r={26} fill="none" stroke="#0B3A1F" strokeWidth={5} />
            </g>
          );
        })}
      </svg>
      <div
        dir="rtl"
        style={{
          position: "absolute",
          top: 1232,
          left: 0,
          right: 0,
          textAlign: "center",
          fontFamily: AR_BLACK,
          fontWeight: 900,
          fontSize: 58,
          color: palette.alert,
          opacity: label,
          transform: `translateY(${(1 - label) * 16}px)`,
        }}
      >
        أرباح قليلة
      </div>
    </AbsoluteFill>
  );
}

const METHOD = ["استراتيجية", "تصميم", "تنفيذ", "قياس", "تحسين"];

/** ENMO's method: five steps join into one ring, which closes into the ENMO mark. */
function Method({ length, palette }: { length: number; palette: Palette }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const cx = 540;
  const cy = 820;
  const r = 300;
  const ring = ramp(frame, 4, 18);
  const markAt = length - 17;
  const gather = ramp(frame, markAt - 6, 8);
  const mark = spring({ frame: frame - markAt, fps, config: { damping: 12, stiffness: 160 } });
  const burst = frame >= markAt ? ramp(frame, markAt, 12) : 0;
  return (
    <AbsoluteFill>
      <AbsoluteFill
        style={{
          background: `radial-gradient(45% 30% at 50% 43%, ${palette.accent}33, transparent 70%)`,
          opacity: 0.6 + 0.4 * Math.max(0, 1 - frame / 10),
        }}
      />
      <svg viewBox="0 0 1080 1920" width={1080} height={1920} style={{ position: "absolute" }}>
        <circle
          cx={cx}
          cy={cy}
          r={r * (1 - gather * 0.75)}
          fill="none"
          stroke={palette.accent}
          strokeWidth={10}
          pathLength={1}
          strokeDasharray={1}
          strokeDashoffset={1 - ring}
          transform={`rotate(-90 ${cx} ${cy})`}
          opacity={1 - gather}
          style={{ filter: `drop-shadow(0 0 18px ${palette.accent})` }}
        />
        <circle
          cx={cx}
          cy={cy}
          r={120 + burst * 520}
          fill="none"
          stroke={palette.accent}
          strokeWidth={8}
          opacity={burst > 0 ? 1 - burst : 0}
        />
      </svg>
      {METHOD.map((step, i) => {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / METHOD.length;
        const show = ramp(frame, i * 2, 7);
        const pull = 1 - gather;
        return (
          <div
            key={step}
            dir="rtl"
            style={{
              position: "absolute",
              left: cx + r * pull * Math.cos(a) - 170,
              top: cy + r * pull * Math.sin(a) - 48,
              width: 340,
              display: "flex",
              justifyContent: "center",
              opacity: show * (1 - gather),
              transform: `scale(${(0.5 + 0.5 * show) * (1 - gather * 0.6)})`,
            }}
          >
            <span
              style={{
                fontFamily: AR_BLACK,
                fontWeight: 900,
                fontSize: 50,
                lineHeight: 1.5,
                color: "#fff",
                background: "rgba(14,9,22,0.85)",
                border: `3px solid ${palette.accent}`,
                borderRadius: 999,
                padding: "4px 30px 0",
                boxShadow: `0 0 26px ${palette.accent}55`,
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
          left: cx - 160,
          top: cy - 160,
          width: 320,
          opacity: frame >= markAt ? Math.min(1, mark) : 0,
          transform: `scale(${0.4 + 0.6 * mark})`,
          filter: `drop-shadow(0 0 30px ${palette.accent})`,
        }}
      />
      <AbsoluteFill
        style={{
          background: `radial-gradient(40% 25% at 50% 43%, #E9FFF1, ${palette.accent}88 45%, transparent 75%)`,
          opacity: interpolate(frame - markAt, [0, 1, 7], [0, 0.85, 0], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          }),
        }}
      />
    </AbsoluteFill>
  );
}
