import type { CSSProperties } from "react";
import { spring, useCurrentFrame, useVideoConfig } from "remotion";
import { LineIcon, ramp } from "./fx";
import type { TalkingHeadEmphasis, TalkingHeadProps } from "./props";

/*
 * Captions in the brand's heaviest Arabic weight, a few words (one idea) at a time.
 * Karaoke style: the whole line shows, the spoken word lit in the accent, the words still to come
 * dimmed. Reveal style: each word rises in as it is spoken and stays white, and only the line's key
 * word takes a colour. Phrase style: the whole idea types on at once (a quick stagger), white, its
 * key word coloured from the start and landing with a pop when spoken. A handful of key words do
 * more: a kashida stretches inside them (with a line icon sitting on it for two of them), one
 * lands bigger, one is crossed out with a marker.
 */

export const AR_BLACK = '"ENMO Tajawal Black", "ENMO Tajawal", Tajawal, sans-serif';
const TATWEEL = String.fromCharCode(0x0640);
const SIZE = 80;

function stretched(text: string, split: number, count: number): string {
  if (count <= 0 || split <= 0 || split >= text.length) return text;
  return text.slice(0, split) + TATWEEL.repeat(count) + text.slice(split);
}

export function Captions({
  words,
  lines,
  emphasis,
  palette,
  endCard,
  captionStyle,
}: TalkingHeadProps) {
  const frame = useCurrentFrame();
  if (frame >= endCard.from) return null;
  // A line comes up just before its first word, but never before the line it replaces has
  // finished, and an emphasised last word is held long enough to land (12 frames).
  const shows = lines.map((line, index) => {
    const lead = words[line.start]!.from - 4;
    const previous = lines[index - 1];
    if (!previous) return lead;
    const end = previous.end - 1;
    const held = emphasis.some((e) => e.word === end) ? words[end]!.from + 12 : 0;
    return Math.max(lead, words[end]!.to, held);
  });
  let current = -1;
  shows.forEach((at, index) => {
    if (at <= frame) current = index;
  });
  const line = lines[current];
  if (!line) return null;
  const last = words[line.end - 1]!;
  const enter = ramp(frame, shows[current]!, 5);
  const leave = ramp(frame, last.to + 8, 5);
  if (leave >= 1) return null;
  return (
    <div
      dir="rtl"
      style={{
        position: "absolute",
        bottom: 350,
        left: captionStyle === "karaoke" ? 60 : 90,
        right: captionStyle === "karaoke" ? 60 : 90,
        display: "flex",
        flexWrap: "wrap",
        justifyContent: "center",
        alignItems: "flex-end",
        columnGap: 34,
        rowGap: captionStyle === "karaoke" ? 0 : 10,
        opacity: enter * (1 - leave),
        transform: `translateY(${(1 - enter) * 22}px)`,
      }}
    >
      {words.slice(line.start, line.end).map((word, offset) => {
        const index = line.start + offset;
        return (
          <Word
            key={index}
            text={word.text}
            from={word.from}
            to={word.to}
            emphasis={emphasis.find((e) => e.word === index) ?? null}
            palette={palette}
            mode={captionStyle}
            lineAt={shows[current]!}
            order={offset}
          />
        );
      })}
    </div>
  );
}

