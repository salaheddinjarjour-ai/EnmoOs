import { intlLocale, isArabic, t, apart } from "@/i18n";
import {
  DOCUMENT_TYPES,
  type TranscriptSegment,
  type TranscriptSummaryDto,
  type UploadDto,
  type UploadKind,
} from "@enmo/shared";
import { refuseUpload } from "@/i18n/shared";

/*
 * Pure logic of the uploader and the Footage shelf (Phase 2, unit B): which kind a picked file is,
 * the tus metadata, the queue of uploads in flight (a reducer), what each row says, and how a
 * transcript reads. Nothing here touches the browser, so it is tested on its own.
 */

/**
 * One PATCH per 8 MB. In production the Cloudflare Worker in front of the API buffers each request
 * body, so a chunk must stay small; a dropped connection also only loses the chunk in flight.
 */
export const TUS_CHUNK_BYTES = 8 * 1024 * 1024;

export type SizeUnit = "B" | "KB" | "MB" | "GB" | "TB";

/** "3.3 MB", with the unit in the app's language. */
export function sizeLabel(size: number | string, unit: SizeUnit): string {
  switch (unit) {
    case "B":
      return t("{size} B", { size });
    case "KB":
      return t("{size} KB", { size });
    case "MB":
      return t("{size} MB", { size });
    case "GB":
      return t("{size} GB", { size });
    case "TB":
      return t("{size} TB", { size });
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return sizeLabel(bytes, "B");
  const units = ["KB", "MB", "GB", "TB"] as const satisfies readonly SizeUnit[];
  let value = bytes;
  let unit = -1;
  do {
    value /= 1024;
    unit += 1;
  } while (value >= 1024 && unit < units.length - 1);
  return sizeLabel(value >= 100 ? Math.round(value) : value.toFixed(1), units[unit]!);
}

/** 83_000 ms → "1:23"; 3_725_000 ms → "1:02:05". */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`
    : `${minutes}:${seconds}`;
}

const TYPE_BY_EXTENSION: Readonly<Record<string, string>> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv",
  txt: "text/plain",
  md: "text/markdown",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mkv: "video/x-matroska",
  mp3: "audio/mpeg",
  m4a: "audio/x-m4a",
  wav: "audio/wav",
  ogg: "audio/ogg",
  flac: "audio/flac",
};

/**
 * The type a picked file is sent as. Browsers leave some files untyped (.md, .mkv) and Windows
 * reports a CSV as an Excel type, so for those the extension knows better than `file.type`.
 */
export function fileTypeOf(file: { name?: string; type: string }): string {
  const type = file.type.toLowerCase();
  const extension = (file.name ?? "").toLowerCase().split(".").pop() ?? "";
  const byExtension = TYPE_BY_EXTENSION[extension];
  if (!type || type === "application/octet-stream" || type === "application/vnd.ms-excel") {
    return byExtension ?? type;
  }
  return type;
}

/** What a picked file is for, from its type; null for a type no kind takes. */
export function kindForFile(file: { name?: string; type: string }): UploadKind | null {
  const type = fileTypeOf(file);
  if (type.startsWith("video/")) return "FOOTAGE";
  if (type.startsWith("audio/")) return "VOICE_NOTE";
  if (type.startsWith("image/") || (DOCUMENT_TYPES as readonly string[]).includes(type)) {
    return "BRAND_FILE";
  }
  return null;
}

/** The first type the browser's recorder supports, best for speech first; null when none does. */
export function recorderMimeType(isSupported: (type: string) => boolean): string | null {
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
  return candidates.find(isSupported) ?? null;
}

/** "Voice note 2026-10-11 14.05.webm" for a recording that has no name of its own. */
export function recordingFileName(mimeType: string, at: Date): string {
  const part = (n: number) => String(n).padStart(2, "0");
  const stamp = `${at.getFullYear()}-${part(at.getMonth() + 1)}-${part(at.getDate())} ${part(at.getHours())}.${part(at.getMinutes())}`;
  const essence = mimeType.split(";")[0]!.trim().toLowerCase();
  const extension = essence === "audio/mp4" ? "m4a" : essence === "audio/ogg" ? "ogg" : "webm";
  // The extension stays out of the message: a Latin value there is wrapped in direction marks.
  return `${t("Voice note {stamp}", { stamp })}.${extension}`;
}

/** The Upload-Metadata of a new upload (the API reads exactly these keys). */
export function tusMetadata(input: {
  clientId: string;
  kind: UploadKind;
  fileName: string;
  fileType: string;
  campaignId?: string | null;
}): Record<string, string> {
  return {
    clientId: input.clientId,
    kind: input.kind,
    filename: input.fileName,
    filetype: input.fileType,
    ...(input.campaignId ? { campaignId: input.campaignId } : {}),
  };
}

/** Why this file can't be uploaded as this kind (the API enforces the same table); null if it can. */
export function refusalFor(
  file: { name?: string; type: string; size: number },
  kind: UploadKind,
): string | null {
  return refuseUpload(kind, fileTypeOf(file), file.size)?.message ?? null;
}

/* ── The queue of uploads in flight ── */

export type TaskState = "uploading" | "paused" | "finishing" | "failed";

export interface UploadTask {
  /** Local, stable for the life of the page; the server's id arrives with the first response. */
  key: string;
  fileName: string;
  kind: UploadKind;
  total: number;
  sent: number;
  state: TaskState;
  /** Set once the server has created the row. */
  uploadId: string | null;
  /** Picked up again from an earlier visit. */
  resumed: boolean;
  error: string | null;
}

export type TaskAction =
  | { type: "add"; task: UploadTask }
  | { type: "progress"; key: string; sent: number; total: number }
  | { type: "created"; key: string; uploadId: string }
  | { type: "resumed"; key: string }
  | { type: "paused"; key: string }
  | { type: "continued"; key: string }
  | { type: "sent"; key: string }
  | { type: "failed"; key: string; error: string }
  | { type: "remove"; key: string };

function patch(tasks: readonly UploadTask[], key: string, change: Partial<UploadTask>) {
  return tasks.map((task) => (task.key === key ? { ...task, ...change } : task));
}

export function tasksReducer(tasks: readonly UploadTask[], action: TaskAction): UploadTask[] {
  switch (action.type) {
    case "add":
      return [...tasks.filter((task) => task.key !== action.task.key), action.task];
    case "progress":
      return patch(tasks, action.key, { sent: action.sent, total: action.total });
    case "created":
      return patch(tasks, action.key, { uploadId: action.uploadId });
    case "resumed":
      return patch(tasks, action.key, { resumed: true });
    case "paused":
      return patch(tasks, action.key, { state: "paused" });
    case "continued":
      return patch(tasks, action.key, { state: "uploading", error: null });
    case "sent":
      return tasks.map((task) =>
        task.key === action.key ? { ...task, state: "finishing", sent: task.total } : task,
      );
    case "failed":
      return patch(tasks, action.key, { state: "failed", error: action.error });
    case "remove":
      return tasks.filter((task) => task.key !== action.key);
  }
}

/** What the Footage shelf says when recordings sit in a public bucket (no R2_PRIVATE_BUCKET). */
export const FOOTAGE_NOT_PRIVATE_LINE = t(
  "Recordings are protected only by their link until a private bucket is set.",
);

/**
 * The one quiet line under the shelf's heading when footage is not private; null while the
 * runtime is still loading (no line flashes up) and when it is.
 */
export function footageProtectionLine(
  storage: { footagePrivate: boolean } | null | undefined,
): string | null {
  return storage && !storage.footagePrivate ? FOOTAGE_NOT_PRIVATE_LINE : null;
}

export function percent(sent: number, total: number): number {
  return total <= 0 ? 0 : Math.min(100, Math.floor((sent / total) * 100));
}

/**
 * The tasks still worth showing above the list: those whose row hasn't become READY or FAILED yet.
 * Once the server says a row is stored (or gave up on it) the list shows it instead.
 */
export function visibleTasks(
  tasks: readonly UploadTask[],
  uploads: readonly Pick<UploadDto, "id" | "status">[],
): UploadTask[] {
  return tasks.filter((task) => {
    if (task.state === "failed") return true;
    const row = task.uploadId ? uploads.find((upload) => upload.id === task.uploadId) : undefined;
    return !(row && row.status !== "UPLOADING");
  });
}

export function taskLine(task: UploadTask): string {
  switch (task.state) {
    case "uploading":
      return task.resumed
        ? t("Continuing · {sent} of {total} · {percent}%", {
            sent: formatBytes(task.sent),
            total: formatBytes(task.total),
            percent: percent(task.sent, task.total),
          })
        : t("{sent} of {total} · {percent}%", {
            sent: formatBytes(task.sent),
            total: formatBytes(task.total),
            percent: percent(task.sent, task.total),
          });
    case "paused":
      return t("Paused at {percent}%", { percent: percent(task.sent, task.total) });
    case "finishing":
      return t("Saving the file…");
    case "failed":
      return task.error ?? t("The upload stopped");
  }
}

/* ── Rows of the shelf ── */

export type RowTone = "neutral" | "muted" | "positive" | "warning" | "negative";

export function uploadStatus(upload: UploadDto): { label: string; tone: RowTone } {
  if (upload.status === "FAILED") return { label: t("Failed##upload"), tone: "negative" };
  if (upload.status === "UPLOADING") return { label: t("Uploading"), tone: "warning" };
  const transcript = upload.transcript;
  if (!transcript) return { label: t("Ready"), tone: "positive" };
  switch (transcript.status) {
    case "QUEUED":
      return { label: t("Waiting to transcribe"), tone: "muted" };
    case "RUNNING":
      return { label: t("Transcribing"), tone: "warning" };
    case "FAILED":
      return { label: t("Transcript failed"), tone: "negative" };
    case "READY":
      return isSampleTranscript(transcript)
        ? { label: t("Sample transcript"), tone: "warning" }
        : { label: t("Transcribed"), tone: "positive" };
  }
}

/*
 * Without a transcription service (TRANSCRIPTION_PROVIDER=mock) the API's stand-in writes sample
 * sentences without opening the file. Wherever such a transcript shows as ready, it says so, so
 * nobody cuts posts from words that were never said.
 */

/** An older API doesn't say who wrote a transcript; not known is not called a sample. */
type TranscriptSource = { status: TranscriptSummaryDto["status"]; provider?: string | undefined };

/** A finished transcript written by the stand-in, not by a transcription service. */
export function isSampleTranscript(transcript: TranscriptSource | null | undefined): boolean {
  return transcript?.status === "READY" && transcript.provider === "mock";
}

/** The line a sample transcript carries; null for a real one and for one not written yet. */
export function sampleTranscriptLine(
  transcript: TranscriptSource | null | undefined,
): string | null {
  return isSampleTranscript(transcript)
    ? t("Sample text made without a transcription service, not what was said.")
    : null;
}

/**
 * The button that puts a voice note's transcript in the brief: the first choice for a real one; for
 * a sample, the second, saying what it is, so invented sentences don't reach the brief in one click.
 */
export function voiceNoteUse(transcript: TranscriptSource | null | undefined): {
  label: string;
  variant: "primary" | "secondary";
} {
  return isSampleTranscript(transcript)
    ? { label: t("Use the sample anyway"), variant: "secondary" }
    : { label: t("Use in the brief"), variant: "primary" };
}

/** True while the transcript is still being made, so a screen keeps asking. */
export function isTranscribing(upload: Pick<UploadDto, "status" | "transcript">): boolean {
  if (upload.status === "UPLOADING") return true;
  return upload.transcript?.status === "QUEUED" || upload.transcript?.status === "RUNNING";
}

/** An unfinished row nobody in this page is sending: the user must choose the file again. */
export function isInterrupted(
  upload: Pick<UploadDto, "id" | "status">,
  activeIds: ReadonlySet<string>,
): boolean {
  return upload.status === "UPLOADING" && !activeIds.has(upload.id);
}

/** What an upload is, in a row that already reads as a file. */
const ROW_KIND: Readonly<Record<UploadKind, string>> = {
  FOOTAGE: t("footage##upload"),
  VOICE_NOTE: t("voice note##upload"),
  BRAND_FILE: t("brand##upload"),
  REFERENCE: t("reference##upload"),
};

export function uploadMeta(upload: UploadDto): string {
  const parts = [
    ROW_KIND[upload.kind],
    formatBytes(upload.bytes),
    upload.durationSec ? formatClock(upload.durationSec * 1000) : null,
    upload.createdBy?.name ?? null,
  ];
  return parts.filter(Boolean).map(apart).join(" · ");
}

/* ── Transcripts ── */

/** The language of a transcript: its code ("ar"), and in Arabic the language's own name. */
export function transcriptLanguage(code: string): string {
  if (!isArabic()) return code;
  try {
    return new Intl.DisplayNames([intlLocale()], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** One line per segment: "0:03  text". */
export function segmentLine(segment: Pick<TranscriptSegment, "startMs" | "text">): string {
  return `${formatClock(segment.startMs)}  ${segment.text}`;
}

/** The text a "Use in the brief" button puts in the composer: the transcript, tidied. */
export function briefTextFromTranscript(text: string): string {
  return text
    .split(/\n+/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}
