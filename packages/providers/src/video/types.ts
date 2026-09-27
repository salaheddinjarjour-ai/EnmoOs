import type { AssetKind, FrameOverlay, VideoAssemblerName, VisualStyleTokens } from "@enmo/shared";

/*
 * Video assembly (DESIGN §F "Adapter formats"): a video variant's scene clips become one 9:16
 * video. FfmpegAssembler (FFMPEG_PATH set) joins the clips in scene order, trims each to its scene,
 * scales to 1080×1920 and burns the overlays in with the brand fonts. RemotionAssembler
 * (VIDEO_ASSEMBLER=remotion) renders them as @enmo/motion's EnmoReel: the same scenes and timing,
 * with transitions, animated overlays and an end card. NoopAssembler, the default without ffmpeg,
 * keeps the first clip and leaves the overlays as metadata that the web preview draws with CSS.
 */

/** One scene's footage. */
export interface VideoClip {
  /** The script scene it plays (Scene.index); clips play in array order. */
  sceneIndex: number;
  /** IMAGE: a still (a provider without video, or MockProvider's poster), held for durationSec. */
  kind: AssetKind;
  /** Where the file is: a key in our Storage, else a URL. At least one of the two is set. */
  storageKey: string | null;
  url: string | null;
  mimeType: string | null;
  /** The scene's length: a clip is trimmed to it, a still held for it. */
  durationSec: number;
  /**
   * How long the clip itself runs as the provider rendered it (Asset.durationSec); null for a still
   * or when the provider didn't say. A clip sent as it is (NoopAssembler) runs this long, whatever
   * the scene's length.
   */
  renderedSec: number | null;
  /** The clip's poster frame in Storage, when it has one. */
  posterKey: string | null;
}

/** The overlay of one scene: set over it while it plays. */
export interface VideoOverlay extends FrameOverlay {
  sceneIndex: number;
}

export interface VideoAssembleRequest {
  /** In scene order; at least one. */
  clips: readonly VideoClip[];
  overlays: readonly VideoOverlay[];
  /** Where an assembled MP4 goes in Storage; its poster goes to videoPosterKey(outKey). */
  outKey: string;
  /** The client's typography tokens for burned-in overlays (headline: display, else body). */
  fonts: VisualStyleTokens["typography"];
  palette: VisualStyleTokens["palette"];
  /** The client's name, for an assembler that closes the video on it (RemotionAssembler). */
  brandName?: string | null;
}

export interface VideoAssembleResult {
  /**
   * The video: `outKey` once assembled; NoopAssembler's is the first clip's own key (null when
   * that clip only has a URL).
   */
  storageKey: string | null;
  /** How long the video runs; 0 when that isn't known (NoopAssembler's still, or unknown clip). */
  durationSec: number;
  posterKey: string | null;
  /** true: the overlays are in the pixels; false: they stay metadata for the preview to draw. */
  overlaysBurned: boolean;
  /**
   * How long each clip plays in the video, in request order (the scenes' lengths it was timed
   * to); null when the video is one clip as rendered (NoopAssembler), which no timing changes.
   */
  clipDurationsSec: number[] | null;
}

export interface VideoAssembler {
  /** Reported by GET /v1/capabilities as videoAssembly. */
  readonly name: VideoAssemblerName;
  assemble(request: VideoAssembleRequest): Promise<VideoAssembleResult>;
}

/** An assembly that failed; `retryable` says whether the same request may succeed later. */
export class VideoAssemblyError extends Error {
  override readonly name = "VideoAssemblyError";
  readonly retryable: boolean;

  constructor(message: string, options: { retryable: boolean; cause?: unknown }) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.retryable = options.retryable;
  }
}

/** `clients/c1/videos/v1.mp4` → `clients/c1/videos/v1-poster.jpg`: the poster beside a video. */
export function videoPosterKey(outKey: string): string {
  const slash = outKey.lastIndexOf("/");
  const dot = outKey.lastIndexOf(".");
  const stem = dot > slash ? outKey.slice(0, dot) : outKey;
  return `${stem}-poster.jpg`;
}
