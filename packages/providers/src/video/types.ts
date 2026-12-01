import type {
  AssetKind,
  CompositionSpec,
  FrameOverlay,
  VideoAssemblerName,
  VideoCompositionId,
  VisualStyleTokens,
} from "@enmo/shared";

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
  /** The client's logo (an https URL), for the designed reel's end card; null keeps the name. */
  brandLogoUrl?: string | null;
  /**
   * The Designer's composition for the video (ADR-0005): the Remotion engine renders EnmoDesigned
   * from it instead of the EnmoReel template; the other engines can't and ignore it. Absent or null
   * for a reel without a design.
   */
  composition?: VideoComposition | null;
}

/** A designed reel: the spec and where the music bed it names can be fetched (the file itself is read from @enmo/motion). */
export interface VideoComposition {
  kind: "designed";
  spec: CompositionSpec;
  /** The bed's public URL (Storage), for a renderer without the motion package's files. */
  musicUrl: string | null;
}

export interface VideoAssembleResult {
  /** Which composition the video was rendered as; null for an engine that renders none. */
  composition: VideoCompositionId | null;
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
  /**
   * Renders single frames of the video the request describes (the design review's contact sheet),
   * as PNGs, in `frames` order. Only an engine that renders a composition has it (RemotionAssembler);
   * callers draw a placeholder sheet when it is missing.
   */
  renderStills?(request: VideoAssembleRequest, frames: readonly number[]): Promise<Uint8Array[]>;
}

/**
 * An assembly that failed; `retryable` says whether the same request may succeed later, and
 * `infrastructure` marks a failure no retry fixes but that says nothing about the request: the
 * binary is missing, or it wrote nothing.
 */
export class VideoAssemblyError extends Error {
  override readonly name = "VideoAssemblyError";
  readonly retryable: boolean;
  readonly infrastructure: boolean;

  constructor(
    message: string,
    options: { retryable: boolean; infrastructure?: boolean; cause?: unknown },
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.retryable = options.retryable;
    this.infrastructure = options.infrastructure ?? false;
  }
}

/** `clients/c1/videos/v1.mp4` → `clients/c1/videos/v1-poster.jpg`: the poster beside a video. */
export function videoPosterKey(outKey: string): string {
  const slash = outKey.lastIndexOf("/");
  const dot = outKey.lastIndexOf(".");
  const stem = dot > slash ? outKey.slice(0, dot) : outKey;
  return `${stem}-poster.jpg`;
}
