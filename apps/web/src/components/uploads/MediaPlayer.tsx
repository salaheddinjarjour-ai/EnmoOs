"use client";

import { t } from "@/i18n";
import { useState, type ReactEventHandler, type RefObject } from "react";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import {
  initialMediaPhase,
  mediaLoadingMessage,
  mediaUnavailableMessage,
  nextMediaPhase,
  type MediaEvent,
  type MediaNoun,
} from "./media-state";

/*
 * A video or audio player for a private file the API serves (a recording, a voice note, a rendered
 * clip). The browser asks the API for byte ranges as the person plays and seeks, so nothing is
 * downloaded up front (preload none). While the file starts, buffers or seeks it says so; when it
 * can't be read it says that in a plain sentence, with a way to try again, instead of a player
 * that does nothing.
 */

export function MediaPlayer({
  kind,
  noun,
  src,
  poster,
  autoPlay = false,
  className,
  wrapperClassName,
  videoRef,
  onTimeUpdate,
}: {
  kind: "video" | "audio";
  /** What the file is, for the sentences shown while it loads or when it can't be opened. */
  noun: MediaNoun;
  src: string;
  poster?: string | null;
  autoPlay?: boolean;
  /** Classes of the video or audio element. */
  className?: string;
  /** Classes of the box around a video (it positions the loading note over it). */
  wrapperClassName?: string;
  videoRef?: RefObject<HTMLVideoElement | null>;
  onTimeUpdate?: ReactEventHandler<HTMLVideoElement>;
}) {
  const [phase, setPhase] = useState(() => initialMediaPhase(autoPlay));
  const [attempt, setAttempt] = useState(0);
  const on = (event: MediaEvent) => () => setPhase((current) => nextMediaPhase(current, event));

  if (phase === "failed") {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-panel px-3 py-2"
      >
        <p className="text-sm text-steel">{mediaUnavailableMessage(noun)}</p>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setAttempt((count) => count + 1);
            setPhase("idle");
          }}
        >
          {t("Try again")}
        </Button>
      </div>
    );
  }

  const events = {
    onPlay: on("play"),
    onWaiting: on("waiting"),
    onSeeking: on("seeking"),
    onCanPlay: on("canplay"),
    onPlaying: on("playing"),
    onSeeked: on("seeked"),
    onPause: on("pause"),
    onError: on("error"),
  };
  const loading = phase === "loading";

  if (kind === "audio") {
    return (
      <div className="flex flex-col gap-1">
        <audio
          key={attempt}
          dir="ltr"
          controls
          preload="none"
          autoPlay={autoPlay}
          src={src}
          className={cx("w-full", className)}
          {...events}
        />
        {loading ? (
          <p role="status" className="text-xs text-steel">
            {mediaLoadingMessage(noun)}
          </p>
        ) : null}
      </div>
    );
  }
  return (
    <div className={cx("relative", wrapperClassName ?? "w-fit max-w-full")}>
      <video
        key={attempt}
        dir="ltr"
        ref={videoRef}
        controls
        preload={autoPlay ? "auto" : "none"}
        autoPlay={autoPlay}
        poster={poster ?? undefined}
        src={src}
        onTimeUpdate={onTimeUpdate}
        className={className}
        {...events}
      />
      {loading ? (
        <span
          role="status"
          className="pointer-events-none absolute inset-x-0 top-2 mx-auto w-fit rounded-full border border-paper/30 bg-void/70 px-3 py-1 text-xs text-paper"
        >
          {mediaLoadingMessage(noun)}
        </span>
      ) : null}
    </div>
  );
}
