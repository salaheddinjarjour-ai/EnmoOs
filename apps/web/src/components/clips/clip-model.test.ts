import type { ClipCandidateDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  clipActions,
  clipBadge,
  clipLength,
  formatClipTime,
  isClipListBusy,
  keptCount,
  parseClipTime,
  pickLine,
  previewSrc,
  sampleClipLine,
  sampleClipsLine,
  scoreLabel,
  trimProblem,
} from "./clip-model";

const clip = (overrides: Partial<ClipCandidateDto> = {}): ClipCandidateDto => ({
  id: "k1",
  uploadId: "u1",
  clientId: "c1",
  rank: 1,
  startMs: 12_000,
  endMs: 40_000,
  title: "The new menu",
  hook: "We tested every price",
  reason: "It stands alone.",
  score: 8.4,
  status: "PROPOSED",
  url: null,
  posterUrl: null,
  durationSec: null,
  bytes: null,
  error: null,
  post: null,
  createdAt: "2026-10-11T00:00:00.000Z",
  updatedAt: "2026-10-11T00:00:00.000Z",
  ...overrides,
});

describe("times", () => {
  it("shows a time as minutes, seconds and tenths", () => {
    expect(formatClipTime(0)).toBe("0:00.0");
    expect(formatClipTime(83_400)).toBe("1:23.4");
    expect(formatClipTime(3_725_000)).toBe("1:02:05.0");
    expect(formatClipTime(-5)).toBe("0:00.0");
  });

  it("reads what a person types, and refuses what is not a time", () => {
    expect(parseClipTime("1:23.4")).toBe(83_400);
    expect(parseClipTime("83.4")).toBe(83_400);
    expect(parseClipTime(" 83 ")).toBe(83_000);
    expect(parseClipTime("1:02:05")).toBe(3_725_000);
    expect(parseClipTime("1:23,4")).toBe(83_400);
    for (const bad of ["", "abc", "1:2:3:4", "1.5:20", "-4", "1:", ":30", "12 s"]) {
      expect(parseClipTime(bad), bad).toBeNull();
    }
    expect(parseClipTime(formatClipTime(754_300))).toBe(754_300);
  });

  it("points the preview at the stretch with a media fragment, replacing an old one", () => {
    expect(previewSrc("https://files.example/u1.mp4", 12_345, 40_000)).toBe(
      "https://files.example/u1.mp4#t=12.345,40.000",
    );
    expect(previewSrc("https://files.example/u1.mp4#t=1,2", 5_000, 9_000)).toBe(
      "https://files.example/u1.mp4#t=5.000,9.000",
    );
  });

  it("says how long a clip runs, and its score", () => {
    expect(clipLength(12_000, 39_600)).toBe("28 s");
    expect(clipLength(0, 65_000)).toBe("1:05");
    expect(scoreLabel(8.43)).toBe("8.4 / 10");
    expect(scoreLabel(10)).toBe("10.0 / 10");
  });
});

describe("a clip's state", () => {
  it("labels every status and allows only what makes sense in it", () => {
    expect(clipBadge("PROPOSED").label).toBe("Suggested");
    expect(clipBadge("SELECTED").label).toBe("Kept");
    expect(clipBadge("READY").tone).toBe("positive");
    expect(clipBadge("FAILED").tone).toBe("negative");
    expect(clipActions("PROPOSED")).toEqual({ trim: true, keep: true, drop: true, restore: false });
    expect(clipActions("SELECTED")).toEqual({
      trim: true,
      keep: false,
      drop: true,
      restore: false,
    });
    expect(clipActions("RENDERING")).toEqual({
      trim: false,
      keep: false,
      drop: false,
      restore: false,
    });
    expect(clipActions("READY")).toEqual({ trim: true, keep: false, drop: true, restore: false });
    expect(clipActions("FAILED")).toEqual({ trim: true, keep: true, drop: true, restore: false });
    expect(clipActions("DISMISSED")).toEqual({
      trim: false,
      keep: false,
      drop: false,
      restore: true,
    });
  });

  it("marks each clip found in a sample transcript, whatever the recording's transcript is now", () => {
    // Picked from the mock's invented words; the recording was transcribed again since.
    const sample = clip({ transcriptProvider: "mock", status: "READY" });
    expect(sampleClipLine(sample)).toBe(
      "Found in a sample transcript, so its words and times don't match the recording.",
    );
    expect(sampleClipLine(clip({ transcriptProvider: "openai" }))).toBeNull();
    // An older API says nothing of it: not known is not called a sample.
    expect(sampleClipLine(clip())).toBeNull();
    expect(sampleClipsLine([clip({ transcriptProvider: "openai" }), sample])).toBe(
      "Some of these clips were found in a sample transcript, so their words and times don't match the recording.",
    );
    expect(sampleClipsLine([sample, sample])).toBe(
      "These clips were found in a sample transcript, so their words and times don't match the recording.",
    );
    expect(sampleClipsLine([clip({ transcriptProvider: "openai" })])).toBeNull();
    expect(sampleClipsLine([])).toBeNull();
  });

  it("counts the clips Render would cut", () => {
    expect(
      keptCount([
        clip(),
        clip({ status: "SELECTED" }),
        clip({ status: "SELECTED" }),
        clip({ status: "READY" }),
      ]),
    ).toBe(2);
  });
});

describe("trimming", () => {
  it("accepts a stretch within the limits and explains what is wrong with the rest", () => {
    expect(trimProblem(10_000, 40_000, 120_000)).toBeNull();
    expect(trimProblem(null, 40_000, null)).toMatch(/minutes and seconds/);
    expect(trimProblem(40_000, 10_000, null)).toMatch(/end after it starts/);
    expect(trimProblem(10_000, 11_000, null)).toMatch(/at least 3 seconds/);
    expect(trimProblem(0, 100_000, null)).toMatch(/at most 90 seconds/);
    expect(trimProblem(100_000, 130_000, 120_000)).toMatch(/recording is 2:00.0 long/);
  });
});

describe("the search", () => {
  it("reports where it stands, and an empty finished search", () => {
    expect(pickLine(null, 0)).toBeNull();
    expect(pickLine({ state: "QUEUED", message: null }, 0)).toMatch(/Waiting/);
    expect(pickLine({ state: "RUNNING", message: null }, 3)).toMatch(/Reading the transcript/);
    expect(pickLine({ state: "FAILED", message: "Today's AI budget is used up." }, 0)).toBe(
      "Today's AI budget is used up.",
    );
    expect(pickLine({ state: "DONE", message: "No clips found in this footage" }, 0)).toBe(
      "No clips found in this footage",
    );
    expect(pickLine({ state: "DONE", message: null }, 4)).toBeNull();
  });

  it("keeps asking while a search runs or a clip renders", () => {
    const base = { items: [clip()], pick: null };
    expect(isClipListBusy(undefined)).toBe(false);
    expect(isClipListBusy(base)).toBe(false);
    expect(isClipListBusy({ ...base, pick: { state: "RUNNING", message: null } })).toBe(true);
    expect(isClipListBusy({ ...base, pick: { state: "DONE", message: null } })).toBe(false);
    expect(isClipListBusy({ ...base, items: [clip({ status: "RENDERING" })] })).toBe(true);
  });
});
