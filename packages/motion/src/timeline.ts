import {
  REEL_END_CARD_FRAMES,
  REEL_END_CARD_TRANSITION_FRAMES,
  REEL_TRANSITION_FRAMES,
} from "./constants";
import type { ReelProps } from "./props";

/*
 * Where each part of a reel sits on the timeline. Scenes start exactly where the script starts
 * them and the reel is exactly as long as the script (plus the end card): a transition never eats
 * into a scene. Each scene's sequence runs on past its own length for as long as the transition
 * out of it lasts, and the next scene fades (the end card slides) in over that tail. So with
 * scenes of d0, d1, d2 frames and a transition of t, the sequences are d0+t, d1+t and d2, they
 * start at 0, d0 and d0+d1, and the reel runs d0+d1+d2. The transition is shortened to half the
 * shortest scene, so a scene is never still coming in while it is already going out.
 */

export interface ReelSceneTiming {
  /** The scene's first frame on the reel: its scripted start. */
  from: number;
  /** Its own length. */
  durationInFrames: number;
  /** How long its sequence runs: its own length plus the transition out of it. */
  sequenceFrames: number;
  /** How long it takes to come in (0 for the first scene). */
  transitionInFrames: number;
}

export interface ReelTimeline {
  scenes: ReelSceneTiming[];
  /** The crossfade between two scenes (0: hard cuts). */
  sceneTransitionFrames: number;
  endCard: { from: number; durationInFrames: number; transitionInFrames: number } | null;
  durationInFrames: number;
}

export function reelTimeline(props: Pick<ReelProps, "scenes" | "endCard">): ReelTimeline {
  const { scenes } = props;
  const halves = scenes.map((scene) => Math.floor(scene.durationInFrames / 2));
  const sceneTransition = scenes.length > 1 ? Math.min(REEL_TRANSITION_FRAMES, ...halves) : 0;
  const lastHalf = halves[halves.length - 1] ?? 0;
  const endTransition = props.endCard
    ? Math.min(REEL_END_CARD_TRANSITION_FRAMES, lastHalf, Math.floor(REEL_END_CARD_FRAMES / 2))
    : 0;

  let from = 0;
  const timings = scenes.map((scene, index): ReelSceneTiming => {
    const last = index === scenes.length - 1;
    const timing = {
      from,
      durationInFrames: scene.durationInFrames,
      sequenceFrames: scene.durationInFrames + (last ? endTransition : sceneTransition),
      transitionInFrames: index === 0 ? 0 : sceneTransition,
    };
    from += scene.durationInFrames;
    return timing;
  });

  const endCard = props.endCard
    ? { from, durationInFrames: REEL_END_CARD_FRAMES, transitionInFrames: endTransition }
    : null;
  return {
    scenes: timings,
    sceneTransitionFrames: sceneTransition,
    endCard,
    durationInFrames: from + (endCard ? endCard.durationInFrames : 0),
  };
}
