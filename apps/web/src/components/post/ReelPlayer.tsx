"use client";

import { EnmoReel, reelMetadata, toReelProps, type ReelRequest } from "@enmo/motion";
import { Player, type ErrorFallback } from "@remotion/player";
import { useEffect, useMemo } from "react";

/*
 * A video variant's reel, live: @enmo/motion's EnmoReel composition in Remotion's Player (9:16,
 * with controls, looping), from the same props the API's RemotionAssembler renders. Loaded with
 * next/dynamic (VariantPreview), so Remotion's code only reaches the pages that show a video, and
 * never the server. It tells its parent once it is up, and when anything fails (props it can't
 * make, media the Player can't play), so the parent can put the CSS preview back.
 */

export interface ReelPlayerProps {
  request: ReelRequest;
  /** Names the player for assistive tech: "TikTok 9:16 video, motion preview". */
  label: string;
  onReady: () => void;
  onError: (error: Error) => void;
}

export default function ReelPlayer({ request, label, onReady, onError }: ReelPlayerProps) {
  // A request the composition can't take throws here, into VariantPreview's boundary.
  const props = useMemo(() => toReelProps(request), [request]);
  const metadata = reelMetadata(props);
  const errorFallback = useMemo<ErrorFallback>(
    () =>
      function PlayerFailed({ error }) {
        return <ReportError error={error} onError={onError} />;
      },
    [onError],
  );

  useEffect(() => onReady(), [onReady]);

  return (
    <div role="group" aria-label={label} className="absolute inset-0">
      <Player
        component={EnmoReel}
        inputProps={props}
        durationInFrames={metadata.durationInFrames}
        fps={metadata.fps}
        compositionWidth={metadata.width}
        compositionHeight={metadata.height}
        controls
        loop
        showVolumeControls={false}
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
