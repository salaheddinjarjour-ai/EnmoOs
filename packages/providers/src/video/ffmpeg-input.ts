import { open } from "node:fs/promises";

/*
 * What ffmpeg may be asked to open when the bytes came from an upload. Only the declared type of
 * an upload is checked when it arrives, so the file can be anything. ffmpeg works out a file's
 * format from its content and, left alone, will follow playlists and concat scripts to other
 * files and URLs. So every ffmpeg call on uploaded media (a) reads a local file only, (b) is
 * allowed the demuxers its declared type can legitimately need, nothing else, and (c) is not
 * started at all on a file that is plainly a playlist or text.
 */

/** Input options that make ffmpeg open local files only (no http, tcp, rtmp, concat's urls...). */
export const LOCAL_FILES_ONLY = ["-protocol_whitelist", "file"] as const;

const MP4_FAMILY = "mov,mp4,m4a,3gp,3g2,mj2";
const MATROSKA_FAMILY = "matroska,webm";

/** The ffmpeg demuxers each allow-listed upload type can be. */
const DEMUXERS_BY_TYPE: Readonly<Record<string, string>> = {
  "video/mp4": MP4_FAMILY,
  "video/quicktime": MP4_FAMILY,
  "audio/mp4": MP4_FAMILY,
  "audio/x-m4a": MP4_FAMILY,
  "video/webm": MATROSKA_FAMILY,
  "video/x-matroska": MATROSKA_FAMILY,
  "audio/webm": MATROSKA_FAMILY,
  "audio/mpeg": "mp3",
  "audio/aac": "aac",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/flac": "flac",
};

/** Every container above: for a type this table doesn't know, which still never includes hls or concat. */
const ALL_MEDIA_DEMUXERS = [...new Set(Object.values(DEMUXERS_BY_TYPE).join(",").split(","))].join(
  ",",
);

/** The comma-separated demuxer names for `-format_whitelist` for a declared type ("video/mp4;codecs=..." ok). */
export function demuxersFor(mimeType: string): string {
  const essence = mimeType.split(";")[0]!.trim().toLowerCase();
  return DEMUXERS_BY_TYPE[essence] ?? ALL_MEDIA_DEMUXERS;
}

/**
 * The options to put right before `-i <file>`: local files only, and only the demuxers the type
 * allows. `anyMedia` is the retry for a file whose real container is not the one its declared type
 * implies (an m4a declared audio/mpeg): every media container, still a closed list, still never a
 * playlist, concat, dash or image-sequence format.
 */
export function safeInputArgs(mimeType: string, options: { anyMedia?: boolean } = {}): string[] {
  return [
    ...LOCAL_FILES_ONLY,
    "-format_whitelist",
    options.anyMedia ? ALL_MEDIA_DEMUXERS : demuxersFor(mimeType),
  ];
}

/** Whether a retry with every media container could read more than the declared type's list does. */
export function canWidenInput(mimeType: string): boolean {
  return demuxersFor(mimeType) !== ALL_MEDIA_DEMUXERS;
}

/** ffmpeg's refusal of an input whose container is not on the `-format_whitelist`. */
export function refusedByFormatWhitelist(error: unknown): boolean {
  return error instanceof Error && /not on whitelist/i.test(error.message);
}

/** How much of the start of a file is looked at. */
const SNIFF_BYTES = 2048;

const PLAYLIST_MARKERS = [/^\s*#EXTM3U/i, /^\s*ffconcat\b/i, /^\s*#EXTINF/i, /^\s*<\?xml/i];

/**
 * Why this file should not be handed to ffmpeg, or null when it may be: it is empty, a playlist or
 * concat script (`#EXTM3U`, `ffconcat`), or plain text. Real audio and video always have bytes that
 * no text has (NUL, controls or invalid UTF-8) in their first couple of kilobytes.
 */
export async function whyNotMedia(filePath: string): Promise<string | null> {
  const file = await open(filePath, "r");
  let head: Buffer;
  try {
    const buffer = Buffer.alloc(SNIFF_BYTES);
    const { bytesRead } = await file.read(buffer, 0, SNIFF_BYTES, 0);
    head = buffer.subarray(0, bytesRead);
  } finally {
    await file.close();
  }
  if (head.length === 0) return "This file is empty.";
  const decoded = head.toString("utf8");
  const text = decoded.charCodeAt(0) === 0xfeff ? decoded.slice(1) : decoded; // a byte order mark
  if (PLAYLIST_MARKERS.some((marker) => marker.test(text))) {
    return "This file is a playlist or a script, not audio or video, so it was not opened.";
  }
  if (looksLikeText(head)) {
    return "This file is plain text, not audio or video, so it was not opened.";
  }
  return null;
}

function looksLikeText(head: Buffer): boolean {
  for (const byte of head) {
    // NUL and the control characters text never contains (tab, line feed, form feed, CR are text).
    if (byte < 0x20 && byte !== 0x09 && byte !== 0x0a && byte !== 0x0c && byte !== 0x0d) {
      return false;
    }
  }
  try {
    // `stream` forgives a character cut in two at the end of what was read.
    new TextDecoder("utf-8", { fatal: true }).decode(head, { stream: true });
    return true;
  } catch {
    return false;
  }
}
