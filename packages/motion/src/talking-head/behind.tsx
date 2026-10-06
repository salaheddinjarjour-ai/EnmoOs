import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { EASE_IN_OUT, rand, ramp } from "./fx";
import { LOGO_NOTCH, LOGO_VIEWBOX, LOGO_WORDMARK } from "./logo";
import type { TalkingHeadBackdrop } from "./props";

/*
 * What sits behind the speaker, between the curtain and him (he is drawn again on top from his
 * matte): a growth chart that replaces the curtain, opening out from behind his head, and the
 * ENMO wordmark, extruded and lit, swinging in behind his head. Frames are relative to the
 * backdrop's start; both move with the camera, so they stay put in the room.
 */

/** Where the speaker's head is in the frame as shot (1080×1920, zoom 1). */
const HEAD = { x: 560, y: 590 };

export function Backdrop({ backdrop, accent }: { backdrop: TalkingHeadBackdrop; accent: string }) {
  const length = backdrop.to - backdrop.from;
  if (backdrop.kind === "growth") return <Growth length={length} accent={accent} />;
  if (backdrop.kind === "wordmark") return <Wordmark accent={accent} />;
  return <Logo length={length} accent={accent} />;
}

function Growth({ length, accent }: { length: number; accent: string }) {
  const frame = useCurrentFrame();
  const open = ramp(frame, 0, 12);
  const close = ramp(frame, length - 7, 7, EASE_IN_OUT);
  const radius = open * 1500;
  const bars = [
    { x: 70, h: 260 },
    { x: 190, h: 360 },
    { x: 310, h: 470 },
    { x: 690, h: 560 },
    { x: 810, h: 690 },
    { x: 930, h: 840 },
  ];
  const floor = 1560;
  const arrow = ramp(frame, 10, 22);
  return (
    <AbsoluteFill
      style={{
        clipPath: `circle(${radius}px at ${HEAD.x}px ${HEAD.y}px)`,
        opacity: 1 - close,
      }}
    >
      <AbsoluteFill
        style={{
          background: `radial-gradient(55% 40% at ${HEAD.x}px ${HEAD.y}px, #12452A 0%, #072415 45%, #030B07 100%)`,
        }}
      />
      {/* A floor grid running towards the camera. */}
      <AbsoluteFill style={{ perspective: 900, perspectiveOrigin: `50% 40%` }}>
        <div
          style={{
            position: "absolute",
            left: -900,
            right: -900,
            top: 1150,
            height: 1400,
            transform: "rotateX(72deg)",
            transformOrigin: "50% 0%",
            backgroundImage: `linear-gradient(${accent}55 2px, transparent 2px), linear-gradient(90deg, ${accent}40 2px, transparent 2px)`,
            backgroundSize: "120px 120px",
            backgroundPosition: `0 ${(frame * 6) % 120}px`,
            maskImage: "linear-gradient(to bottom, transparent, black 30%, black 70%, transparent)",
          }}
        />
      </AbsoluteFill>
      <svg viewBox="0 0 1080 1920" width={1080} height={1920} style={{ position: "absolute" }}>
        <defs>
          <linearGradient id="bar" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={accent} stopOpacity={0.95} />
            <stop offset="100%" stopColor={accent} stopOpacity={0.05} />
          </linearGradient>
        </defs>
        {bars.map((bar, i) => {
          const grow = ramp(frame, 4 + i * 3, 16);
          const h = bar.h * grow;
          return (
            <g key={i}>
              <rect x={bar.x} y={floor - h} width={84} height={h} rx={10} fill="url(#bar)" />
              <rect
                x={bar.x}
                y={floor - h}
                width={84}
                height={7}
                rx={3.5}
                fill="#E9FFF1"
                opacity={grow}
                style={{ filter: `drop-shadow(0 0 12px ${accent})` }}
              />
            </g>
          );
        })}
        <path
          d="M80 1380 L330 1140 L470 1220 L760 820 L1000 330"
          fill="none"
          stroke={accent}
          strokeWidth={16}
          strokeLinecap="round"
          strokeLinejoin="round"
          pathLength={1}
          strokeDasharray={1}
          strokeDashoffset={1 - arrow}
          style={{ filter: `drop-shadow(0 0 22px ${accent})` }}
        />
        <path
          d="M915 360 L1000 330 L1010 420"
          fill="none"
          stroke={accent}
          strokeWidth={16}
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={arrow > 0.97 ? 1 : 0}
          style={{ filter: `drop-shadow(0 0 22px ${accent})` }}
        />
        {Array.from({ length: 22 }, (_, i) => {
          const x = 40 + rand(i) * 1000;
          const start = rand(i + 50) * 30;
          const y = 1600 - (((frame - start) * (6 + rand(i + 9) * 8)) % 1500);
          return frame < start ? null : (
            <circle
              key={i}
              cx={x}
              cy={y}
              r={2 + rand(i + 3) * 4}
              fill={accent}
              opacity={0.25 + rand(i + 7) * 0.5}
            />
          );
        })}
      </svg>
      {/* The reveal's edge, a ring of light opening out from behind his head. */}
      <svg viewBox="0 0 1080 1920" width={1080} height={1920} style={{ position: "absolute" }}>
        <circle
          cx={HEAD.x}
          cy={HEAD.y}
          r={radius}
          fill="none"
          stroke={accent}
          strokeWidth={10}
          opacity={1 - open}
          style={{ filter: `drop-shadow(0 0 20px ${accent})` }}
        />
      </svg>
    </AbsoluteFill>
  );
}

