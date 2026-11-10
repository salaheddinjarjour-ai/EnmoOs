import { z } from "zod";
import { TranscriptStatus, UploadKind, UploadStatus } from "../enums";
import { Id, IsoDateTime, NamedRef } from "./common";

/*
 * Uploads and transcripts (Phase 2, unit B): raw footage, voice notes, brand files and references,
 * sent over tus (resumable, under /v1/uploads/tus) and then read as text by the agents. The type
 * and size limits live here so the uploader can refuse a file before sending a byte and the API
 * enforces the very same table.
 */

const MB = 1024 * 1024;
const GB = 1024 * MB;

/** UPLOAD_MAX_BYTES unless the environment says otherwise: 5 GB is the most R2 takes in one PUT. */
export const UPLOAD_DEFAULT_MAX_BYTES = 5 * GB;

const VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm", "video/x-matroska"] as const;
const AUDIO_TYPES = [
  "audio/mpeg",
  "audio/mp4",
  "audio/x-m4a",
  "audio/aac",
  "audio/ogg",
  "audio/wav",
  "audio/x-wav",
  "audio/webm",
  "audio/flac",
] as const;
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
/**
 * Documents the onboarding readers turn into text (roadmap item 2): Word, PowerPoint and Excel
 * files, spreadsheets exported as CSV, and plain text. Legacy .doc/.xls/.ppt are not read.
 */
export const DOCUMENT_TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/csv",
  "text/plain",
  "text/markdown",
] as const;

/** What each kind of upload may be, and how large (before the global UPLOAD_MAX_BYTES cap). */
export const UPLOAD_LIMITS = {
  FOOTAGE: { types: VIDEO_TYPES, maxBytes: UPLOAD_DEFAULT_MAX_BYTES },
  VOICE_NOTE: { types: AUDIO_TYPES, maxBytes: 200 * MB },
  BRAND_FILE: { types: [...IMAGE_TYPES, ...DOCUMENT_TYPES], maxBytes: 100 * MB },
  REFERENCE: {
    types: [...IMAGE_TYPES, ...DOCUMENT_TYPES, ...VIDEO_TYPES, ...AUDIO_TYPES],
    maxBytes: UPLOAD_DEFAULT_MAX_BYTES,
  },
} as const satisfies Record<UploadKind, { types: readonly string[]; maxBytes: number }>;

/** The kinds the transcription job reads. */
export const TRANSCRIBED_UPLOAD_KINDS: readonly UploadKind[] = ["FOOTAGE", "VOICE_NOTE"];

/** "audio/webm;codecs=opus" → "audio/webm": what a browser's MediaRecorder reports, minus the codec. */
export function uploadMimeEssence(mimeType: string): string {
  return mimeType.split(";")[0]!.trim().toLowerCase();
}

export type UploadRefusal =
  | { code: "TYPE"; message: string }
  | { code: "EMPTY"; message: string }
  | { code: "TOO_LARGE"; message: string };

function sizeLabel(bytes: number): string {
  return bytes >= GB ? `${(bytes / GB).toFixed(1)} GB` : `${Math.round(bytes / MB)} MB`;
}

export function uploadKindLabel(kind: UploadKind): string {
  switch (kind) {
    case "FOOTAGE":
      return "footage file";
    case "VOICE_NOTE":
      return "voice note";
    case "BRAND_FILE":
      return "brand file";
    case "REFERENCE":
      return "reference file";
  }
}

/** Why a file of this kind, type and size can't be uploaded; null when it can. */
export function refuseUpload(
  kind: UploadKind,
  mimeType: string,
  bytes: number,
  maxBytes: number = UPLOAD_DEFAULT_MAX_BYTES,
): UploadRefusal | null {
  const limit = UPLOAD_LIMITS[kind];
  if (!(limit.types as readonly string[]).includes(uploadMimeEssence(mimeType))) {
    return {
      code: "TYPE",
      message: `A ${uploadKindLabel(kind)} can't be ${mimeType ? `a ${mimeType} file` : "a file of that type"}`,
    };
  }
  if (bytes <= 0) return { code: "EMPTY", message: "That file is empty" };
  const cap = Math.min(limit.maxBytes, maxBytes);
  if (bytes > cap) {
    return {
      code: "TOO_LARGE",
      message: `That file is ${sizeLabel(bytes)}; a ${uploadKindLabel(kind)} can be at most ${sizeLabel(cap)}`,
    };
  }
  return null;
}

/** The tus `Upload-Metadata` of a new upload (plus the standard `filename` and `filetype`). */
export const UploadTusMetadata = z.object({
  clientId: Id,
  kind: UploadKind,
  filename: z.string().trim().min(1).max(255),
  filetype: z.string().trim().min(1).max(127),
  campaignId: Id.optional(),
  note: z.string().trim().max(2000).optional(),
});
export type UploadTusMetadata = z.infer<typeof UploadTusMetadata>;

