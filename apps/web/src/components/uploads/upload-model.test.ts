import { TranscriptSummaryDto, type UploadDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  briefTextFromTranscript,
  formatBytes,
  footageProtectionLine,
  formatClock,
  isInterrupted,
  isTranscribing,
  kindForFile,
  percent,
  recorderMimeType,
  recordingFileName,
  refusalFor,
  sampleTranscriptLine,
  taskLine,
  tasksReducer,
  tusMetadata,
  uploadStatus,
  visibleTasks,
  voiceNoteUse,
  type UploadTask,
} from "./upload-model";

const MB = 1024 * 1024;

const task = (overrides: Partial<UploadTask> = {}): UploadTask => ({
  key: "t1",
  fileName: "raw.mp4",
  kind: "FOOTAGE",
  total: 100 * MB,
  sent: 0,
  state: "uploading",
  uploadId: null,
  resumed: false,
  error: null,
  ...overrides,
});

const row = (overrides: Partial<UploadDto> = {}): UploadDto => ({
  id: "u1",
  clientId: "c1",
  campaignId: null,
  kind: "VOICE_NOTE",
  status: "READY",
  fileName: "note.webm",
  mimeType: "audio/webm",
  bytes: 1024,
  durationSec: 83,
  width: null,
  height: null,
  url: "http://x/y",
  posterUrl: null,
  note: "",
  error: null,
  createdBy: { id: "m1", name: "Moe" },
  archivedAt: null,
  createdAt: "2026-10-11T10:00:00.000Z",
  updatedAt: "2026-10-11T10:00:00.000Z",
  transcript: null,
  ...overrides,
});

describe("formatting", () => {
  it("writes sizes and clocks the way people read them", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(200 * MB)).toBe("200 MB");
    expect(formatBytes(5 * 1024 * MB)).toBe("5.0 GB");
    expect(formatClock(83_000)).toBe("1:23");
    expect(formatClock(3_725_000)).toBe("1:02:05");
    expect(formatClock(-5)).toBe("0:00");
  });
});

