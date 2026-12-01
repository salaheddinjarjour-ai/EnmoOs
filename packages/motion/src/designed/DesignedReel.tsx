import { loadFont } from "@remotion/fonts";
import { brandFontForText, type SceneCutaway, type SceneTreatment } from "@enmo/shared";
import { useEffect, type CSSProperties } from "react";
import {
  AbsoluteFill,
  Audio,
  Freeze,
  Img,
  OffthreadVideo,
  Sequence,
  getRemotionEnvironment,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { ARABIC_MIN_LINE_HEIGHT } from "@enmo/shared";
import { reelSafeArea } from "../constants";
import { endCardNameSize } from "../EndCard";
import { BRAND_FONT_FACES, brandFontStack } from "../fonts";
import { BrandScene } from "../talking-head/brand";
import { LightLeak, combinePunches, punchAt, ramp, type Punch } from "../talking-head/fx";
import { KineticCaptions, type KineticCaptionsProps } from "../talking-head/kinetic";
import type { TalkingHeadCard, TalkingHeadCutaway, TalkingHeadProps } from "../talking-head/props";
import {
  designedCaptions,
  designedMusic,
  designedMusicVolume,
  designedTimeline,
  type DesignedCard,
  type DesignedProps,
  type DesignedScene,
  type DesignedSceneTiming,
} from "./props";

/*
 * EnmoDesigned (ADR-0005): a video variant's scenes rendered as the Designer composed them, with
 * the talking-head engine's parts. Each scene's take plays with its treatment (a hold, a push, a
 * pull, a drift) and cuts in as the spec says (a cut, the zoom-blur punch with a light leak, a
 * crossfade, a slide up, a whip); the kinetic caption cards type their words over it, one idea at a
 * time, with the emphasis, kashida and strokes the spec asks for, and punch the camera in as they
 * land; a data cutaway draws its counters or chips over the dimmed take; the end card lands with the
 * music's hit and the music's tail runs out under it, faded to silence. The same component renders
 * on the API (RemotionAssembler, from the pre-built bundle) and plays live in the web app's Player,
 * so the Studio's preview is the render.
 */

const CAPTION_FONT_FAMILY = "ENMO Tajawal Black";
const CAPTION_FONT_FILE = "Tajawal-Black.ttf";
/** The alert colour of the kinetic captions (a trap, a "no"), as the talking-head reel has it. */
const ALERT = "#FF5A6E";
/** How dark a card's pool under the words is when the spec asks for one. */
const CARD_PLATE = 0.55;
/** The last scene stays under the end card for the hit's first frames. */
const END_CARD_UNDERLAP = 8;
const COVER = { width: "100%", height: "100%", objectFit: "cover" } as const;
const NO_PUNCH: Punch = { scale: 1, blur: 0, bright: 1 };

/* ─── The caption face ────────────────────────────────────────────────────────────────────────── */

const loadedFaces = new Set<string>();

/** Registers the caption face from `url` once; a failed fetch leaves the fallback faces. */
function loadCaptionFace(url: string): void {
  if (loadedFaces.has(url)) return;
  loadedFaces.add(url);
  void loadFont({ family: CAPTION_FONT_FAMILY, url, weight: "900", format: "truetype" }).catch(
    () => undefined,
  );
}

// A render (and the Studio) has the face in the bundle's public directory, whatever the props say.
{
  const environment = getRemotionEnvironment();
  if (environment.isRendering || environment.isStudio) {
    loadCaptionFace(staticFile(CAPTION_FONT_FILE));
  }
}

/** The web Player has no bundle: the props say where the face is. */
function useCaptionFace(url: string | null): void {
  useEffect(() => {
    if (url) loadCaptionFace(url);
  }, [url]);
}

/* ─── The reel ────────────────────────────────────────────────────────────────────────────────── */

export function DesignedReel(props: DesignedProps) {
  useCaptionFace(props.captionFontUrl);
  const timeline = designedTimeline(props);
  const captions = designedCaptions(props);
  const music = designedMusic(props);
  const palette: TalkingHeadProps["palette"] = {
    accent: props.palette.accent,
    text: props.palette.text,
    ink: props.palette.background,
    alert: ALERT,
    primary: sceneGround(props.palette),
  };
  const kinetic = kineticProps(captions, palette, timeline.endCard.from);
  const leaks = timeline.scenes.flatMap((timing, position) =>
    position > 0 && timing.cutIn === "punch" ? [{ at: timing.from, seed: position }] : [],
  );
  const musicSrc = props.musicSrc;

  return (
    <AbsoluteFill style={{ backgroundColor: props.palette.background }}>
      {props.scenes.map((scene, position) => {
        const timing = timeline.scenes[position]!;
        const next = timeline.scenes[position + 1] ?? null;
        // Visible until the next scene has come in over it, or under the end card's hit.
        const tail = next ? next.transitionInFrames : END_CARD_UNDERLAP;
        return (
          <Sequence
            key={position}
            name={`Scene ${scene.sceneIndex + 1}`}
            from={timing.from}
            durationInFrames={timing.durationInFrames + tail}
            layout="none"
          >
            <SceneLayer
              scene={scene}
              timing={timing}
              next={next}
              treatment={props.spec.scenes[position]?.treatment ?? "hold"}
              cutaway={props.spec.scenes[position]?.cutaway ?? NO_CUTAWAY}
              cards={captions.cards.filter((card) => card.sceneIndex === scene.sceneIndex)}
              palette={palette}
            />
          </Sequence>
        );
      })}
      <KineticCaptions {...kinetic} />
      <Sequence
        name="End card"
        from={timeline.endCard.from}
        durationInFrames={timeline.endCard.durationInFrames}
        layout="none"
      >
        <DesignedEndCard props={props} />
      </Sequence>
      {leaks.map((leak) => (
        <LightLeak key={leak.at} at={leak.at} seed={leak.seed} />
      ))}
      {music && musicSrc
        ? music.segments.map((segment, index) => (
            <Sequence
              key={index}
              name={`Music ${index + 1}`}
              from={segment.from}
              durationInFrames={segment.durationInFrames}
            >
              <Audio
                src={musicSrc}
                startFrom={segment.startFromFrames}
                volume={(frame) => designedMusicVolume(frame + segment.from, music)}
              />
            </Sequence>
          ))
        : null}
    </AbsoluteFill>
  );
}

const NO_CUTAWAY: SceneCutaway = { kind: "none", title: "", items: [] };

/** Rough perceived lightness of a #RRGGBB colour, 0 (black) to 1 (white). */
function luminance(hex: string): number {
  const channel = (index: number) => parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255;
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
}

/**
 * The ground of a data scene: the brand's primary colour, as the talking-head scenes have it,
 * unless it is too light for the white type they carry; then the first dark colour of the
 * palette (the brand-neutral default's primary is near white), else a deep neutral.
 */
function sceneGround(palette: DesignedProps["palette"]): string {
  return (
    [palette.primary, palette.secondary, palette.background].find(
      (colour) => luminance(colour) < 0.45,
    ) ?? "#1C1C1F"
  );
}

/** The spec's cards and words in the shape the kinetic captions draw. */
function kineticProps(
  captions: ReturnType<typeof designedCaptions>,
  palette: TalkingHeadProps["palette"],
  until: number,
): KineticCaptionsProps {
  const cards: TalkingHeadCard[] = captions.cards.map((card) => ({
    from: card.from,
    to: card.to,
    bottom: card.bottom,
    lines: card.lines.map((line) => ({ words: line.words, size: line.size, anim: line.anim })),
    deco: card.deco.map((stroke) => ({
      kind: stroke.kind,
      line: stroke.line,
      delay: stroke.delay,
      tone: stroke.tone,
    })),
    plate: card.plate ? CARD_PLATE : null,
  }));
  return {
    words: captions.words.map((word) => ({ text: word.text, from: word.from, to: word.to })),
    cards,
    emphasis: captions.emphasis.map((mark) => ({
      word: mark.word,
      kind: mark.kind,
      split: mark.split,
      icon: mark.icon,
      tone: mark.tone,
    })),
    palette,
    captionPlate: 0,
    until,
  };
}

/* ─── Scenes ──────────────────────────────────────────────────────────────────────────────────── */

/** The camera on the take over its scene: scale and a sideways drift. */
function treatmentAt(treatment: SceneTreatment, t: number): { scale: number; x: number } {
  switch (treatment) {
    case "hold":
      return { scale: 1, x: 0 };
    case "push":
      return { scale: 1 + 0.08 * t, x: 0 };
    case "pull":
      return { scale: 1.08 - 0.08 * t, x: 0 };
    case "drift":
      return { scale: 1.04, x: (t - 0.5) * 40 };
  }
}

/** A card's punch-in on the footage as the card lands: a soft settle, or a sharp hit with a blur. */
function cardPunch(frame: number, card: DesignedCard, fps: number): Punch {
  if (card.punch === "none") return NO_PUNCH;
  const d = frame - card.from;
  if (d < 0 || d > 18) return NO_PUNCH;
  if (card.punch === "soft") {
    const settle = spring({ frame: d, fps, config: { damping: 14, stiffness: 200 } });
    return { scale: 1 + 0.05 * (1 - settle), blur: 0, bright: 1 };
  }
  const q = Math.max(0, 1 - d / 8);
  return { scale: 1 + 0.12 * q * q, blur: 10 * q * q * q, bright: 1 + 0.15 * q };
}

interface Motion {
  opacity: number;
  x: number;
  y: number;
  blur: number;
}

const STILL: Motion = { opacity: 1, x: 0, y: 0, blur: 0 };

/** How a scene comes in over `length` frames (`local` is the scene's own frame). */
function cutInMotion(cutIn: DesignedSceneTiming["cutIn"], local: number, length: number): Motion {
  if (length <= 0 || local >= length) return STILL;
  const p = ramp(local, 0, length);
  switch (cutIn) {
    case "cut":
    case "punch":
      return STILL;
    case "fade":
      return { ...STILL, opacity: p };
    case "slideUp":
      return { ...STILL, y: (1 - p) * 1920 };
    case "whipLeft":
      return { ...STILL, x: (1 - p) * 1080, blur: 14 * Math.sin(Math.PI * p) };
    case "whipRight":
      return { ...STILL, x: -(1 - p) * 1080, blur: 14 * Math.sin(Math.PI * p) };
  }
}

/** How the scene before goes out while the next one comes in over it (`d` frames after the cut). */
function cutOutMotion(cutIn: DesignedSceneTiming["cutIn"], d: number, length: number): Motion {
  if (d < 0 || length <= 0 || d >= length) return STILL;
  const p = ramp(d, 0, length);
  switch (cutIn) {
    case "whipLeft":
      return { ...STILL, x: -p * 1080, blur: 14 * Math.sin(Math.PI * p) };
    case "whipRight":
      return { ...STILL, x: p * 1080, blur: 14 * Math.sin(Math.PI * p) };
    case "cut":
    case "punch":
    case "fade":
    case "slideUp":
      return STILL;
  }
}

function SceneLayer({
  scene,
  timing,
  next,
  treatment,
  cutaway,
  cards,
  palette,
}: {
  scene: DesignedScene;
  timing: DesignedSceneTiming;
  next: DesignedSceneTiming | null;
  treatment: SceneTreatment;
  cutaway: SceneCutaway;
  cards: DesignedCard[];
  palette: TalkingHeadProps["palette"];
}) {
  const local = useCurrentFrame();
  const { fps } = useVideoConfig();
  const frame = timing.from + local;
  const t = Math.min(1, local / Math.max(1, timing.durationInFrames));
  const camera = treatmentAt(treatment, t);
  const coming = cutInMotion(timing.cutIn, local, timing.transitionInFrames);
  const going = next ? cutOutMotion(next.cutIn, frame - next.from, next.transitionInFrames) : STILL;
  const punch = combinePunches([
    timing.cutIn === "punch" ? punchAt(frame, timing.from, "in") : NO_PUNCH,
    next?.cutIn === "punch" ? punchAt(frame, next.from, "out") : NO_PUNCH,
    ...cards.map((card) => cardPunch(frame, card, fps)),
  ]);
  const blur = Math.max(punch.blur, coming.blur, going.blur);
  const style: CSSProperties = {
    opacity: coming.opacity * going.opacity,
    transform: `translate(${coming.x + going.x + camera.x}px, ${coming.y}px) scale(${camera.scale * punch.scale})`,
    transformOrigin: "50% 45%",
    filter: blur > 0.1 ? `blur(${blur}px) brightness(${punch.bright})` : undefined,
  };
  const take = <Take scene={scene} />;
  return (
    <AbsoluteFill style={style}>
      {cutaway.kind === "none" ? (
        take
      ) : (
        <BrandScene
          cutaway={cutawayProps(cutaway, timing.durationInFrames)}
          palette={palette}
          backplate={take}
        />
      )}
    </AbsoluteFill>
  );
}

/** The scene's take: a still, or a clip held on its last frame once it runs out. */
function Take({ scene }: { scene: DesignedScene }) {
  if (scene.kind === "IMAGE") return <Img src={scene.src} alt="" style={COVER} />;
  const hold = scene.clipFrames === null ? null : scene.clipFrames - 1;
  return (
    <Freeze frame={hold ?? 0} active={(frame) => hold !== null && frame > hold}>
      <OffthreadVideo src={scene.src} muted style={COVER} />
    </Freeze>
  );
}

const NUMBER_PREFIX = /^\s*([-+]?\d+(?:[.,]\d+)?)\s*(.*)$/u;

/**
 * The spec's cutaway as the talking-head BrandScene draws it: for stats, an item's value with a
 * number in front counts up to it ("90+" → 0–90 with "+" beside it), anything else shows as it is.
 */
function cutawayProps(cutaway: SceneCutaway, length: number): TalkingHeadCutaway {
  const items = cutaway.items.map((item) => {
    const match = cutaway.kind === "stats" ? NUMBER_PREFIX.exec(item.value) : null;
    const number = match ? Number(match[1]!.replace(",", ".")) : null;
    return {
      label: item.label,
      body: null,
      from: number === null ? null : 0,
      to: number,
      value: number === null && item.value ? item.value : null,
      unit: match ? match[2]!.trim() || null : null,
      layers: null,
    };
  });
  return {
    from: 0,
    to: Math.max(1, length),
    kind: cutaway.kind === "stats" ? "stats" : "chips",
    image: null,
    markAt: null,
    data: {
      title: cutaway.title.trim() || null,
      items,
      swatches: [],
      highlight: null,
    },
  };
}

/* ─── End card ────────────────────────────────────────────────────────────────────────────────── */

function lineHeightFor(font: keyof typeof BRAND_FONT_FACES): number {
  return font === "TAJAWAL" ? ARABIC_MIN_LINE_HEIGHT : 1.12;
}

/**
 * The closing card: the brand's name as its wordmark (as EndCard sets it, with the notch), an
 * accent rule, then the spec's call to action, its line and its contact. It lands on the music's
 * hit: the card arrives scaled up and settles over eight frames under a short white flash, then
 * the name rises and the lines follow. Dark: the brand's ground and text colours; light: a white
 * card with the brand's primary colour.
 */
function DesignedEndCard({ props }: { props: DesignedProps }) {
  const local = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { spec, palette, fonts, brandName } = props;
  const light = spec.endCard.theme === "light";
  const ground = light ? "#FFFFFF" : palette.background;
  const ink = light ? palette.primary : palette.text;
  const safe = reelSafeArea();
  const size = Math.round(endCardNameSize(brandName, fonts) * 0.7);
  const nameFont = brandFontForText(fonts.display, brandName);
  const headFont = brandFontForText(fonts.display, spec.endCard.headline);
  const lineFont = brandFontForText(fonts.body, spec.endCard.line);
  const contactFont = brandFontForText(fonts.body, spec.endCard.contact);

  const q = Math.max(0, 1 - local / 8);
  const land = 1 + 0.12 * q * q;
  const flash = interpolate(local, [0, 1, 4], [0.7, 0.5, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const groundIn = ramp(local, 0, 4);
  const name = spring({ frame: local - 2, fps, config: { damping: 14, stiffness: 150 } });
  const notch = ramp(local, 6, 10);
  const rule = ramp(local, 8, 14);
  const head = ramp(local, 10, 12);
  const line = ramp(local, 15, 12);
  const contact = ramp(local, 20, 12);
  const notchWidth = Math.round(size * 0.3);
  const rise = (p: number, px: number): CSSProperties => ({
    opacity: p,
    transform: `translateY(${(1 - p) * px}px)`,
  });

  return (
    <AbsoluteFill style={{ transform: `scale(${land})`, transformOrigin: "50% 50%" }}>
      <AbsoluteFill style={{ backgroundColor: ground, opacity: 0.6 + 0.4 * groundIn }} />
      <div
        style={{
          position: "absolute",
          left: safe.left,
          top: safe.top,
          width: safe.width,
          height: safe.height,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: Math.round(size * 0.3),
        }}
      >
        {props.logoSrc ? (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: Math.round(safe.width * 0.62),
              height: Math.round(safe.width * 0.34),
              padding: Math.round(safe.width * 0.05),
              borderRadius: Math.round(safe.width * 0.05),
              backgroundColor: "#FFFFFF",
              boxShadow: light ? `0 0 0 3px ${palette.primary}` : "none",
              ...rise(Math.min(1, name), 40),
            }}
          >
            <Img
              src={props.logoSrc}
              alt=""
              style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }}
            />
          </div>
        ) : (
          <div style={{ position: "relative", maxWidth: "100%", ...rise(Math.min(1, name), 40) }}>
            <p
              dir="auto"
              style={{
                margin: 0,
                fontFamily: brandFontStack(nameFont),
                fontWeight: BRAND_FONT_FACES[nameFont].weight,
                fontSize: size,
                lineHeight: 0.98,
                letterSpacing: "-0.03em",
                textTransform: "uppercase",
                textAlign: "center",
                textWrap: "balance",
                overflowWrap: "anywhere",
                color: ink,
              }}
            >
              {brandName}
            </p>
            <svg
              aria-hidden
              viewBox="0 0 25 28"
              width={notchWidth}
              height={Math.round((notchWidth * 28) / 25)}
              style={{
                position: "absolute",
                top: -Math.round(size * 0.2),
                right: -Math.round(size * 0.34),
                opacity: notch,
                transform: `translate(${(1 - notch) * -12}px, ${(1 - notch) * 12}px)`,
              }}
            >
              <path d="M0 0H25V28H17V8H0Z" fill={palette.accent} />
            </svg>
          </div>
        )}
        <div
          style={{
            width: Math.round(safe.width * 0.28),
            height: 5,
            borderRadius: 3,
            backgroundColor: palette.accent,
            transform: `scaleX(${rule})`,
            transformOrigin: "50% 50%",
          }}
        />
        <p
          dir="auto"
          style={{
            margin: 0,
            maxWidth: "100%",
            fontFamily: brandFontStack(headFont),
            fontWeight: BRAND_FONT_FACES[headFont].weight,
            fontSize: 72,
            lineHeight: lineHeightFor(headFont),
            letterSpacing: "-0.02em",
            textAlign: "center",
            textWrap: "balance",
            overflowWrap: "anywhere",
            color: ink,
            ...rise(head, 24),
          }}
        >
          {spec.endCard.headline}
        </p>
        {spec.endCard.line ? (
          <p
            dir="auto"
            style={{
              margin: 0,
              maxWidth: "100%",
              fontFamily: brandFontStack(lineFont),
              fontWeight: BRAND_FONT_FACES[lineFont].weight,
              fontSize: 46,
              lineHeight: lineHeightFor(lineFont),
              textAlign: "center",
              textWrap: "balance",
              overflowWrap: "anywhere",
              color: ink,
              opacity: 0.92 * line,
              transform: `translateY(${(1 - line) * 18}px)`,
            }}
          >
            {spec.endCard.line}
          </p>
        ) : null}
        {spec.endCard.contact ? (
          <p
            style={{
              margin: 0,
              marginTop: Math.round(size * 0.1),
              fontFamily: brandFontStack(contactFont),
              fontWeight: BRAND_FONT_FACES[contactFont].weight,
              fontSize: 42,
              lineHeight: 1.2,
              direction: "ltr",
              textAlign: "center",
              color: palette.accent,
              ...rise(contact, 14),
            }}
          >
            {spec.endCard.contact}
          </p>
        ) : null}
      </div>
      <AbsoluteFill style={{ backgroundColor: "#FFFFFF", opacity: flash, pointerEvents: "none" }} />
    </AbsoluteFill>
  );
}
