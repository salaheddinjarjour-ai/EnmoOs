import { loadFont } from "@remotion/fonts";
import {
  AbsoluteFill,
  Audio,
  Img,
  interpolate,
  OffthreadVideo,
  Sequence,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { Backdrop } from "./behind";
import { LightEndCard } from "./brand";
import { AR_BLACK, Captions } from "./captions";
import { KineticCaptions } from "./kinetic";
import { Cutaway } from "./cutaways";
import { combinePunches, EASE_IN_OUT, LightLeak, punchAt, ramp } from "./fx";
import { LOGO_NOTCH, LOGO_VIEWBOX, LOGO_WORDMARK } from "./logo";
import type { TalkingHeadBroll, TalkingHeadProps } from "./props";

/*
 * A talking-head reel from the client's own footage. The graded edit plays full frame; the camera
 * punches in and pushes between framings, and chosen cuts are dressed as a zoom-blur punch with a
 * light leak over it. The edit cuts away to B-roll inserts (and, if given, full-screen motion
 * graphics) while the speaker keeps talking, and things can sit behind him (his matte draws him
 * again on top). Word-by-word captions run throughout; the end card closes it. The soundtrack
 * (voice, music, effects) is one pre-mixed file.
 */

/*
 * The captions' heaviest weight loads on this composition's first render, not when the bundle
 * loads: Root.tsx imports this module, so a module-level loadFont would also run inside every
 * EnmoReel render, and a missing file would cancel renders that never draw the face.
 */
let captionFont: Promise<void> | null = null;
function ensureCaptionFont(): void {
  captionFont ??= loadFont({
    family: "ENMO Tajawal Black",
    url: staticFile("Tajawal-Black.ttf"),
    weight: "900",
    format: "truetype",
  });
}

/** The speaker's zoom and drift at this frame, from the camera moves (and the cut's framing). */
function camera(frame: number, props: TalkingHeadProps): { zoom: number; x: number } {
  const move = props.moves.find((m) => m.from <= frame && frame < m.to);
  if (move) {
    const t = interpolate(frame, [move.from, move.to], [0, 1], { easing: EASE_IN_OUT });
    return { zoom: move.zoomFrom + (move.zoomTo - move.zoomFrom) * t, x: move.drift * (t - 0.5) };
  }
  const cut =
    [...props.cuts].reverse().find((candidate) => candidate.from <= frame) ?? props.cuts[0];
  return { zoom: cut?.zoom ?? 1, x: 0 };
}

function shakeAt(frame: number, shakes: number[]): { x: number; y: number } {
  let x = 0;
  let y = 0;
  for (const at of shakes) {
    const d = frame - at;
    if (d >= 0 && d < 12) {
      const k = 1 - d / 12;
      x += Math.sin(d * 2.6) * 18 * k;
      y += Math.cos(d * 3.1) * 10 * k;
    }
  }
  return { x, y };
}

export function TalkingHeadReel(props: TalkingHeadProps) {
  ensureCaptionFont();
  const frame = useCurrentFrame();
  const cam = camera(frame, props);
  const shake = shakeAt(frame, props.shakes);
  const punch = combinePunches(props.transitions.map((t) => punchAt(frame, t.at)));
  const covered = [...props.cutaways, ...props.broll].some((c) => c.from <= frame && frame < c.to);
  const behind = props.backdrops.some((b) => b.from <= frame && frame < b.to);
  const ending = frame >= props.endCard.from + 10;
  const speaker = {
    transform: `translateX(${cam.x}px) scale(${cam.zoom * punch.scale})`,
    transformOrigin: "50% 32%",
  };
  return (
    <AbsoluteFill style={{ backgroundColor: props.palette.ink }}>
      <AbsoluteFill style={{ transform: `translate(${shake.x}px, ${shake.y}px)` }}>
        {covered || ending ? null : (
          <AbsoluteFill
            style={{
              filter:
                punch.blur > 0.1 ? `blur(${punch.blur}px) brightness(${punch.bright})` : undefined,
            }}
          >
            <AbsoluteFill style={speaker}>
              <OffthreadVideo
                src={staticFile(props.video)}
                muted
                style={{ width: "100%", height: "100%" }}
              />
              {props.backdrops.map((backdrop, index) => (
                <Sequence
                  key={index}
                  from={backdrop.from}
                  durationInFrames={backdrop.to - backdrop.from}
                  layout="none"
                >
                  <Backdrop backdrop={backdrop} accent={props.palette.accent} />
                </Sequence>
              ))}
              {behind && props.subject ? (
                <OffthreadVideo
                  src={staticFile(props.subject)}
                  transparent
                  muted
                  style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
                />
              ) : null}
            </AbsoluteFill>
          </AbsoluteFill>
        )}
        {props.broll.map((insert, index) => (
          <Sequence
            key={`broll${index}`}
            from={insert.from}
            durationInFrames={insert.to - insert.from}
            layout="none"
          >
            <Broll insert={insert} />
          </Sequence>
        ))}
        {props.cutaways.map((cutaway, index) => (
          <Sequence
            key={index}
            from={cutaway.from}
            durationInFrames={cutaway.to - cutaway.from}
            layout="none"
          >
            <Cutaway cutaway={cutaway} palette={props.palette} />
          </Sequence>
        ))}
      </AbsoluteFill>
      {props.captionStyle === "cards" ? (
        <KineticCaptions {...props} until={props.endCard.from} />
      ) : (
        <Captions {...props} />
      )}
      <EndCard {...props} />
      {props.transitions.map((transition, index) =>
        transition.leak === null ? null : (
          <LightLeak key={index} at={transition.at} seed={transition.leak} />
        ),
      )}
      {props.audio ? <Audio src={staticFile(props.audio)} /> : null}
    </AbsoluteFill>
  );
}

/** A B-roll insert: a straight cut in, settling from a touch closer, then a slow push. */
function Broll({ insert }: { insert: TalkingHeadBroll }) {
  const frame = useCurrentFrame();
  const length = insert.to - insert.from;
  const push = interpolate(frame, [0, length], [insert.zoomFrom, insert.zoomTo]);
  const pan = interpolate(frame, [0, length], [-insert.panX / 2, insert.panX / 2]);
  const settle = 1 + 0.05 * (1 - ramp(frame, 0, 6));
  const still = /\.(jpe?g|png)$/i.test(insert.src);
  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      <AbsoluteFill style={{ transform: `translateX(${pan}px) scale(${push * settle})` }}>
        {still ? (
          <Img
            src={staticFile(insert.src)}
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        ) : (
          <OffthreadVideo
            src={staticFile(insert.src)}
            muted
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        )}
      </AbsoluteFill>
      {/* Shade at the bottom, under the captions. */}
      <AbsoluteFill
        style={{
          background: `linear-gradient(to bottom, rgba(0,0,0,0) 55%, rgba(0,0,0,${insert.shade * 0.55}) 74%, rgba(0,0,0,${insert.shade}) 100%)`,
        }}
      />
    </AbsoluteFill>
  );
}

