import { open, type FileHandle } from "node:fs/promises";

/*
 * How long a recording runs, read from its container's header without decoding anything (no
 * ffmpeg, so it works on hosts that have none): the movie header (moov/mvhd) of MP4, MOV and M4A,
 * and the segment Info of WebM and Matroska. The transcription job stores it as the upload's
 * length. Any other format, a damaged file, or a header that doesn't say (a browser's
 * MediaRecorder writes WebM without a Duration) is null, never a guess.
 */

/** ISO BMFF files open with one of these boxes (QuickTime files may skip `ftyp`). */
const ISO_FIRST_BOXES = new Set(["ftyp", "moov", "mdat", "free", "skip", "wide", "pnot"]);
/** Boxes looked at per level before giving up on a file that never reaches `moov`. */
const MAX_BOXES = 10_000;

const EBML_MAGIC = 0x1a45dfa3;
const MKV = { segment: 0x18538067, info: 0x1549a966, timecodeScale: 0x2ad7b1, duration: 0x4489 };
/** WebM and Matroska put Info in front of the media; this much of the file is read for it. */
const EBML_HEAD_BYTES = 256 * 1024;

/** The recording's length in seconds (to the millisecond), or null when its header doesn't say. */
export async function mediaDurationSec(filePath: string): Promise<number | null> {
  let file: FileHandle | null = null;
  try {
    file = await open(filePath, "r");
    const { size } = await file.stat();
    const head = await readAt(file, 0, 12);
    if (head.length < 8) return null;
    const seconds =
      head.readUInt32BE(0) === EBML_MAGIC
        ? ebmlDuration(await readAt(file, 0, Math.min(size, EBML_HEAD_BYTES)))
        : ISO_FIRST_BOXES.has(head.toString("latin1", 4, 8))
          ? await isoDuration(file, size)
          : null;
    return seconds !== null && Number.isFinite(seconds) && seconds > 0
      ? Math.round(seconds * 1000) / 1000
      : null;
  } catch {
    return null;
  } finally {
    await file?.close().catch(() => undefined);
  }
}

async function readAt(file: FileHandle, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await file.read(buffer, 0, length, position);
  return buffer.subarray(0, bytesRead);
}

/* ── MP4, MOV, M4A ── */

/** The body of the first `type` box between `start` and `end` (moov may sit after mdat). */
async function findBox(
  file: FileHandle,
  start: number,
  end: number,
  type: string,
): Promise<{ body: number; end: number } | null> {
  let at = start;
  for (let seen = 0; at + 8 <= end && seen < MAX_BOXES; seen++) {
    const head = await readAt(file, at, 16);
    if (head.length < 8) return null;
    let size = head.readUInt32BE(0);
    let header = 8;
    if (size === 1) {
      // A 64-bit size follows the type (large mdat boxes).
      if (head.length < 16) return null;
      size = Number(head.readBigUInt64BE(8));
      header = 16;
    } else if (size === 0) {
      size = end - at; // the box runs to the end of its parent
    }
    if (size < header) return null;
    if (head.toString("latin1", 4, 8) === type) return { body: at + header, end: at + size };
    at += size;
  }
  return null;
}

async function isoDuration(file: FileHandle, size: number): Promise<number | null> {
  const moov = await findBox(file, 0, size, "moov");
  const mvhd = moov ? await findBox(file, moov.body, Math.min(moov.end, size), "mvhd") : null;
  if (!mvhd) return null;
  const header = await readAt(file, mvhd.body, 32);
  // Version 1 has 64-bit times: version and flags (4), created (8), modified (8), timescale (4), duration (8).
  const wide = header[0] === 1;
  if (header.length < (wide ? 32 : 20)) return null;
  const timescale = header.readUInt32BE(wide ? 20 : 12);
  const duration = wide ? header.readBigUInt64BE(24) : BigInt(header.readUInt32BE(16));
  // All ones means the length is unknown.
  const unknown = wide ? 0xffffffffffffffffn : 0xffffffffn;
  if (timescale === 0 || duration === unknown) return null;
  return Number(duration) / timescale;
}

/* ── WebM, Matroska ── */

/** An EBML variable-length number at `at`: its byte length and value (an id keeps its marker bit). */
function readVint(
  buffer: Buffer,
  at: number,
  keepMarker: boolean,
): { length: number; value: number; unknown: boolean } | null {
  const first = buffer[at];
  if (first === undefined || first === 0) return null;
  const length = Math.clz32(first) - 23;
  if (length > 8 || at + length > buffer.length) return null;
  let value = keepMarker ? first : first & (0xff >> length);
  let allOnes = value === 0xff >> length;
  for (let i = 1; i < length; i++) {
    const byte = buffer[at + i]!;
    value = value * 256 + byte;
    allOnes &&= byte === 0xff;
  }
  return { length, value, unknown: !keepMarker && allOnes };
}

/** Seconds from the segment's Info: Duration counts TimecodeScale nanoseconds (1 ms by default). */
function ebmlDuration(buffer: Buffer): number | null {
  let at = 0;
  let end = buffer.length;
  while (at < end) {
    const id = readVint(buffer, at, true);
    const size = id && readVint(buffer, at + id.length, false);
    if (!id || !size) return null;
    const body = at + id.length + size.length;
    if (id.value === MKV.segment) {
      // Step into the segment (its size may be unknown while a recording is still being written).
      at = body;
      end = size.unknown ? buffer.length : Math.min(buffer.length, body + size.value);
      continue;
    }
    if (id.value === MKV.info) return infoDuration(buffer, body, Math.min(end, body + size.value));
    // Anything else before Info (the EBML header, SeekHead, Void) is skipped; a cluster of unknown
    // size means the media started without an Info to read.
    if (size.unknown) return null;
    at = body + size.value;
  }
  return null;
}

function infoDuration(buffer: Buffer, start: number, end: number): number | null {
  let scale = 1_000_000;
  let duration: number | null = null;
  let at = start;
  while (at < end) {
    const id = readVint(buffer, at, true);
    const size = id && readVint(buffer, at + id.length, false);
    if (!id || !size || size.unknown) return null;
    const body = at + id.length + size.length;
    if (body + size.value > buffer.length) return null;
    if (id.value === MKV.timecodeScale && size.value >= 1 && size.value <= 6) {
      scale = buffer.readUIntBE(body, size.value);
    } else if (id.value === MKV.duration && (size.value === 4 || size.value === 8)) {
      duration = size.value === 4 ? buffer.readFloatBE(body) : buffer.readDoubleBE(body);
    }
    at = body + size.value;
  }
  return duration === null ? null : (duration * scale) / 1e9;
}