/** Where the tus endpoint sits, relative to the API origin. */
export const UPLOAD_TUS_PATH = "/v1/uploads/tus";

/* ── Transcripts ── */

export const TranscriptWord = z.object({
  startMs: z.int().min(0),
  endMs: z.int().min(0),
  text: z.string(),
});
export type TranscriptWord = z.infer<typeof TranscriptWord>;

/** Transcript.segments as stored: one stretch of speech, with its words when the provider timed them. */
export const TranscriptSegment = z.object({
  startMs: z.int().min(0),
  endMs: z.int().min(0),
  text: z.string(),
  words: z.array(TranscriptWord).default([]),
});
export type TranscriptSegment = z.infer<typeof TranscriptSegment>;

export const TranscriptDto = z.object({
  id: Id,
  uploadId: Id,
  status: TranscriptStatus,
  /** BCP-47, as detected or asked for ("ar", "en"). */
  language: z.string().nullable(),
  text: z.string(),
  segments: z.array(TranscriptSegment),
  provider: z.string(),
  error: z.string().nullable(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type TranscriptDto = z.infer<typeof TranscriptDto>;

export const TRANSCRIPT_SNIPPET_LENGTH = 240;

/** The transcript as a list shows it: status and the first words, never the whole text. */
export const TranscriptSummaryDto = z.object({
  status: TranscriptStatus,
  language: z.string().nullable(),
  snippet: z.string(),
  error: z.string().nullable(),
  /**
   * Who wrote it (TranscriptDto.provider): "mock" text is a sample, and the shelf says so.
   * Optional so a web app deployed before its API still reads the older list.
   */
  provider: z.string().optional(),
});
export type TranscriptSummaryDto = z.infer<typeof TranscriptSummaryDto>;

/* ── Uploads ── */

export const UploadDto = z.object({
  id: Id,
  clientId: Id,
  campaignId: Id.nullable(),
  kind: UploadKind,
  status: UploadStatus,
  fileName: z.string(),
  mimeType: z.string(),
  /** The size the uploader declared; the stored size once READY. */
  bytes: z.number().int().min(0),
  durationSec: z.number().nullable(),
  width: z.int().nullable(),
  height: z.int().nullable(),
  /**
   * Once READY, the API path that serves the file (uploadFilePath), never a storage link; the web
   * app resolves it against the API's address. Null before that.
   */
  url: z.string().nullable(),
  /** Reserved: uploads have no poster file, so this is always null. */
  posterUrl: z.string().nullable(),
  note: z.string(),
  error: z.string().nullable(),
  createdBy: NamedRef.nullable(),
  archivedAt: IsoDateTime.nullable(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
  /** Footage and voice notes only; null for the other kinds. */
  transcript: TranscriptSummaryDto.nullable(),
});
export type UploadDto = z.infer<typeof UploadDto>;

export const UPLOAD_PAGE_MAX = 200;
export const UPLOAD_PAGE_DEFAULT = 50;

export const UploadListQuery = z.object({
  clientId: Id.optional(),
  campaignId: Id.optional(),
  kind: UploadKind.optional(),
  status: UploadStatus.optional(),
  includeArchived: z.stringbool().default(false),
  limit: z.coerce.number().int().min(1).max(UPLOAD_PAGE_MAX).default(UPLOAD_PAGE_DEFAULT),
});
export type UploadListQuery = z.infer<typeof UploadListQuery>;

export const UploadListResponse = z.object({ items: z.array(UploadDto) });
export type UploadListResponse = z.infer<typeof UploadListResponse>;

/** Detail routes take the client the screen is showing, so an id from another client is a 404. */
export const UploadDetailQuery = z.object({ clientId: Id.optional() });
export type UploadDetailQuery = z.infer<typeof UploadDetailQuery>;

/** GET /v1/uploads/:id/file: `?download=1` asks the browser to save it instead of playing it. */
export const UploadFileQuery = UploadDetailQuery.extend({
  download: z.stringbool().default(false),
});
export type UploadFileQuery = z.infer<typeof UploadFileQuery>;

/**
 * Where an upload's bytes are served (UploadDto.url). Uploads are private: there is no storage
 * link, only this API path, which needs a signed-in team member and understands byte ranges.
 */
export function uploadFilePath(id: string): string {
  return `/v1/uploads/${encodeURIComponent(id)}/file`;
}

export const UploadNoteBody = z.object({ note: z.string().trim().max(2000) });
export type UploadNoteBody = z.infer<typeof UploadNoteBody>;

/** POST /v1/uploads/:id/transcribe: the language to expect, when the team knows it ("ar"). */
export const TranscribeUploadBody = z.object({
  language: z
    .string()
    .trim()
    .regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/, "Use a language code such as ar or en")
    .nullable()
    .default(null),
});
export type TranscribeUploadBody = z.infer<typeof TranscribeUploadBody>;