function EndCard(props: TalkingHeadProps) {
  const { endCard, palette, transitions } = props;
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  if (frame < endCard.from) return null;
  const local = frame - endCard.from;
  // A punch in when a transition is dressed on the cut to the card; otherwise a short dissolve.
  const punched = transitions.some((t) => t.at === endCard.from);
  const punch = punched ? punchAt(local, 0, "in") : { scale: 1, blur: 0, bright: 1 };
  const dissolve = punched ? 1 : ramp(local, 0, 6);
  if (endCard.theme === "light") {
    return (
      <AbsoluteFill
        style={{
          transform: `scale(${punch.scale})`,
          filter:
            punch.blur > 0.1 ? `blur(${punch.blur}px) brightness(${punch.bright})` : undefined,
        }}
      >
        <LightEndCard props={props} dissolve={dissolve} />
      </AbsoluteFill>
    );
  }
  const logo = spring({ frame: local - 4, fps, config: { damping: 13, stiffness: 140 } });
  const text = ramp(local, 14, 12);
  const rule = ramp(local, 18, 16);
  const shine = interpolate(local, [20, 46], [-0.3, 1.3], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  return (
    <AbsoluteFill
      style={{
        opacity: dissolve,
        transform: `scale(${punch.scale})`,
        filter: punch.blur > 0.1 ? `blur(${punch.blur}px) brightness(${punch.bright})` : undefined,
      }}
    >
      <AbsoluteFill style={{ backgroundColor: "#060606" }} />
      {endCard.video ? (
        <AbsoluteFill style={{ transform: `scale(${1.03 + local * 0.001})` }}>
          <OffthreadVideo
            src={staticFile(endCard.video)}
            muted
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        </AbsoluteFill>
      ) : endCard.image ? (
        <AbsoluteFill style={{ transform: `scale(${1.05 + local * 0.0018})` }}>
          <Img
            src={staticFile(endCard.image)}
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        </AbsoluteFill>
      ) : null}
      <AbsoluteFill
        style={{
          backgroundColor: endCard.video ? "rgba(6,6,6,0.5)" : "rgba(6,6,6,0.74)",
          alignItems: "center",
          justifyContent: "center",
          gap: 46,
        }}
      >
        <svg
          viewBox={LOGO_VIEWBOX}
          width={600}
          style={{
            opacity: Math.min(1, logo),
            transform: `translateY(${(1 - logo) * 40}px) scale(${0.85 + 0.15 * logo})`,
          }}
        >
          <defs>
            <linearGradient id="endShine" x1="0" y1="0" x2="1" y2="0.25">
              <stop offset={Math.max(0, shine - 0.1)} stopColor="#FFFFFF" stopOpacity={0} />
              <stop offset={Math.min(1, Math.max(0, shine))} stopColor="#C9F5D8" stopOpacity={1} />
              <stop offset={Math.min(1, shine + 0.1)} stopColor="#FFFFFF" stopOpacity={0} />
            </linearGradient>
          </defs>
          <path d={LOGO_WORDMARK} fill={palette.text} />
          <path d={LOGO_NOTCH} fill={palette.accent} />
          <path d={LOGO_WORDMARK} fill="url(#endShine)" />
        </svg>
        <div
          style={{ height: 7, width: 240 * rule, borderRadius: 4, backgroundColor: palette.accent }}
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
              fontSize: 84,
              color: palette.text,
              lineHeight: 1.45,
            }}
          >
            {endCard.cta}
          </div>
          <div
            style={{
              fontFamily: AR_BLACK,
              fontWeight: 900,
              fontSize: 58,
              color: palette.text,
              opacity: 0.96,
              lineHeight: 1.5,
            }}
          >
            {endCard.line}
          </div>
          <div
            style={{
              fontFamily: '"ENMO Poppins", Poppins, sans-serif',
              fontWeight: 600,
              fontSize: 52,
              color: "#8BF5B0",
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
