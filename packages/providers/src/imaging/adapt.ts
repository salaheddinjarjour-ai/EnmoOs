import sharp from "sharp";
import {
  ADAPTER_LIMITS,
  type FrameCrop,
  type FrameOverlay,
  type PixelSize,
  type VisualStyleTokens,
} from "@enmo/shared";

/*
 * The Adapter's frames (DESIGN §F "Adapter formats"): each platform frame is cut from the post's
 * 9:16 master around the Adapter's focus point and zoom (cropRect), resized to the variant's
 * exact FORMAT_PIXELS size and encoded as JPEG, which every platform fetches (Instagram nothing
 * else). The overlay text is set in the brand fonts over an SVG scrim by Phase 5 U2's renderer.
 */

/** Default JPEG quality (ADAPT_JPEG_QUALITY): visually lossless at 1080 wide, far under 8 MB. */
export const VARIANT_FRAME_JPEG_QUALITY = 90;

/** A region of the master in whole pixels, as sharp's extract() takes it. */
export interface CropRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

function assertSize(size: PixelSize, name: string): void {
  if (!Number.isInteger(size.width) || !Number.isInteger(size.height)) {
    throw new RangeError(`${name} must be whole pixels: ${size.width}×${size.height}`);
  }
  if (size.width < 1 || size.height < 1) {
    throw new RangeError(`${name} must be at least 1×1: ${size.width}×${size.height}`);
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function unit(value: number): number {
  return Number.isFinite(value) ? clamp(value, 0, 1) : 0.5;
}

/**
 * Where a frame of `target`'s aspect ratio is cut from a master of `masterSize`. Zoom 1 takes the
 * largest rect of that ratio the master holds; a higher zoom a proportionally smaller one, but
 * never one with fewer pixels than the target, so no frame is enlarged beyond the master's own
 * resolution (a 1080-wide master's 1080-wide frames always come out at zoom 1; a larger master
 * leaves room to zoom in). The rect centres on the focus point, shifted to stay inside the master.
 * Only a master smaller than the target itself has to be enlarged, at zoom 1.
 */
export function cropRect(masterSize: PixelSize, crop: FrameCrop, target: PixelSize): CropRect {
  assertSize(masterSize, "masterSize");
  assertSize(target, "target");
  // Cross-multiplied, so the common ratios (4:5 and 1:1 of 1080×1920) come out exact.
  const masterWider = masterSize.width * target.height > masterSize.height * target.width;
  const fitWidth = masterWider
    ? (masterSize.height * target.width) / target.height
    : masterSize.width;
  const fitHeight = masterWider
    ? masterSize.height
    : (masterSize.width * target.height) / target.width;
  const headroom = fitWidth / target.width;
  const maxZoom = clamp(headroom, ADAPTER_LIMITS.zoomMin, ADAPTER_LIMITS.zoomMax);
  const zoom = Number.isFinite(crop.zoom)
    ? clamp(crop.zoom, ADAPTER_LIMITS.zoomMin, maxZoom)
    : ADAPTER_LIMITS.zoomMin;
  const width = clamp(Math.round(fitWidth / zoom), 1, masterSize.width);
  const height = clamp(Math.round(fitHeight / zoom), 1, masterSize.height);
  const left = Math.round(unit(crop.focusX) * masterSize.width - width / 2);
  const top = Math.round(unit(crop.focusY) * masterSize.height - height / 2);
  return {
    left: clamp(left, 0, masterSize.width - width),
    top: clamp(top, 0, masterSize.height - height),
    width,
    height,
  };
}

export interface VariantFrameOptions {
  /** The master's file (PNG from the Visual Director's providers, or a poster frame). */
  master: Uint8Array;
  /** The master's pixel size as stored on its Asset. */
  masterSize: PixelSize;
  crop: FrameCrop;
  overlay: FrameOverlay | null;
  /** The variant's FORMAT_PIXELS size: the frame comes out exactly this size. */
  target: PixelSize;
  /** The client's typography tokens: headline overlays in `display`, the others in `body`. */
  fonts: VisualStyleTokens["typography"];
  /** The client's palette: overlay text and scrim colours. */
  palette: VisualStyleTokens["palette"];
  /** JPEG quality; default VARIANT_FRAME_JPEG_QUALITY. */
  quality?: number;
}

/** One platform frame as a baseline sRGB JPEG of exactly `target`, without metadata. */
export async function renderVariantFrame(options: VariantFrameOptions): Promise<Buffer> {
  if (options.overlay !== null) {
    throw new Error("renderVariantFrame: overlay rendering is not implemented yet");
  }
  const { target } = options;
  const region = cropRect(options.masterSize, options.crop, target);
  return (
    sharp(options.master, { failOn: "error" })
      .extract(region)
      .resize({ width: target.width, height: target.height, fit: "fill" })
      // JPEG has no alpha: transparent pixels land on the brand's background colour.
      .flatten({ background: options.palette.background })
      .toColourspace("srgb")
      .jpeg({ quality: options.quality ?? VARIANT_FRAME_JPEG_QUALITY, mozjpeg: false })
      .toBuffer()
  );
}
