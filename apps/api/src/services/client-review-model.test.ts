import type { CopywriterOutput, PostVariantDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  approvesVersion,
  postClientReviewOf,
  reviewPlatforms,
  reviewStage,
  reviewVersion,
  type ReviewSource,
  type StoredAnswer,
} from "./client-review-model";

/* What a client is shown of a post and which version of it that is (client-review-model.ts). */

const copy = (overrides: Partial<CopywriterOutput> = {}) =>
  ({
    caption: "Fresh roast, every morning.",
    hashtags: ["#coffee"],
    platformCaptions: [{ platform: "TIKTOK", caption: "Fresh roast, POV: 7am." }],
    ...overrides,
  }) as CopywriterOutput;

const take = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  kind: "IMAGE" as const,
  status: "READY" as const,
  version: 1,
  shotId: id,
  sceneIndex: null,
  slideIndex: null,
  url: `https://files.example/${id}.jpg`,
  posterUrl: null,
  mimeType: "image/jpeg",
  width: 1080,
  height: 1350,
  durationSec: null,
  ...overrides,
});

const variant = (platform: "INSTAGRAM" | "TIKTOK", overrides: Partial<PostVariantDto> = {}) =>
  ({
    id: `v-${platform}`,
    platform,
    format: "FEED_PORTRAIT",
    caption: "",
    hashtags: [],
    frames: [],
    video: null,
    publishStatus: null,
    ...overrides,
  }) as PostVariantDto;

const post = (overrides: Partial<ReviewSource> = {}): ReviewSource => ({
  type: "STATIC",
  platforms: ["INSTAGRAM", "TIKTOK"],
  copy: copy(),
  currentAssets: [take("a1")],
  variants: [],
  ...overrides,
});

describe("reviewPlatforms", () => {
  it("shows each platform's own caption, falling back to the main one", () => {
    const [instagram, tiktok] = reviewPlatforms(post());
    expect(instagram).toMatchObject({
      platform: "INSTAGRAM",
      caption: "Fresh roast, every morning.",
      hashtags: ["#coffee"],
    });
    expect(tiktok).toMatchObject({ platform: "TIKTOK", caption: "Fresh roast, POV: 7am." });
  });

  it("prefers a variant's own text, then its video, frames and finally the takes", () => {
    const withVariant = post({
      variants: [variant("INSTAGRAM", { caption: "Edited for IG", hashtags: ["#ig"] })],
    });
    expect(reviewPlatforms(withVariant)[0]).toMatchObject({
      caption: "Edited for IG",
      hashtags: ["#ig"],
      visuals: [{ id: "a1" }],
    });

    const frames = [0, 1].map((position) => ({
      assetId: `f${position}`,
      position,
      status: "READY" as const,
      sourceAssetId: "a1",
      url: `https://files.example/f${position}.jpg`,
      width: 1080,
      height: 1350,
      mimeType: "image/jpeg",
      overlay: null,
    }));
    const withFrames = post({ variants: [variant("INSTAGRAM", { frames })] });
    expect(reviewPlatforms(withFrames)[0]!.visuals.map((visual) => visual.id)).toEqual([
      "f0",
      "f1",
    ]);

    const video = {
      url: "https://files.example/reel.mp4",
      posterUrl: "https://files.example/reel.jpg",
      assembler: "ffmpeg" as const,
      composition: null,
      durationSec: 12,
      overlaysBurned: true,
    };
    const withVideo = post({ variants: [variant("INSTAGRAM", { frames, video })] });
    expect(reviewPlatforms(withVideo)[0]!.visuals).toEqual([
      expect.objectContaining({ kind: "VIDEO", url: video.url, posterUrl: video.posterUrl }),
    ]);
  });

  it("leaves out pictures that are not ready or have no address", () => {
    const visuals = reviewPlatforms(
      post({
        currentAssets: [
          take("ready"),
          take("rendering", { status: "RENDERING" }),
          take("failed", { status: "FAILED" }),
          take("nowhere", { url: null }),
        ],
      }),
    )[0]!.visuals;
    expect(visuals.map((visual) => visual.id)).toEqual(["ready"]);
  });

  it("copes with a post that has no copy yet", () => {
    expect(reviewPlatforms(post({ copy: null }))[0]).toMatchObject({ caption: "", hashtags: [] });
  });
});

