import type { PostPlatformPublishDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { deliverableStatus } from "@/components/lab/lab-model";
import { modeNotice } from "@/components/studio/studio-model";
import { onlyDryRun, publishLine } from "./publishing";

const job = (dryRun: boolean | null): PostPlatformPublishDto => ({
  platform: "INSTAGRAM",
  variantId: "v1",
  jobId: "j1",
  status: "PUBLISHED",
  scheduledFor: "2026-11-01T10:00:00.000Z",
  publishedAt: "2026-11-01T10:00:00.000Z",
  liveUrl: "https://dryrun.enmo.marketing/p1",
  dryRun,
  lastError: null,
  suggestedFor: null,
});

const scored = (publishing: PostPlatformPublishDto[]) => ({
  status: "SCORED" as const,
  failed: false,
  needsAttention: false,
  currentApproval: null,
  publishing,
});

describe("a dry run never reads as posted", () => {
  it("says so on the deliverable, the platform line and the Studio", () => {
    expect(deliverableStatus(scored([job(true)])).label).toBe("Not posted (test)");
    expect(publishLine(job(true), "UTC").mark.label).toBe("Not posted (test)");
    expect(modeNotice({ kind: "out", notPosted: true }, true)).toContain("nothing was posted");
  });

  it("keeps the real words for a real post, and for a mix of the two", () => {
    expect(deliverableStatus(scored([job(false)])).label).toBe("Results in");
    expect(publishLine(job(false), "UTC").mark.label).toBe("Live");
    expect(onlyDryRun([job(true), job(false)])).toBe(false);
    expect(onlyDryRun([])).toBe(false);
  });
});