describe("picking a file", () => {
  it("chooses the kind from the type", () => {
    expect(kindForFile({ type: "video/quicktime" })).toBe("FOOTAGE");
    expect(kindForFile({ type: "audio/webm" })).toBe("VOICE_NOTE");
    expect(kindForFile({ type: "image/png" })).toBe("BRAND_FILE");
    expect(kindForFile({ type: "application/zip" })).toBeNull();
  });

  it("says why a file can't go, with the same words the API uses", () => {
    expect(refusalFor({ type: "audio/mpeg", size: MB }, "FOOTAGE")).toMatch(/can't be/);
    expect(refusalFor({ type: "audio/mpeg", size: 300 * MB }, "VOICE_NOTE")).toMatch(
      /at most 200 MB/,
    );
    expect(refusalFor({ type: "video/mp4", size: 200 * MB }, "FOOTAGE")).toBeNull();
  });

  it("sends the tus metadata the API reads, and the campaign only when there is one", () => {
    expect(
      tusMetadata({
        clientId: "c1",
        kind: "VOICE_NOTE",
        fileName: "a.webm",
        fileType: "audio/webm",
      }),
    ).toEqual({ clientId: "c1", kind: "VOICE_NOTE", filename: "a.webm", filetype: "audio/webm" });
    expect(
      tusMetadata({
        clientId: "c1",
        kind: "FOOTAGE",
        fileName: "a.mp4",
        fileType: "video/mp4",
        campaignId: "k1",
      }).campaignId,
    ).toBe("k1");
  });
});

describe("recording", () => {
  it("takes the first type the browser records, speech-friendly ones first", () => {
    expect(recorderMimeType((type) => type === "audio/mp4")).toBe("audio/mp4");
    expect(recorderMimeType(() => true)).toBe("audio/webm;codecs=opus");
    expect(recorderMimeType(() => false)).toBeNull();
  });

  it("names a recording by when it was made, with an extension that matches its type", () => {
    const at = new Date(2026, 9, 11, 14, 5);
    expect(recordingFileName("audio/webm;codecs=opus", at)).toBe(
      "Voice note 2026-10-11 14.05.webm",
    );
    expect(recordingFileName("audio/mp4", at)).toBe("Voice note 2026-10-11 14.05.m4a");
  });
});

describe("the queue of uploads in flight", () => {
  it("follows an upload from first byte to stored", () => {
    let tasks = tasksReducer([], { type: "add", task: task() });
    tasks = tasksReducer(tasks, { type: "created", key: "t1", uploadId: "u1" });
    tasks = tasksReducer(tasks, { type: "progress", key: "t1", sent: 25 * MB, total: 100 * MB });
    expect(tasks[0]).toMatchObject({ uploadId: "u1", sent: 25 * MB, state: "uploading" });
    expect(taskLine(tasks[0]!)).toBe("25.0 MB of 100 MB · 25%");

    tasks = tasksReducer(tasks, { type: "paused", key: "t1" });
    expect(taskLine(tasks[0]!)).toBe("Paused at 25%");
    tasks = tasksReducer(tasks, { type: "continued", key: "t1" });
    tasks = tasksReducer(tasks, { type: "sent", key: "t1" });
    expect(tasks[0]).toMatchObject({ state: "finishing", sent: 100 * MB });
    expect(taskLine(tasks[0]!)).toBe("Saving the file…");
  });

  it("says when it picked an interrupted upload up again, and keeps a failure's reason", () => {
    let tasks = tasksReducer([], { type: "add", task: task({ sent: 60 * MB }) });
    tasks = tasksReducer(tasks, { type: "resumed", key: "t1" });
    expect(taskLine(tasks[0]!)).toMatch(/^Continuing · /);
    tasks = tasksReducer(tasks, { type: "failed", key: "t1", error: "That file is too large" });
    expect(tasks[0]).toMatchObject({ state: "failed", error: "That file is too large" });
    expect(tasksReducer(tasks, { type: "remove", key: "t1" })).toEqual([]);
  });

  it("adding the same file again replaces its task instead of doubling it", () => {
    const once = tasksReducer([], { type: "add", task: task() });
    expect(tasksReducer(once, { type: "add", task: task({ sent: 5 }) })).toHaveLength(1);
  });

  it("hides a task once the server shows its row as stored, but never a failure", () => {
    const tasks = [
      task({ key: "a", uploadId: "u1", state: "finishing" }),
      task({ key: "b", uploadId: "u2", state: "finishing" }),
      task({ key: "c", state: "failed", error: "no" }),
      task({ key: "d" }),
    ];
    const uploads = [
      { id: "u1", status: "READY" as const },
      { id: "u2", status: "UPLOADING" as const },
    ];
    expect(visibleTasks(tasks, uploads).map((t) => t.key)).toEqual(["b", "c", "d"]);
  });

  it("computes percentages without dividing by nothing", () => {
    expect(percent(0, 0)).toBe(0);
    expect(percent(50, 100)).toBe(50);
    expect(percent(101, 100)).toBe(100);
  });
});

describe("rows of the shelf", () => {
  it("reads the state of the file and then of its transcript", () => {
    expect(uploadStatus(row({ status: "UPLOADING" }))).toEqual({
      label: "Uploading",
      tone: "warning",
    });
    expect(uploadStatus(row({ status: "FAILED" })).label).toBe("Failed");
    expect(uploadStatus(row()).label).toBe("Ready");
    const withTranscript = (status: "QUEUED" | "RUNNING" | "READY" | "FAILED") =>
      row({ transcript: { status, language: "ar", snippet: "", error: null, provider: "openai" } });
    expect(uploadStatus(withTranscript("QUEUED")).label).toBe("Waiting to transcribe");
    expect(uploadStatus(withTranscript("RUNNING")).label).toBe("Transcribing");
    expect(uploadStatus(withTranscript("READY"))).toEqual({
      label: "Transcribed",
      tone: "positive",
    });
    expect(uploadStatus(withTranscript("FAILED")).tone).toBe("negative");
  });

  it("calls the mock's transcript a sample, on the badge and in a line of its own", () => {
    const transcript = {
      status: "READY",
      language: "en",
      snippet: "Welcome to the shop, today we are showing the new collection.",
      error: null,
      provider: "mock",
    } as const;
    expect(uploadStatus(row({ transcript }))).toEqual({
      label: "Sample transcript",
      tone: "warning",
    });
    expect(sampleTranscriptLine(transcript)).toBe(
      "Sample text made without a transcription service, not what was said.",
    );
    // A real service's transcript, and a sample that isn't written yet, need no such line.
    expect(sampleTranscriptLine({ ...transcript, provider: "openai" })).toBeNull();
    expect(sampleTranscriptLine({ ...transcript, status: "QUEUED" })).toBeNull();
    expect(sampleTranscriptLine(null)).toBeNull();
  });

  it("reads an older API's list, which doesn't say who wrote a transcript", () => {
    const older = { status: "READY", language: "en", snippet: "Hello", error: null };
    const transcript = TranscriptSummaryDto.parse(older);
    // Not known is not called a sample: the shelf loads, without the badge.
    expect(sampleTranscriptLine(transcript)).toBeNull();
    expect(uploadStatus(row({ transcript })).label).toBe("Transcribed");
  });

  it("makes using a sample transcript in the brief the second choice, and says what it is", () => {
    const transcript = { status: "READY", provider: "mock" } as const;
    expect(voiceNoteUse(transcript)).toEqual({
      label: "Use the sample anyway",
      variant: "secondary",
    });
    expect(voiceNoteUse({ ...transcript, provider: "openai" })).toEqual({
      label: "Use in the brief",
      variant: "primary",
    });
  });

  it("keeps asking while an upload or its transcript is not done", () => {
    expect(isTranscribing(row({ status: "UPLOADING" }))).toBe(true);
    expect(
      isTranscribing(
        row({
          transcript: {
            status: "RUNNING",
            language: null,
            snippet: "",
            error: null,
            provider: "mock",
          },
        }),
      ),
    ).toBe(true);
    expect(
      isTranscribing(
        row({
          transcript: {
            status: "READY",
            language: "ar",
            snippet: "",
            error: null,
            provider: "mock",
          },
        }),
      ),
    ).toBe(false);
    expect(isTranscribing(row())).toBe(false);
  });

  it("calls an unfinished upload nobody is sending interrupted", () => {
    expect(isInterrupted({ id: "u1", status: "UPLOADING" }, new Set())).toBe(true);
    expect(isInterrupted({ id: "u1", status: "UPLOADING" }, new Set(["u1"]))).toBe(false);
    expect(isInterrupted({ id: "u1", status: "READY" }, new Set())).toBe(false);
  });
});

describe("briefTextFromTranscript", () => {
  it("tidies the spacing and keeps the words (Arabic included)", () => {
    expect(briefTextFromTranscript("  مرحبا   بكم \n\n هذا  اختبار ")).toBe(
      "مرحبا بكم\nهذا اختبار",
    );
  });
});

describe("footageProtectionLine", () => {
  it("says so, quietly, only when footage is not private", () => {
    expect(footageProtectionLine({ footagePrivate: false })).toBe(
      "Recordings are protected only by their link until a private bucket is set.",
    );
    expect(footageProtectionLine({ footagePrivate: true })).toBeNull();
  });

  it("says nothing while the runtime is still loading", () => {
    expect(footageProtectionLine(undefined)).toBeNull();
    expect(footageProtectionLine(null)).toBeNull();
  });
});
