import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from "remotion";
import type { TalkingHeadIcon } from "./props";

/*
 * The reel's shared motion language: one ease for arrivals, the zoom-blur punch every cut is
 * dressed in, light leaks over the cuts, and the few line icons the captions carry.
 */

export const EASE_OUT = Easing.bezier(0.22, 1, 0.36, 1);
export const EASE_IN_OUT = Easing.bezier(0.45, 0, 0.55, 1);

/** 0 → 1 over [start, start + length], eased out and clamped. */
export function ramp(frame: number, start: number, length: number, easing = EASE_OUT): number {
  return interpolate(frame, [start, start + length], [0, 1], {
    easing,
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
}

export interface Punch {
  scale: number;
  blur: number;
  bright: number;
}

const OUT_FRAMES = 5;
const IN_FRAMES = 8;

/**
 * The zoom-blur punch around a cut at `at`: the outgoing shot rushes in and smears for 5 frames,
 * the incoming one lands from a blurred, pushed-in frame over 8. `side` limits it to one half
 * (a full-screen scene only plays the half that is its own).
 */
export function punchAt(frame: number, at: number, side: "both" | "in" | "out" = "both"): Punch {
  const d = frame - at;
  if (d < 0 && d >= -OUT_FRAMES && side !== "in") {
    const p = (d + OUT_FRAMES + 1) / (OUT_FRAMES + 1);
    const e = p * p;
    return { scale: 1 + 0.32 * e, blur: 22 * e, bright: 1 + 0.35 * e };
  }
  if (d >= 0 && d < IN_FRAMES && side !== "out") {
    const q = 1 - d / IN_FRAMES;
    const e = q * q * q;
    return { scale: 1 + 0.22 * e, blur: 18 * e, bright: 1 + 0.45 * e };
  }
  return { scale: 1, blur: 0, bright: 1 };
}

export function combinePunches(punches: Punch[]): Punch {
  return punches.reduce(
    (acc, p) => ({
      scale: acc.scale * p.scale,
      blur: Math.max(acc.blur, p.blur),
      bright: Math.max(acc.bright, p.bright),
    }),
    { scale: 1, blur: 0, bright: 1 },
  );
}

const LEAKS: { colors: [string, string, string]; from: [number, number]; to: [number, number] }[] =
  [
    { colors: ["#FFB25C", "#FF5FA2", "#51D07D"], from: [-20, 110], to: [120, -10] },
    { colors: ["#51D07D", "#B38CFF", "#FFE08A"], from: [120, 100], to: [-20, 0] },
    { colors: ["#FF8A3D", "#FFD36E", "#9B6BFF"], from: [50, -20], to: [50, 120] },
    { colors: ["#B38CFF", "#51D07D", "#FF7AB6"], from: [-10, -10], to: [110, 110] },
  ];

/**
 * A light leak over a cut: warm and brand-coloured glows sweeping across the frame in screen
 * blend, swelling over the cut and fading in about half a second. `seed` picks its shape.
 */
export function LightLeak({ at, seed }: { at: number; seed: number }) {
  const frame = useCurrentFrame();
  const d = frame - at;
  if (d < -6 || d > 16) return null;
  const leak = LEAKS[seed % LEAKS.length]!;
  const t = (d + 6) / 22;
  const strength = interpolate(d, [-6, 0, 4, 16], [0, 0.95, 0.8, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const x = leak.from[0] + (leak.to[0] - leak.from[0]) * t;
  const y = leak.from[1] + (leak.to[1] - leak.from[1]) * t;
  return (
    <AbsoluteFill style={{ mixBlendMode: "screen", opacity: strength, pointerEvents: "none" }}>
      <AbsoluteFill
        style={{
          background: [
            `radial-gradient(60% 38% at ${x}% ${y}%, ${leak.colors[0]}EE, transparent 70%)`,
            `radial-gradient(45% 30% at ${100 - x * 0.6}% ${y * 0.8 + 15}%, ${leak.colors[1]}AA, transparent 70%)`,
            `radial-gradient(70% 22% at ${x * 0.5 + 25}% ${100 - y * 0.7}%, ${leak.colors[2]}88, transparent 75%)`,
          ].join(","),
          filter: "blur(30px)",
        }}
      />
      <AbsoluteFill
        style={{
          backgroundColor: "#FFFFFF",
          opacity: interpolate(d, [-2, 0, 3], [0, 0.55, 0], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          }),
        }}
      />
    </AbsoluteFill>
  );
}

/** 24×24 line icons, drawn on with pathLength. */
export const ICONS: Record<TalkingHeadIcon, string[]> = {
  clock: [
    "M12 4.5a8 8 0 1 0 0 16 8 8 0 1 0 0-16Z",
    "M12 8.5V12.5l2.6 1.6",
    "M5 4.2 3.2 6",
    "M19 4.2 20.8 6",
  ],
  phone: [
    "M6.6 3.5h2.6l1.4 3.8-1.9 1.3a10.5 10.5 0 0 0 6.7 6.7l1.3-1.9 3.8 1.4v2.6a2 2 0 0 1-2.2 2C10.6 19 5 13.4 4.6 5.7a2 2 0 0 1 2-2.2Z",
    "M14.5 4.5a5 5 0 0 1 5 5",
    "M14.5 7.5a2 2 0 0 1 2 2",
  ],
  heart: [
    "M12 20s-7.5-4.6-7.5-10.2A4.1 4.1 0 0 1 12 7.4a4.1 4.1 0 0 1 7.5 2.4C19.5 15.4 12 20 12 20Z",
  ],
  eye: [
    "M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12Z",
    "M12 9a3 3 0 1 0 0 6 3 3 0 1 0 0-6Z",
  ],
  coin: [
    "M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18Z",
    "M12 7v10",
    "M15 9.5c0-1.4-1.3-2-3-2s-3 .6-3 2 1.3 1.8 3 2.2 3 .8 3 2.3-1.3 2-3 2-3-.6-3-2",
  ],
};

export function LineIcon({
  icon,
  size,
  color,
  draw = 1,
  width = 1.8,
}: {
  icon: TalkingHeadIcon;
  size: number;
  color: string;
  draw?: number;
  width?: number;
}) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" style={{ overflow: "visible" }}>
      {ICONS[icon].map((d, index) => (
        <path
          key={index}
          d={d}
          pathLength={1}
          stroke={color}
          strokeWidth={width}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray={1}
          strokeDashoffset={1 - draw}
        />
      ))}
    </svg>
  );
}

/** Deterministic pseudo-random numbers for particles (same frame, same picture). */
export function rand(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}
