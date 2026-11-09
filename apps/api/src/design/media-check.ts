import { open } from "node:fs/promises";
import sharp from "sharp";

/*
 * What a file brought in from Design really is, read from its bytes on local disk and never from
 * its name: a still picture ENMO can publish (PNG, JPEG or WebP, every pixel decoded), or a video
 * (MP4 or MOV with a video track, its size and length read from the container). Anything else is
 * refused with a reason a person can act on, and stays a Design file.
 */

export interface CheckedMedia {
  mimeType: string;
  width: number;
  height: number;
  /** Null for a picture. */
  durationSec: number | null;
}

/** The check's verdict: the media, or why it can't be used, in plain words. */
export type MediaCheck = { ok: true; media: CheckedMedia } | { ok: false; reason: string };

/** Above this many pixels a picture is refused before it is decoded (an 8000×5000 poster passes). */
export const MAX_PICTURE_PIXELS = 40_000_000;
/** Longer videos are refused: nothing ENMO publishes runs this long. */
export const MAX_VIDEO_SECONDS = 15 * 60;
/** A movie header (moov) larger than this is not read. */
const MAX_MOOV_BYTES = 32 * 1024 * 1024;

const PICTURE_TYPES: Readonly<Record<string, string>> = {
  png: "image/png",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

const refuse = (reason: string): MediaCheck => ({ ok: false, reason });

/** A still PNG, JPEG or WebP, decoded to its last pixel so a cut-off file is refused here. */
export async function checkPicture(filePath: string): Promise<MediaCheck> {
  const meta = await sharp(filePath, { limitInputPixels: MAX_PICTURE_PIXELS })
    .metadata()
    .catch(() => null);
  if (!meta) return refuse("It isn't a picture ENMO can read. Export it as PNG, JPEG or WebP.");
  const mimeType = meta.format ? PICTURE_TYPES[meta.format] : undefined;
  if (!mimeType) return refuse("Only PNG, JPEG and WebP pictures can be used. Export it as one.");
  if ((meta.pages ?? 1) > 1) return refuse("Moving pictures can't be used. Export a still.");
  if (!meta.width || !meta.height) return refuse("The picture has no size.");
  // Shown turned or mirrored by a flag (EXIF orientation 2-8): its stored size isn't the shape
  // people see, and not everything that shows or cuts it reads the flag. Kept exact, so refused.
  if (meta.orientation !== undefined && meta.orientation !== 1) {
    return refuse(
      "The picture is stored on its side and turned upright by a flag. Export it again so it is upright.",
    );
  }
  if (meta.width * meta.height > MAX_PICTURE_PIXELS) {
    return refuse("The picture has too many pixels. Export it smaller.");
  }
  try {
    const { info } = await sharp(filePath, {
      failOn: "error",
      limitInputPixels: MAX_PICTURE_PIXELS,
    })
      .raw()
      .toBuffer({ resolveWithObject: true });
    return {
      ok: true,
      media: { mimeType, width: info.width, height: info.height, durationSec: null },
    };
  } catch {
    return refuse("The picture is damaged or cut off. Export it again.");
  }
}

interface Box {
  type: string;
  /** Where the box's content starts, and where the box ends (absolute, in the buffer or file). */
  start: number;
  end: number;
}

/** The boxes laid end to end in `buffer` between `from` and `to`; stops at the first malformed one. */
function boxesIn(buffer: Buffer, from: number, to: number): Box[] {
  const boxes: Box[] = [];
  let at = from;
  while (at + 8 <= to) {
    let size = buffer.readUInt32BE(at);
    const type = buffer.toString("latin1", at + 4, at + 8);
    let header = 8;
    if (size === 1) {
      if (at + 16 > to) break;
      const large = buffer.readBigUInt64BE(at + 8);
      if (large > BigInt(Number.MAX_SAFE_INTEGER)) break;
      size = Number(large);
      header = 16;
    } else if (size === 0) {
      size = to - at;
    }
    if (size < header || at + size > to) break;
    boxes.push({ type, start: at + header, end: at + size });
    at += size;
  }
  return boxes;
}

function child(buffer: Buffer, parent: Box, type: string): Box | undefined {
  return boxesIn(buffer, parent.start, parent.end).find((box) => box.type === type);
}

/** A track's handler ("vide", "soun", …) from mdia/hdlr. */
function handlerOf(buffer: Buffer, trak: Box): string | null {
  const mdia = child(buffer, trak, "mdia");
  const hdlr = mdia && child(buffer, mdia, "hdlr");
  if (!hdlr || hdlr.start + 12 > hdlr.end) return null;
  return buffer.toString("latin1", hdlr.start + 8, hdlr.start + 12);
}

/** The display size from tkhd, turned when its matrix rotates the picture a quarter turn. */
function trackSize(buffer: Buffer, tkhd: Box): { width: number; height: number } | null {
  const version = buffer.readUInt8(tkhd.start);
  // version+flags, then times, track id, reserved and duration (v0: 4-byte fields, v1: 8-byte).
  const matrixAt = tkhd.start + (version === 1 ? 52 : 40);
  const sizeAt = matrixAt + 36;
  if (sizeAt + 8 > tkhd.end) return null;
  const width = buffer.readUInt32BE(sizeAt) >>> 16;
  const height = buffer.readUInt32BE(sizeAt + 4) >>> 16;
  if (!width || !height) return null;
  const a = buffer.readInt32BE(matrixAt);
  const d = buffer.readInt32BE(matrixAt + 16);
  const quarterTurn = a === 0 && d === 0;
  return quarterTurn ? { width: height, height: width } : { width, height };
}

/** Seconds, from mvhd's time scale and duration. */
function movieSeconds(buffer: Buffer, mvhd: Box): number | null {
  const version = buffer.readUInt8(mvhd.start);
  const scaleAt = mvhd.start + (version === 1 ? 20 : 12);
  const durationAt = scaleAt + 4;
  if (durationAt + (version === 1 ? 8 : 4) > mvhd.end) return null;
  const scale = buffer.readUInt32BE(scaleAt);
  const duration =
    version === 1 ? Number(buffer.readBigUInt64BE(durationAt)) : buffer.readUInt32BE(durationAt);
  return scale > 0 ? duration / scale : null;
}

/**
 * An MP4 or MOV with a video track: the brand from ftyp, the length from mvhd, the display size of
 * the first video track from its tkhd. The movie header may sit at the start or the end of the file.
 */
export async function checkVideo(filePath: string): Promise<MediaCheck> {
  const notVideo = refuse("It isn't a video ENMO can read. Export it as MP4.");
  const file = await open(filePath, "r");
  try {
    const { size } = await file.stat();
    const header = Buffer.alloc(16);
    let at = 0;
    let brand: string | null = null;
    let moov: { at: number; size: number } | null = null;
    let pictures = false;
    while (at + 8 <= size) {
      const { bytesRead } = await file.read(header, 0, 16, at);
      if (bytesRead < 8) break;
      let boxSize = header.readUInt32BE(0);
      const type = header.toString("latin1", 4, 8);
      let headerSize = 8;
      if (boxSize === 1) {
        if (bytesRead < 16) break;
        boxSize = Number(header.readBigUInt64BE(8));
        headerSize = 16;
      } else if (boxSize === 0) {
        boxSize = size - at;
      }
      if (boxSize < headerSize || at + boxSize > size) break;
      if (at === 0) {
        if (type !== "ftyp" || bytesRead < 12) return notVideo;
        brand = header.toString("latin1", 8, 12);
      }
      if (type === "moov") moov = { at: at + headerSize, size: boxSize - headerSize };
      if (type === "mdat" && boxSize > headerSize) pictures = true;
      at += boxSize;
    }
    // A file cut off part way stops the walk short of its end: refused like a missing header.
    if (brand === null || moov === null || !pictures || at !== size) return notVideo;
    if (moov.size > MAX_MOOV_BYTES) return refuse("The video's header is too large to read.");
    const buffer = Buffer.alloc(moov.size);
    await file.read(buffer, 0, moov.size, moov.at);

    const root: Box = { type: "moov", start: 0, end: buffer.length };
    const mvhd = child(buffer, root, "mvhd");
    const seconds = mvhd ? movieSeconds(buffer, mvhd) : null;
    let video: { width: number; height: number } | null = null;
    for (const trak of boxesIn(buffer, root.start, root.end).filter((box) => box.type === "trak")) {
      if (handlerOf(buffer, trak) !== "vide") continue;
      const tkhd = child(buffer, trak, "tkhd");
      video = tkhd ? trackSize(buffer, tkhd) : null;
      if (video) break;
    }
    if (!video) return refuse("The file has no picture track. Export it as a video.");
    if (seconds === null || seconds <= 0) return refuse("The video has no length.");
    if (seconds > MAX_VIDEO_SECONDS) return refuse("The video is longer than 15 minutes.");
    const mimeType = brand === "qt  " ? "video/quicktime" : "video/mp4";
    return {
      ok: true,
      media: { mimeType, width: video.width, height: video.height, durationSec: seconds },
    };
  } catch {
    return notVideo;
  } finally {
    await file.close();
  }
}
