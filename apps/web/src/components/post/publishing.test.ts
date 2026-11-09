import type { PostPlatformPublishDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { hasPublishing, publishLine, publishMark } from "./publishing";

function entry(overrides: Partial<PostPlatformPublishDto> = {}): PostPlatformPublishDto {
  return {
    platform: "INSTAGRAM",
    variantId: "variant-1",
    jobId: "job-1",
    status: "SCHEDULED",
    // 19:00 in Riyadh (UTC+3)
    scheduledFor: "2026-10-01T16:00:00.000Z",
    publishedAt: null,
    liveUrl: null,
    dryRun: true,
    lastError: null,
    suggestedFor: null,
    ...overrides,
  };
}

const UNSCHEDULED = entry({
  variantId: null,
  jobId: null,
  status: null,
  scheduledFor: null,
  dryRun: null,
});

describe("publishMark", () => {
  it("reads a published job as Live, with the live indicator", () => {
    expect(publishMark("PUBLISHED")).toEqual({ label: "Live", tone: "live" });
  });

  it("shows the Publisher at work, and failures", () => {
    expect(publishMark("QUEUED").tone).toBe("working");
    expect(publishMark("PUBLISHING").tone).toBe("working");
    expect(publishMark("FAILED")).toEqual({ label: "Failed", tone: "failed" });
    expect(publishMark("SCHEDULED")).toEqual({ label: "Scheduled", tone: "waiting" });
  });

  it("speaks in the status pills' sentence case, never machine tokens", () => {
    const words = (
      ["SCHEDULED", "QUEUED", "PUBLISHING", "PUBLISHED", "FAILED", "CANCELLED"] as const
    ).map((status) => publishMark(status).label);
    expect(words).toEqual(["Scheduled", "Queued", "Publishing", "Live", "Failed", "Cancelled"]);
    expect(publishLine(UNSCHEDULED, "UTC").mark.label).toBe("Not scheduled");
  });
});

describe("publishLine", () => {
  it("says when a scheduled job goes out, in the client's time", () => {
    expect(publishLine(entry(), "Asia/Riyadh")).toEqual({
      mark: { label: "Scheduled", tone: "waiting" },
      when: "Thu 1 Oct, 19:00",
      liveUrl: null,
      dryRun: true,
      error: null,
    });
  });

  it("links a live post and says when it went out", () => {
    const live = publishLine(
      entry({
        status: "PUBLISHED",
        publishedAt: "2026-10-01T16:00:05.000Z",
        dryRun: false,
        liveUrl: "https://dryrun.enmo.marketing/instagram/variant-1",
      }),
      "Asia/Riyadh",
    );
    expect(live).toMatchObject({
      mark: { label: "Live" },
      when: "Thu 1 Oct, 19:00",
      liveUrl: "https://dryrun.enmo.marketing/instagram/variant-1",
    });
  });

  it("carries a failure's reason, and no link", () => {
    const failed = publishLine(
      entry({ status: "FAILED", lastError: "Token expired", liveUrl: "https://x" }),
      "UTC",
    );
    expect(failed).toMatchObject({ error: "Token expired", liveUrl: null });
  });

  it("marks a platform with no job yet", () => {
    expect(publishLine(UNSCHEDULED, "UTC")).toMatchObject({
      mark: { label: "Not scheduled" },
      when: null,
      dryRun: false,
    });
  });
});

describe("hasPublishing", () => {
  it("is true once any platform has a job", () => {
    expect(hasPublishing([])).toBe(false);
    expect(hasPublishing([UNSCHEDULED])).toBe(false);
    expect(hasPublishing([UNSCHEDULED, entry({ platform: "FACEBOOK" })])).toBe(true);
  });
});

describe("a time waiting for approval (milestone 7)", () => {
  // 11:00 in Riyadh, suggested by the Publisher and waiting for a manager in the publishing plan.
  const SUGGESTED = entry({ ...UNSCHEDULED, suggestedFor: "2026-10-01T08:00:00.000Z" });

  it("reads Time suggested with its time, never Scheduled or Not scheduled", () => {
    expect(publishLine(SUGGESTED, "Asia/Riyadh")).toEqual({
      mark: { label: "Time suggested", tone: "suggested" },
      when: "Thu 1 Oct, 11:00",
      liveUrl: null,
      dryRun: false,
      error: null,
    });
  });

  it("is shown on a card and in the drawer before any job exists", () => {
    expect(hasPublishing([UNSCHEDULED])).toBe(false);
    expect(hasPublishing([UNSCHEDULED, SUGGESTED])).toBe(true);
  });

  it("speaks for a platform whose job was cancelled, since it says what happens next", () => {
    const after = entry({ status: "CANCELLED", suggestedFor: "2026-10-01T08:00:00.000Z" });
    expect(publishLine(after, "Asia/Riyadh").mark).toEqual({
      label: "Time suggested",
      tone: "suggested",
    });
    // A job that still stands is what the platform shows.
    const scheduled = entry({ suggestedFor: "2026-10-01T08:00:00.000Z" });
    expect(publishLine(scheduled, "Asia/Riyadh").mark.label).toBe("Scheduled");
  });
});