const LOGO_WIDTH = 760;

function Logo({ length, accent }: { length: number; accent: string }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const swing = spring({ frame, fps, config: { damping: 15, stiffness: 90, mass: 0.9 } });
  const shine = interpolate(frame, [16, 40], [-0.4, 1.4], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const float = Math.sin(frame / 18) * 5;
  const depth = 9;
  void length;
  return (
    <AbsoluteFill style={{ perspective: 1600 }}>
      {/* A soft glow behind the letters. */}
      <div
        style={{
          position: "absolute",
          left: 540 - 430,
          top: 330,
          width: 860,
          height: 270,
          borderRadius: "50%",
          background: `radial-gradient(closest-side, ${accent}55, transparent)`,
          opacity: Math.min(1, swing),
          filter: "blur(20px)",
        }}
      />
      <div
        style={{
          position: "absolute",
          left: 540 - LOGO_WIDTH / 2,
          top: 384 + float,
          width: LOGO_WIDTH,
          transform: `rotateY(${(1 - swing) * -78}deg) scale(${0.82 + 0.18 * swing})`,
          transformOrigin: "50% 50%",
          opacity: Math.min(1, swing * 1.6),
        }}
      >
        <svg viewBox={LOGO_VIEWBOX} width={LOGO_WIDTH} style={{ overflow: "visible" }}>
          <defs>
            <linearGradient id="face" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="60%" stopColor="#E8ECEF" />
              <stop offset="100%" stopColor="#B9C2C9" />
            </linearGradient>
            <linearGradient id="shine" x1="0" y1="0" x2="1" y2="0.3">
              <stop offset={Math.max(0, shine - 0.12)} stopColor="#FFFFFF" stopOpacity={0} />
              <stop
                offset={Math.min(1, Math.max(0, shine))}
                stopColor="#FFFFFF"
                stopOpacity={0.9}
              />
              <stop offset={Math.min(1, shine + 0.12)} stopColor="#FFFFFF" stopOpacity={0} />
            </linearGradient>
          </defs>
          {/* The extrusion: the letters stacked back and down in a deep green. */}
          {Array.from({ length: depth }, (_, i) => depth - i).map((i) => (
            <g key={i} transform={`translate(${i * 5} ${i * 7})`}>
              <path d={LOGO_WORDMARK} fill={i > depth - 2 ? "#04150B" : "#0E3D24"} />
              <path d={LOGO_NOTCH} fill="#0E3D24" />
            </g>
          ))}
          <path d={LOGO_WORDMARK} fill="url(#face)" />
          <path d={LOGO_NOTCH} fill={accent} />
          <path d={LOGO_WORDMARK} fill="url(#shine)" />
        </svg>
      </div>
    </AbsoluteFill>
  );
}

/** The wordmark, flat and white with its green notch, settling in behind the head. */
function Wordmark({ accent }: { accent: string }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const settle = spring({ frame, fps, config: { damping: 200 }, durationInFrames: 16 });
  const width = 700;
  return (
    <AbsoluteFill>
      <svg
        viewBox={LOGO_VIEWBOX}
        width={width}
        style={{
          position: "absolute",
          left: 540 - width / 2,
          top: 392 + (1 - settle) * 24,
          opacity: settle,
          transform: `scale(${0.94 + 0.06 * settle})`,
          filter: `blur(${(1 - settle) * 8}px) drop-shadow(0 10px 26px rgba(20,8,40,0.45))`,
        }}
      >
        <path d={LOGO_WORDMARK} fill="#FFFFFF" />
        <path d={LOGO_NOTCH} fill={accent} />
      </svg>
    </AbsoluteFill>
  );
}
