"use client";

import {
  DesignedReel,
  EnmoReel,
  REEL_FPS,
  REEL_HEIGHT,
  REEL_WIDTH,
  designedMetadata,
  reelMetadata,
  toDesignedProps,
  toReelProps,
} from "@enmo/motion";
import { Player, type ErrorFallback, type PlayerRef } from "@remotion/player";
import { useEffect, useMemo, useRef, type ComponentType } from "react";
import type { PlayerComposition } from "./reel";
import { usePlayerLabels } from "./usePlayerLabels";

/*
 * A video variant's reel, live: @enmo/motion's composition in Remotion's Player (9:16, with
 * controls, looping), from the same props the API's RemotionAssembler renders: EnmoDesigned once
 * the Designer has composed the variant (ADR-0005), EnmoReel otherwise. Loaded with next/dynamic
 * (VariantPreview), so Remotion's code only reaches the pages that show a video, and never the
 * server. It tells its parent once it is up, and when anything fails (props it can't make, media
 * the Player can't play), so the parent can put the CSS preview back. The Studio's timeline
 * follows the frame it plays (onFrame) and seeks it (onPlayer hands over the Player's handle).
 */

export interface ReelPlayerProps {
  composition: PlayerComposition;
  /** Names the player for assistive tech: "TikTok 9:16 video, motion preview". */
  label: string;
  onReady: () => void;
  onError: (error: Error) => void;
  /** The Player's handle once it is mounted (null again when it unmounts), for seeking. */
  onPlayer?: (player: PlayerRef | null) => void;
  /** Every frame the Player moves to, playing or seeking. */
  onFrame?: (frame: number) => void;
  /** A narrow player: no volume and no full screen, so the time keeps to one line. */
  compact?: boolean;
}

/** A composition with its props, built together so the pair always matches. */
interface Playable {
  component: ComponentType<Record<string, unknown>>;
  props: Record<string, unknown>;
  durationInFrames: number;
}

function playableOf(composition: PlayerComposition): Playable {
  if (composition.kind === "designed") {
    const props = toDesignedProps(composition.request);
    return {
      component: DesignedReel as ComponentType<Record<string, unknown>>,
      props,
      durationInFrames: designedMetadata(props).durationInFrames,
    };
  }
  const props = toReelProps(composition.request);
  return {
    component: EnmoReel as ComponentType<Record<string, unknown>>,
    props,
    durationInFrames: reelMetadata(props).durationInFrames,
  };
}

export default function ReelPlayer({
  composition,
  label,
  onReady,
  onError,
  onPlayer,
  onFrame,
  compact = false,
}: ReelPlayerProps) {
  // A request the composition can't take throws here, into VariantPreview's boundary.
  const playable = useMemo(() => playableOf(composition), [composition]);
  const errorFallback = useMemo<ErrorFallback>(
    () =>
      function PlayerFailed({ error }) {
        return <ReportError error={error} onError={onError} />;
      },
    [onError],
  );
  const ref = useRef<PlayerRef>(null);
  const box = useRef<HTMLDivElement>(null);
  usePlayerLabels(box);

  useEffect(() => onReady(), [onReady]);

  useEffect(() => {
    const player = ref.current;
    if (!player) return;
    onPlayer?.(player);
    const moved = (event: { detail: { frame: number } }) => onFrame?.(event.detail.frame);
    player.addEventListener("frameupdate", moved);
    return () => {
      player.removeEventListener("frameupdate", moved);
      onPlayer?.(null);
    };
  }, [onPlayer, onFrame]);

  return (
    <div ref={box} role="group" aria-label={label} className="absolute inset-0">
      <Player
        ref={ref}
        component={playable.component}
        inputProps={playable.props}
        durationInFrames={playable.durationInFrames}
        fps={REEL_FPS}
        compositionWidth={REEL_WIDTH}
        compositionHeight={REEL_HEIGHT}
        controls
        loop
        // A designed reel carries its music bed; the template reel is silent.
        showVolumeControls={!compact && composition.kind === "designed"}
        allowFullscreen={!compact}
        spaceKeyToPlayOrPause={false}
        errorFallback={errorFallback}
        acknowledgeRemotionLicense
        style={{ width: "100%", height: "100%" }}
      />
    </div>
  );
}

function ReportError({ error, onError }: { error: Error; onError: (error: Error) => void }) {
  useEffect(() => onError(error), [error, onError]);
  return null;
}
