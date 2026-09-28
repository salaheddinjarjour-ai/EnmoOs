import { MetricsError } from "@enmo/providers";
import { describe, expect, it } from "vitest";
import { metricsAlertMessage, metricsFailureReason } from "./metrics-failures";

describe("metricsFailureReason", () => {
  it("names the insights scope each platform's read needs", () => {
    const refused = new MetricsError("PERMISSION", "(#10) Application does not have permission");
    expect(metricsFailureReason(refused, "INSTAGRAM", false)).toBe(
      "Instagram refused the read: the account's token lacks instagram_manage_insights; reconnect the account and grant it",
    );
    expect(metricsFailureReason(refused, "FACEBOOK", false)).toContain("lacks read_insights");
    expect(metricsFailureReason(refused, "TIKTOK", false)).toContain("lacks video.list");
  });

  it("keeps a refusal at once, and a failure a retry may get past only on the last attempt", () => {
    const gone = new MetricsError("NOT_FOUND", "no such media");
    expect(metricsFailureReason(gone, "TIKTOK", false)).toBe(
      "TikTok no longer has the post; it may have been deleted there",
    );
    const down = new MetricsError("UNAVAILABLE", "TikTok answered 503.\n  Try later.");
    expect(metricsFailureReason(down, "TIKTOK", false)).toBeNull();
    expect(metricsFailureReason(down, "TIKTOK", true)).toBe(
      "TikTok kept failing (TikTok answered 503. Try later); ENMO tries again",
    );
    expect(metricsFailureReason(new Error("connection reset"), "TIKTOK", true)).toBe(
      "the read kept failing (connection reset); ENMO tries again",
    );
    expect(metricsFailureReason(new Error("connection reset"), "TIKTOK", false)).toBeNull();
  });

  it("leaves a refused token to the account-expiry path, which has its own alert", () => {
    expect(metricsFailureReason(new MetricsError("AUTH", "expired"), "FACEBOOK", true)).toBeNull();
  });

  it("keeps a provider's words to one short line", () => {
    const long = new MetricsError("REJECTED", "x".repeat(500));
    const reason = metricsFailureReason(long, "INSTAGRAM", false)!;
    expect(reason.length).toBeLessThan(260);
    expect(reason).toMatch(/…\)$/);
  });
});

describe("metricsAlertMessage", () => {
  it("says which variant can't be read and why its post isn't scored", () => {
    expect(metricsAlertMessage("p3", "TIKTOK", "TikTok no longer has the post")).toBe(
      "Metrics for p3 on TikTok can't be read, so the post can't be scored: TikTok no longer has the post.",
    );
  });
});
