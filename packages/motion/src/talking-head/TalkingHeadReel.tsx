import { loadFont } from "@remotion/fonts";
import type { CSSProperties } from "react";
import {
  AbsoluteFill,
  Audio,
  Easing,
  Img,
  interpolate,
  OffthreadVideo,
  Sequence,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { Cutaway } from "./cutaways";
import type { TalkingHeadBeat, TalkingHeadIcon, TalkingHeadProps } from "./props";

/*
 * A talking-head reel from the client's own footage: the edit plays full frame with its sound,
 * each take framed a little closer or wider than the last so the cuts don't jump; over it, per
 * beat, a two- or three-word headline at the top, the key words as glass chips and a line icon in
 * a glass capsule that draws itself on; word-by-word captions at the bottom (the brand's Arabic
 * face, the spoken word in the accent colour); a thin progress line; and an end card with the
 * logo and the call to action. Everything sits inside the 9:16 safe area.
 */

void loadFont({
  family: "ENMO Tajawal Medium",
  url: staticFile("Tajawal-Medium.ttf"),
  weight: "500",
  format: "truetype",
});

const AR_BOLD = '"ENMO Tajawal", Tajawal, sans-serif';
const AR_MEDIUM = '"ENMO Tajawal Medium", "ENMO Tajawal", Tajawal, sans-serif';
const EASE = Easing.bezier(0.22, 1, 0.36, 1);

function progress(frame: number, start: number, length: number): number {
  return interpolate(frame, [start, start + length], [0, 1], {
    easing: EASE,
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
}

/** 24×24 line icons, drawn on with pathLength. */
const ICONS: Record<TalkingHeadIcon, string[]> = {
  trap: ["M12 3 22 20H2Z", "M12 9.5v4.5", "M12 17h.01"],
  likes: [
    "M12 20s-7.5-4.6-7.5-10.2A4.1 4.1 0 0 1 12 7.4a4.1 4.1 0 0 1 7.5 2.4C19.5 15.4 12 20 12 20Z",
  ],
  time: ["M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18Z", "M12 7.5V12l3 2"],
  eye: [
    "M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12Z",
    "M12 9a3 3 0 1 0 0 6 3 3 0 1 0 0-6Z",
  ],
  reach: ["M4.5 13a7.5 7.5 0 0 1 15 0", "M8 13a4 4 0 0 1 8 0", "M12 13v7"],
  coins: [
    "M4 7c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3Z",
    "M4 7v5c0 1.7 3.6 3 8 3s8-1.3 8-3V7",
    "M4 12v5c0 1.7 3.6 3 8 3s8-1.3 8-3v-5",
  ],
  growth: [
    "M3 20h18",
    "M6 16v-3",
    "M11 16V9.5",
    "M16 16V6",
    "M13.5 6H16v2.5",
    "M5 11l5-4.5 3 2.5 3-2.5",
  ],
  puzzle: [
    "M6 3.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5Z",
    "M18 3.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5Z",
    "M12 15.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5Z",
    "M8.5 6h7",
    "M7.2 8.2l3.6 7.5",
    "M16.8 8.2l-3.6 7.5",
  ],
  spark: ["M12 2.5l2.7 6.3 6.8.6-5.2 4.5 1.6 6.6L12 17l-5.9 3.5 1.6-6.6-5.2-4.5 6.8-.6Z"],
  partner: [
    "M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
    "M16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
    "M2.5 20c0-3 2.5-5 5.5-5s5.5 2 5.5 5",
    "M10.5 20c0-3 2.5-5 5.5-5s5.5 2 5.5 5",
  ],
};

/** How far the speaker has shrunk into the corner card (0 full frame, 1 card), around cutaways. */
function cardProgress(frame: number, cutaways: TalkingHeadProps["cutaways"]): number {
  let p = 0;
  for (const c of cutaways) {
    // Back-to-back cutaways keep the card where it is between them.
    const joinedBefore = cutaways.some((other) => Math.abs(other.to - c.from) <= 2);
    const joinedAfter = cutaways.some((other) => Math.abs(other.from - c.to) <= 2);
    const inP = joinedBefore ? (frame >= c.from ? 1 : 0) : progress(frame, c.from, 8);
    const outP = joinedAfter ? (frame >= c.to ? 1 : 0) : progress(frame, c.to - 8, 8);
    p = Math.max(p, Math.min(inP, 1 - outP));
  }
  return p;
}

/** The speaker's zoom and drift at this frame, from the camera moves (and the cut's framing). */
function camera(frame: number, props: TalkingHeadProps): { zoom: number; x: number } {
  const move = props.moves.find((m) => m.from <= frame && frame < m.to);
  if (move) {
    const t = interpolate(frame, [move.from, move.to], [0, 1], {
      easing: Easing.bezier(0.45, 0, 0.55, 1),
    });
    return { zoom: move.zoomFrom + (move.zoomTo - move.zoomFrom) * t, x: move.drift * (t - 0.5) };
  }
  const cut =
    [...props.cuts].reverse().find((candidate) => candidate.from <= frame) ?? props.cuts[0];
  return { zoom: cut?.zoom ?? 1, x: 0 };
}

function shakeAt(frame: number, shakes: number[]): number {
  let x = 0;
  for (const at of shakes) {
    const d = frame - at;
    if (d >= 0 && d < 10) x += Math.sin(d * 2.4) * 14 * (1 - d / 10);
  }
  return x;
}

export function TalkingHeadReel(props: TalkingHeadProps) {
  const frame = useCurrentFrame();
  const ending = frame >= props.endCard.from;
  const card = cardProgress(frame, props.cutaways);
  const cam = camera(frame, props);
  const shake = shakeAt(frame, props.shakes);
  // The corner card: 24% of the frame, bottom left, above the captions.
  // The corner card: 20% of the frame, bottom left, beside the captions (which make room).
  const scale = 1 - card * 0.8;
  const tx = card * 60;
  const ty = card * 1040;
  return (
    <AbsoluteFill style={{ backgroundColor: props.palette.ink }}>
      {props.cutaways.map((cutaway, index) => (
        <Sequence
          key={index}
          from={cutaway.from}
          durationInFrames={cutaway.to - cutaway.from}
          layout="none"
        >
          <Cutaway cutaway={cutaway} accent={props.palette.accent} text={props.palette.text} />
        </Sequence>
      ))}
      <AbsoluteFill
        style={{
          transformOrigin: "0 0",
          transform: `translate(${tx + shake}px, ${ty}px) scale(${scale})`,
          borderRadius: card * 110,
          overflow: "hidden",
          border:
            card > 0.02 ? `${6 / Math.max(scale, 0.2)}px solid ${props.palette.accent}` : "none",
          boxShadow: card > 0.02 ? "0 30px 80px rgba(0,0,0,0.6)" : "none",
        }}
      >
        <AbsoluteFill
          style={{
            transform: `translateX(${cam.x}px) scale(${cam.zoom})`,
            transformOrigin: "50% 32%",
          }}
        >
          <OffthreadVideo src={staticFile(props.video)} style={{ width: "100%", height: "100%" }} />
        </AbsoluteFill>
        {/* Shade under the headline and the captions, so white type reads on any frame. */}
        <AbsoluteFill
          style={{
            opacity: 1 - card,
            background:
              "linear-gradient(to bottom, rgba(0,0,0,0.42) 0%, rgba(0,0,0,0) 22%, rgba(0,0,0,0) 62%, rgba(0,0,0,0.5) 100%)",
          }}
        />
      </AbsoluteFill>
      <ProgressLine total={props.durationInFrames} accent={props.palette.accent} />
      <AbsoluteFill style={{ opacity: 1 - card }}>
        {props.beats.map((beat, index) => (
          <Sequence
            key={index}
            from={beat.from}
            durationInFrames={beat.to - beat.from}
            layout="none"
          >
            <Beat beat={beat} palette={props.palette} />
          </Sequence>
        ))}
      </AbsoluteFill>
      {ending ? null : <Captions {...props} inset={card} />}
      <EndCard {...props} />
      {props.sfx.map((effect, index) => (
        <Sequence key={`sfx${index}`} from={effect.at} layout="none">
          <Audio src={staticFile(effect.src)} volume={effect.volume} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
}

function ProgressLine({ total, accent }: { total: number; accent: string }) {
  const frame = useCurrentFrame();
  return (
    <div
      style={{
        position: "absolute",
        top: 0,
        right: 0,
        height: 8,
        width: `${(frame / Math.max(1, total - 1)) * 100}%`,
        backgroundColor: accent,
      }}
    />
  );
}

function Beat({ beat, palette }: { beat: TalkingHeadBeat; palette: TalkingHeadProps["palette"] }) {
  const frame = useCurrentFrame(); // relative to the beat
  const { fps } = useVideoConfig();
  const length = beat.to - beat.from;
  const enter = spring({ frame, fps, config: { damping: 200 }, durationInFrames: 14 });
  const leave = progress(frame, length - 6, 6);
  const head: CSSProperties = {
    position: "absolute",
    top: 250,
    left: 70,
    right: 130,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 18,
    opacity: enter * (1 - leave),
    transform: `translateY(${(1 - enter) * 26}px)`,
  };
  return (
    <>
      <div style={head}>
        <div
          dir="rtl"
          style={{
            fontFamily: AR_BOLD,
            fontWeight: 700,
            fontSize: 84,
            lineHeight: 1.35,
            color: palette.text,
            textAlign: "center",
            textShadow: "0 4px 24px rgba(0,0,0,0.35)",
          }}
        >
          {beat.headline}
        </div>
        <div
          style={{
            height: 8,
            width: 140 * progress(frame, 4, 16),
            borderRadius: 4,
            backgroundColor: palette.accent,
          }}
        />
      </div>
      <div
        style={{
          position: "absolute",
          top: 880,
          left: 0,
          right: 0,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 16,
        }}
      >
        {beat.chips.map((chip) => (
          <Chip
            key={chip.text}
            text={chip.text}
            at={chip.at - beat.from}
            end={length}
            palette={palette}
          />
        ))}
      </div>
      {beat.icon && beat.iconAt !== null ? (
        <IconCapsule
          icon={beat.icon}
          at={beat.iconAt - beat.from}
          end={length}
          accent={palette.accent}
        />
      ) : null}
    </>
  );
}

function Chip({
  text,
  at,
  end,
  palette,
}: {
  text: string;
  at: number;
  end: number;
  palette: TalkingHeadProps["palette"];
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  if (frame < at) return null;
  const pop = spring({ frame: frame - at, fps, config: { damping: 14, stiffness: 180 } });
  const leave = progress(frame, end - 6, 6);
  return (
    <div
      dir="rtl"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 14,
        padding: "12px 30px",
        borderRadius: 999,
        backgroundColor: "rgba(10,10,12,0.55)",
        border: "1.5px solid rgba(255,255,255,0.28)",
        boxShadow: "0 10px 30px rgba(0,0,0,0.25)",
        backdropFilter: "blur(14px)",
        opacity: Math.min(1, pop) * (1 - leave),
        transform: `scale(${0.6 + 0.4 * pop})`,
      }}
    >
      <span style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: palette.accent }} />
      <span
        style={{
          fontFamily: AR_BOLD,
          fontWeight: 700,
          fontSize: 50,
          color: palette.text,
          lineHeight: 1.2,
        }}
      >
        {text}
      </span>
    </div>
  );
}

function IconCapsule({
  icon,
  at,
  end,
  accent,
}: {
  icon: TalkingHeadIcon;
  at: number;
  end: number;
  accent: string;
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  if (frame < at) return null;
  const rise = spring({ frame: frame - at, fps, config: { damping: 200 }, durationInFrames: 16 });
  const draw = progress(frame, at + 4, 20);
  const leave = progress(frame, end - 6, 6);
  return (
    <div
      style={{
        position: "absolute",
        left: "50%",
        top: 1120,
        width: 250,
        height: 270,
        marginLeft: -125,
        borderRadius: "125px 125px 36px 36px",
        background: "linear-gradient(to bottom, rgba(255,255,255,0.20), rgba(255,255,255,0.05))",
        border: "1.5px solid rgba(255,255,255,0.32)",
        backdropFilter: "blur(16px)",
        boxShadow: `0 0 60px ${accent}33`,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        opacity: rise * (1 - leave),
        transform: `translateY(${(1 - rise) * 40}px)`,
      }}
    >
      <svg viewBox="0 0 24 24" width={150} height={150} fill="none">
        {ICONS[icon].map((d, index) => (
          <path
            key={index}
            d={d}
            pathLength={1}
            stroke={accent}
            strokeWidth={1.6}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={1}
            strokeDashoffset={1 - draw}
          />
        ))}
      </svg>
    </div>
  );
}

function Captions({ words, lines, palette, inset }: TalkingHeadProps & { inset: number }) {
  const frame = useCurrentFrame();
  const line = lines.find(
    (candidate) =>
      words[candidate.start]!.from - 3 <= frame && frame < words[candidate.end - 1]!.to + 6,
  );
  if (!line) return null;
  const shown = words.slice(line.start, line.end);
  const appear = progress(frame, shown[0]!.from - 3, 5);
  return (
    <div
      dir="rtl"
      style={{
        position: "absolute",
        bottom: 410,
        left: 80 + inset * 230,
        right: 130,
        display: "flex",
        flexWrap: "wrap",
        justifyContent: "center",
        columnGap: 18,
        rowGap: 6,
        opacity: appear,
      }}
    >
      {shown.map((word, index) => {
        const spoken = frame >= word.from;
        const now = spoken && frame < word.to;
        return (
          <span
            key={index}
            style={{
              fontFamily: AR_MEDIUM,
              fontWeight: 500,
              fontSize: 58,
              lineHeight: 1.45,
              color: now ? palette.accent : palette.text,
              opacity: spoken ? 1 : 0.55,
              textShadow: "0 3px 14px rgba(0,0,0,0.55)",
            }}
          >
            {word.text}
          </span>
        );
      })}
    </div>
  );
}

function EndCard({ endCard, palette }: TalkingHeadProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  if (frame < endCard.from) return null;
  const local = frame - endCard.from;
  const veil = progress(local, 0, 10);
  const logo = spring({ frame: local - 4, fps, config: { damping: 200 }, durationInFrames: 18 });
  const text = progress(local, 12, 12);
  const rule = progress(local, 16, 16);
  return (
    <AbsoluteFill>
      {endCard.image ? (
        <AbsoluteFill style={{ opacity: veil, transform: `scale(${1.05 + local * 0.002})` }}>
          <Img
            src={staticFile(endCard.image)}
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        </AbsoluteFill>
      ) : null}
      <AbsoluteFill
        style={{
          backgroundColor: `rgba(6,6,6,${0.78 * veil})`,
          alignItems: "center",
          justifyContent: "center",
          gap: 46,
        }}
      >
        <Img
          src={staticFile("enmo-logo-white.svg")}
          style={{ width: 560, opacity: logo, transform: `translateY(${(1 - logo) * 30}px)` }}
        />
        <div
          style={{ height: 6, width: 220 * rule, borderRadius: 3, backgroundColor: palette.accent }}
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
              fontFamily: AR_BOLD,
              fontWeight: 700,
              fontSize: 78,
              color: palette.text,
              lineHeight: 1.4,
            }}
          >
            {endCard.cta}
          </div>
          <div
            style={{
              fontFamily: AR_MEDIUM,
              fontWeight: 500,
              fontSize: 48,
              color: palette.text,
              opacity: 0.85,
              lineHeight: 1.5,
            }}
          >
            {endCard.line}
          </div>
          <div
            style={{
              fontFamily: '"ENMO Poppins", Poppins, sans-serif',
              fontWeight: 600,
              fontSize: 40,
              color: palette.accent,
              marginTop: 18,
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
