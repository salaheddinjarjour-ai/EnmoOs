import {
  VideoAssemblyError,
  type VideoAssembleRequest,
  type VideoAssembleResult,
  type VideoAssembler,
} from "./types";

/*
 * NoopAssembler: the default without ffmpeg (DESIGN §F). Joining clips needs ffmpeg, so a video
 * variant goes out as its first scene's clip, and the scenes' overlays stay metadata: the frames
 * carry them and the web preview draws them with CSS. Nothing is written to Storage.
 */
export class NoopAssembler implements VideoAssembler {
  readonly name = "noop" as const;

  assemble(request: VideoAssembleRequest): Promise<VideoAssembleResult> {
    const first = request.clips[0];
    if (!first) {
      return Promise.reject(
        new VideoAssemblyError("A video variant needs at least one clip", { retryable: false }),
      );
    }
    // What goes out is the clip as rendered, so its length is the clip's own, never the scene's.
    return Promise.resolve({
      composition: null,
      storageKey: first.storageKey,
      durationSec: first.renderedSec ?? 0,
      posterKey: first.posterKey,
      overlaysBurned: false,
      clipDurationsSec: null,
    });
  }
}