function Word({
  text,
  from,
  to,
  emphasis,
  palette,
  mode,
  lineAt,
  order,
}: {
  text: string;
  from: number;
  to: number;
  emphasis: TalkingHeadEmphasis | null;
  palette: TalkingHeadProps["palette"];
  mode: TalkingHeadProps["captionStyle"];
  lineAt: number;
  order: number;
}) {
  const reveal = mode !== "karaoke";
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const spoken = frame >= from;
  const now = spoken && frame < to;
  const kind = emphasis?.kind ?? null;
  const tone = emphasis?.tone === "alert" ? palette.alert : palette.accent;
  const keyed = kind === "key" || kind === "stretch" || kind === "icon" || kind === "pop";
  const land = spoken
    ? spring({
        frame: frame - from,
        fps,
        config: kind === "pop" ? { damping: 9, stiffness: 200 } : { damping: 14, stiffness: 240 },
      })
    : 0;
  const lift = kind === "pop" ? 0.45 : mode === "phrase" ? (keyed ? 0.1 : 0) : 0.09;
  const scale = spoken ? 1 + lift * (1 - land) : 1;
  const stretch = kind === "stretch" || kind === "icon" ? ramp(frame, from + 1, 9) : 0;
  const shown =
    kind === "stretch" || kind === "icon"
      ? stretched(text, emphasis!.split, Math.round(stretch * (kind === "icon" ? 6 : 4)))
      : text;
  const lit =
    mode === "phrase" ? keyed : mode === "reveal" ? spoken && keyed : now || (spoken && keyed);
  // Reveal: a word is invisible (but holds its place) until spoken, then rises in. Phrase: the
  // line's words type on in a quick stagger as the line comes up.
  const appear =
    mode === "phrase"
      ? ramp(frame, lineAt + order * 2, 4)
      : mode === "reveal"
        ? ramp(frame, from - 1, 4)
        : 1;
  const style: CSSProperties = {
    position: "relative",
    display: "inline-block",
    fontFamily: AR_BLACK,
    fontWeight: 900,
    fontSize:
      kind === "pop" ? SIZE * 1.2 : keyed && reveal ? SIZE * 1.1 : reveal ? SIZE * 0.95 : SIZE,
    lineHeight: 1.55,
    // A crossed-out word stays white and fades back behind its (alert-coloured) line.
    color:
      kind === "strike"
        ? palette.text
        : lit
          ? kind === "pop" || reveal
            ? tone
            : palette.accent
          : palette.text,
    opacity: reveal
      ? appear * (kind === "strike" ? 1 - 0.35 * ramp(frame, from + 8, 6) : 1)
      : spoken
        ? kind === "strike"
          ? 1 - 0.35 * ramp(frame, from + 8, 6)
          : 1
        : 0.45,
    transform: `translateY(${(1 - appear) * 16}px) scale(${scale})`,
    transformOrigin: "50% 70%",
    textShadow: "0 4px 0 rgba(0,0,0,0.28), 0 10px 30px rgba(0,0,0,0.55)",
    whiteSpace: "nowrap",
  };
  return (
    <span style={style}>
      {shown}
      {kind === "icon" && emphasis!.icon ? (
        <IconOnStretch
          icon={emphasis!.icon}
          at={from + 3}
          right={`${(emphasis!.split / text.length) * 100}%`}
          color={palette.accent}
        />
      ) : null}
      {kind === "strike" ? <Strike at={from + 6} color={tone} /> : null}
    </span>
  );
}

/** A line icon sitting on a word's kashida, drawn on as the stretch opens. */
function IconOnStretch({
  icon,
  at,
  right,
  color,
}: {
  icon: NonNullable<TalkingHeadEmphasis["icon"]>;
  at: number;
  right: string;
  color: string;
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  if (frame < at) return null;
  const pop = spring({ frame: frame - at, fps, config: { damping: 10, stiffness: 180 } });
  return (
    <span
      style={{
        position: "absolute",
        right,
        bottom: "64%",
        transform: `translateX(50%) scale(${pop})`,
        transformOrigin: "50% 100%",
        filter: `drop-shadow(0 0 14px ${color}88)`,
      }}
    >
      <LineIcon icon={icon} size={86} color={color} draw={ramp(frame, at, 14)} width={2} />
    </span>
  );
}

/** A marker stroke crossing the word out, right to left (the reading direction). */
function Strike({ at, color }: { at: number; color: string }) {
  const frame = useCurrentFrame();
  const draw = ramp(frame, at, 7);
  if (draw <= 0) return null;
  return (
    <svg
      viewBox="0 0 100 20"
      preserveAspectRatio="none"
      style={{
        position: "absolute",
        left: "-6%",
        width: "112%",
        top: "24%",
        height: "30%",
        overflow: "visible",
      }}
    >
      <path
        d="M100 12 C 75 6, 55 15, 30 8 S 8 10, 0 7"
        fill="none"
        stroke={color}
        strokeWidth={12}
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
        pathLength={1}
        strokeDasharray={1}
        strokeDashoffset={1 - draw}
        style={{ filter: "drop-shadow(0 3px 6px rgba(0,0,0,0.45))" }}
      />
    </svg>
  );
}
