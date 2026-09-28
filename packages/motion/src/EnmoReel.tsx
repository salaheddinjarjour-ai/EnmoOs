import { linearTiming, TransitionSeries } from "@remotion/transitions";
import { fade } from "@remotion/transitions/fade";
import { slide } from "@remotion/transitions/slide";
import type { ReactNode } from "react";
import {
  AbsoluteFill,
  Easing,
  Freeze,
  Img,
  interpolate,
  OffthreadVideo,
  useCurrentFrame,
} from "remotion";
import { ENMO_EASE, REEL_KEN_BURNS_SCALE } from "./constants";
import { EndCard } from "./EndCard";
import { SceneOverlay } from "./SceneOverlay";
import type { ReelProps, ReelScene } from "./props";
import { reelTimeline } from "./timeline";

/*
 * EnmoReel: a video variant's scenes as one 1080×1920 reel at 30 fps (DESIGN §F "Adapter
 * formats"). Each scene plays its clip (OffthreadVideo, held on its last frame when the clip is
 * shorter than the scene) or holds its still with a slow push, with its overlay set over it in the
 * 9:16 safe zone; scenes crossfade into each other on ENMO's ease, and the client's name closes
 * the reel on an end card that slides up. Nothing springs or bounces. The timing is
 * reelTimeline's: scenes start where the script starts them.
 *
 * The same component renders on the API (RemotionAssembler, from the pre-built bundle) and plays
 * live in the web app's Player, so the preview is the render.
 */

const ease = Easing.bezier(...ENMO_EASE);

export function EnmoReel(props: ReelProps) {
  const timeline = reelTimeline(props);
  const children: ReactNode[] = [];
  props.scenes.forEach((scene, index) => {
    const timing = timeline.scenes[index]!;
    if (timing.transitionInFrames > 0) {
      children.push(
        <TransitionSeries.Transition
          key={`in-${index}`}
          presentation={fade()}
          timing={linearTiming({ durationInFrames: timing.transitionInFrames, easing: ease })}
        />,
      );
    }
    children.push(
      <TransitionSeries.Sequence
        key={`scene-${index}`}
        name={`Scene ${scene.sceneIndex + 1}`}
        durationInFrames={timing.sequenceFrames}
      >
        <SceneView
          scene={scene}
          position={index}
          sequenceFrames={timing.sequenceFrames}
          props={props}
        />
      </TransitionSeries.Sequence>,
    );
  });
  if (timeline.endCard && props.endCard) {
    if (timeline.endCard.transitionInFrames > 0) {
      children.push(
        <TransitionSeries.Transition
          key="in-end"
          presentation={slide({ direction: "from-bottom" })}
          timing={linearTiming({
            durationInFrames: timeline.endCard.transitionInFrames,
            easing: ease,
          })}
        />,
      );
    }
    children.push(
      <TransitionSeries.Sequence
        key="end"
        name="End card"
        durationInFrames={timeline.endCard.durationInFrames}
      >
        <EndCard name={props.endCard.name} palette={props.palette} fonts={props.fonts} />
      </TransitionSeries.Sequence>,
    );
  }

  return (
    <AbsoluteFill style={{ backgroundColor: props.palette.background }}>
      <TransitionSeries>{children}</TransitionSeries>
    </AbsoluteFill>
  );
}

function SceneView({
  scene,
  position,
  sequenceFrames,
  props,
}: {
  scene: ReelScene;
  position: number;
  sequenceFrames: number;
  props: ReelProps;
}) {
  return (
    <AbsoluteFill style={{ backgroundColor: props.palette.background, overflow: "hidden" }}>
      {scene.kind === "VIDEO" ? (
        <Footage src={scene.src} clipFrames={scene.clipFrames} />
      ) : (
        <Still src={scene.src} position={position} sequenceFrames={sequenceFrames} />
      )}
      {scene.overlays.map((overlay, index) => (
        <SceneOverlay
          key={index}
          overlay={overlay}
          palette={props.palette}
          fonts={props.fonts}
          sceneFrames={scene.durationInFrames}
        />
      ))}
    </AbsoluteFill>
  );
}

const COVER = { width: "100%", height: "100%", objectFit: "cover" } as const;

/** A clip, held on its last frame once it runs out before its scene does. */
function Footage({ src, clipFrames }: { src: string; clipFrames: number | null }) {
  const hold = clipFrames === null ? null : clipFrames - 1;
  return (
    <Freeze frame={hold ?? 0} active={(frame) => hold !== null && frame > hold}>
      <OffthreadVideo src={src} muted style={COVER} />
    </Freeze>
  );
}

/** Where a still's push heads, by scene, so consecutive stills don't all drift the same way. */
const PUSH_ORIGINS = ["50% 42%", "42% 58%", "58% 48%", "50% 62%"] as const;

/** A still, pushed in slowly and evenly over its scene (a camera move, so linear). */
function Still({
  src,
  position,
  sequenceFrames,
}: {
  src: string;
  position: number;
  sequenceFrames: number;
}) {
  const frame = useCurrentFrame();
  const scale = interpolate(frame, [0, Math.max(1, sequenceFrames)], [1, REEL_KEN_BURNS_SCALE], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  return (
    <Img
      src={src}
      alt=""
      style={{
        ...COVER,
        transform: `scale(${scale})`,
        transformOrigin: PUSH_ORIGINS[position % PUSH_ORIGINS.length],
      }}
    />
  );
}