describe("reviewVersion", () => {
  it("is the same for the same view, whatever order the platforms are stored in", () => {
    expect(reviewVersion(post())).toBe(reviewVersion(post()));
    expect(reviewVersion(post({ platforms: ["TIKTOK", "INSTAGRAM"] }))).toBe(reviewVersion(post()));
  });

  it("does not change when the Publisher turns each platform's caption into a variant", () => {
    const scheduled = post({
      variants: [
        variant("INSTAGRAM", { caption: "Fresh roast, every morning.", hashtags: ["#coffee"] }),
        variant("TIKTOK", { caption: "Fresh roast, POV: 7am.", hashtags: ["#coffee"] }),
      ],
    });
    expect(reviewVersion(scheduled)).toBe(reviewVersion(post()));
  });

  it("changes with a caption, a hashtag, a picture or the post type", () => {
    const base = reviewVersion(post());
    expect(reviewVersion(post({ copy: copy({ caption: "Fresh roast." }) }))).not.toBe(base);
    expect(reviewVersion(post({ copy: copy({ hashtags: ["#tea"] }) }))).not.toBe(base);
    expect(reviewVersion(post({ currentAssets: [take("a2")] }))).not.toBe(base);
    expect(reviewVersion(post({ currentAssets: [take("a1"), take("a2")] }))).not.toBe(base);
    expect(reviewVersion(post({ type: "CAROUSEL" }))).not.toBe(base);
  });

  it("ignores what the client doesn't see", () => {
    const base = reviewVersion(post());
    expect(reviewVersion(post({ currentAssets: [take("a1", { version: 4, width: 540 })] }))).toBe(
      base,
    );
  });
});

describe("answers", () => {
  const answer = (overrides: Partial<StoredAnswer> = {}): StoredAnswer => ({
    id: "r1",
    decision: "APPROVED",
    comment: null,
    reviewerName: "Ahmad",
    contentHash: "v1",
    handledAt: null,
    createdAt: new Date("2026-10-10T09:00:00.000Z"),
    ...overrides,
  });

  it("approves a version only when the newest answer approves exactly that version", () => {
    expect(approvesVersion(answer(), "v1")).toBe(true);
    expect(approvesVersion(answer(), "v2")).toBe(false);
    expect(approvesVersion(answer({ decision: "CHANGES_REQUESTED" }), "v1")).toBe(false);
    expect(approvesVersion(null, "v1")).toBe(false);
  });

  it("says nothing about a post nobody asked the client about", () => {
    expect(
      postClientReviewOf({ required: false, status: "APPROVED", version: "v1", latest: null }),
    ).toBeUndefined();
  });

  it("holds an approved post for the client until they approve this version", () => {
    const base = { required: true, status: "APPROVED" as const, version: "v1" };
    expect(postClientReviewOf({ ...base, latest: null })).toEqual({
      required: true,
      waiting: true,
      answer: null,
    });
    expect(postClientReviewOf({ ...base, latest: answer() })).toMatchObject({
      waiting: false,
      answer: { decision: "APPROVED", outOfDate: false, answeredAt: "2026-10-10T09:00:00.000Z" },
    });
    expect(postClientReviewOf({ ...base, latest: answer({ contentHash: "v0" }) })).toMatchObject({
      waiting: true,
      answer: { outOfDate: true },
    });
    expect(
      postClientReviewOf({ ...base, latest: answer({ decision: "CHANGES_REQUESTED" }) }),
    ).toMatchObject({ waiting: true });
  });

  it("only waits once the team approved, and never when approval isn't required", () => {
    for (const status of ["PENDING_APPROVAL", "SCHEDULED"] as const) {
      expect(
        postClientReviewOf({ required: true, status, version: "v1", latest: null })?.waiting,
      ).toBe(false);
    }
    expect(
      postClientReviewOf({
        required: false,
        status: "APPROVED",
        version: "v1",
        latest: answer({ contentHash: "v0" }),
      }),
    ).toMatchObject({ required: false, waiting: false, answer: { outOfDate: true } });
  });

  it("shows a client only posts that are ready for them", () => {
    expect(reviewStage("PENDING_APPROVAL")).toBe("REVIEW");
    expect(reviewStage("APPROVED")).toBe("APPROVED");
    expect(reviewStage("SCHEDULED")).toBe("SCHEDULED");
    for (const status of ["IDEA", "QA", "CHANGES_REQUESTED", "LIVE", "FAILED"] as const) {
      expect(reviewStage(status)).toBeNull();
    }
  });
});
