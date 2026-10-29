import type { CopywriterOutput, StoredVariantVideo } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  describeIssues,
  preparePayload,
  variantCopyOf,
  type PayloadFrame,
  type PayloadTake,
} from "./payload";

/*
 * What a variant publishes (DESIGN §F): its text, and its media by URL: the Adapter's frames (or
 * assembled video) when it has them, else the post's current takes.
 */

const COPY: CopywriterOutput = {
  caption: "Cold brew, warm evenings.",
  hashtags: ["#Ramadan", "#IcedLatte"],
  cta: "Order tonight",
  altText: "An iced latte on a windowsill at sunset",
  platformCaptions: [
    { platform: "INSTAGRAM", caption: "Cold brew after iftar." },
    { platform: "FACEBOOK", caption: "Cold brew, warm evenings, after iftar." },
  ],
  script: {
    totalDurationSec: 15,
    hookTimestampSec: 1,
    hookText: "Iftar, iced.",
    scenes: [
      { index: 0, startSec: 0, durationSec: 2.5, voiceover: "", overlayText: "", visualNote: "" },
      {
        index: 1,
        startSec: 2.5,
        durationSec: 12.5,
        voiceover: "",
        overlayText: "",
        visualNote: "",
      },
    ],
  },
  slides: null,
  onScreenText: null,
};

let sequence = 0;
function take(overrides: Partial<PayloadTake> & { slideIndex?: number | null } = {}): PayloadTake {
  const { slideIndex = null, ...rest } = overrides;
  sequence += 1;
  return {
    id: `asset_${sequence}`,
    kind: "IMAGE",
    status: "READY",
    url: `https://files.enmo.test/clients/c1/asset_${sequence}.png`,
    storageKey: `clients/c1/asset_${sequence}.png`,
    posterUrl: null,
    mimeType: "image/png",
    width: 1080,
    height: 1920,
    durationSec: null,
    shotId: `s${sequence}`,
    sceneIndex: null,
    params: {
      shot: {
        shotId: `s${sequence}`,
        sceneIndex: rest.sceneIndex ?? null,
        slideIndex,
        kind: rest.kind ?? "IMAGE",
        aspectRatio: "9:16",
        durationSec: rest.durationSec ?? null,
        prompt: "An iced latte at golden hour",
        negativePrompt: "",
        cameraNote: "Static, eye level",
        seed: null,
      },
    },
    ...rest,
  };
}

const base = {
  platform: "INSTAGRAM" as const,
  variantId: "variant_1",
  format: "PORTRAIT_4_5" as const,
  caption: "Cold brew after iftar.",
  hashtags: ["#Ramadan"],
  copy: COPY,
  frames: [],
  video: null,
  publicBaseUrl: "https://api.enmo.test/files",
  storageUrl: (key: string) => `https://files.enmo.test/${key}`,
};

/** An Adapter frame cut from `source` at `position`: a JPEG at the variant's native size. */
function frame(
  source: PayloadTake,
  position: number,
  overrides: Partial<PayloadFrame> = {},
): PayloadFrame {
  sequence += 1;
  return {
    id: `frame_${sequence}`,
    status: "READY",
    url: `https://files.enmo.test/clients/c1/frame_${sequence}.jpg`,
    mimeType: "image/jpeg",
    width: 1080,
    height: 1350,
    position,
    parentAssetId: source.id,
    ...overrides,
  };
}

/** Where the Instagram rendition of a take's master lives, and what it is. */
function igRendition(image: PayloadTake, width = 1080, height = 1350) {
  const stem = image.storageKey!.replace(/\.png$/, "");
  const key = `${stem}-instagram-${width}x${height}.jpg`;
  return {
    rendition: { sourceKey: image.storageKey!, key, mimeType: "image/jpeg", width, height },
    media: {
      kind: "IMAGE",
      url: `https://files.enmo.test/${key}`,
      width,
      height,
      mimeType: "image/jpeg",
    },
  };
}

describe("variantCopyOf", () => {
  it("takes the platform's own caption and the copy's hashtags", () => {
    expect(variantCopyOf(COPY, "FACEBOOK")).toEqual({
      caption: "Cold brew, warm evenings, after iftar.",
      hashtags: ["#Ramadan", "#IcedLatte"],
    });
    // No caption for TikTok: the main one.
    expect(variantCopyOf(COPY, "TIKTOK").caption).toBe("Cold brew, warm evenings.");
  });
});

describe("preparePayload", () => {
  it("publishes a static post's take with the copy's alt text: on Facebook, the master as is", () => {
    const image = take();
    const prepared = preparePayload({
      ...base,
      platform: "FACEBOOK",
      postType: "STATIC",
      takes: [image],
    });
    expect(prepared).toEqual({
      ok: true,
      payload: {
        platform: "FACEBOOK",
        postType: "STATIC",
        variantId: "variant_1",
        caption: "Cold brew after iftar.",
        altText: "An iced latte on a windowsill at sunset",
        hashtags: ["#Ramadan"],
        media: [
          { kind: "IMAGE", url: image.url, width: 1080, height: 1920, mimeType: "image/png" },
        ],
      },
      renditions: [],
    });
  });

  it("publishes an Instagram image as a JPEG rendition: 4:5 from the centre for the feed, whole for a story", () => {
    const image = take();
    const feed = preparePayload({ ...base, postType: "STATIC", takes: [image] });
    const cut = igRendition(image);
    expect(feed).toMatchObject({
      ok: true,
      payload: { media: [cut.media] },
      renditions: [cut.rendition],
    });

    const story = preparePayload({ ...base, postType: "STORY", takes: [image] });
    const whole = igRendition(image, 1080, 1920);
    expect(story).toMatchObject({
      ok: true,
      payload: { media: [whole.media] },
      renditions: [whole.rendition],
    });

    // A JPEG already inside the feed's range goes out as it is.
    const jpeg = take({ mimeType: "image/jpeg", width: 1080, height: 1350 });
    expect(preparePayload({ ...base, postType: "STATIC", takes: [jpeg] })).toMatchObject({
      ok: true,
      payload: { media: [{ url: jpeg.url, mimeType: "image/jpeg" }] },
      renditions: [],
    });

    // Without a stored master there is nothing to cut it from.
    const unstored = take({ storageKey: null });
    const refused = preparePayload({ ...base, postType: "STATIC", takes: [unstored] });
    expect(refused.ok || describeIssues(refused.issues)).toContain(
      `Take ${unstored.shotId} can't go out: it has no stored file`,
    );
  });

  it("publishes a reel's first scene at the length that clip runs, never the script's", () => {
    const second = take({ kind: "VIDEO", sceneIndex: 1, durationSec: 12.5 });
    const first = take({
      kind: "VIDEO",
      sceneIndex: 0,
      durationSec: 3.5,
      posterUrl: "clients/c1/poster.png",
    });
    const prepared = preparePayload({ ...base, postType: "REEL", takes: [second, first] });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    expect(prepared.payload.media).toEqual([
      expect.objectContaining({ kind: "VIDEO", url: first.url, durationSec: 3.5 }),
    ]);
    // A relative stored URL is made absolute against PUBLIC_ASSET_BASE_URL.
    expect(prepared.payload.coverUrl).toBe("https://api.enmo.test/files/clients/c1/poster.png");

    // Only that clip goes out: under Instagram's 3s it is refused, however long the script runs.
    const short = take({ kind: "VIDEO", sceneIndex: 0, durationSec: 2.5 });
    const refused = preparePayload({ ...base, postType: "REEL", takes: [second, short] });
    expect(refused.ok || describeIssues(refused.issues)).toBe(
      "A reel's video must run 3–900s, not 2.5s",
    );
  });

  it("publishes a carousel's slides in slide order", () => {
    const slides = [2, 0, 1].map((slideIndex) => take({ slideIndex }));
    const prepared = preparePayload({ ...base, postType: "CAROUSEL", takes: slides });
    expect(prepared.ok && prepared.payload.media.map((media) => media.url)).toEqual(
      [slides[1]!, slides[2]!, slides[0]!].map((slide) => igRendition(slide).media.url),
    );
    expect(prepared.ok && prepared.renditions).toHaveLength(3);
  });

  it("reports what a platform wouldn't take, a take that isn't ready included", () => {
    const rendering = take({ status: "RENDERING", url: null });
    const prepared = preparePayload({ ...base, postType: "STATIC", takes: [rendering] });
    expect(prepared.ok).toBe(false);
    if (prepared.ok) return;
    expect(prepared.issues[0]).toEqual({
      path: "media",
      message: `Take ${rendering.shotId} isn't ready to publish (RENDERING).`,
    });
    expect(preparePayload({ ...base, postType: "STATIC", takes: [] })).toEqual({
      ok: false,
      issues: [{ path: "media", message: "The post has no visuals to publish." }],
    });
    const oneSlide = preparePayload({
      ...base,
      postType: "CAROUSEL",
      takes: [take({ slideIndex: 0 })],
    });
    expect(oneSlide.ok || describeIssues(oneSlide.issues)).toContain("A carousel takes 2 to 10");
  });
});

describe("preparePayload with the Adapter's frames", () => {
  it("publishes a carousel's frames in reading order at their native size, instead of the takes", () => {
    const slides = [0, 1, 2].map((slideIndex) => take({ slideIndex }));
    const frames = slides.map((slide, position) => frame(slide, position));
    const prepared = preparePayload({ ...base, postType: "CAROUSEL", takes: slides, frames });
    expect(prepared).toMatchObject({ ok: true, renditions: [] });
    expect(prepared.ok && prepared.payload.media).toEqual(
      frames.map((cut) => ({
        kind: "IMAGE",
        url: cut.url,
        width: 1080,
        height: 1350,
        mimeType: "image/jpeg",
      })),
    );
  });

  it("publishes a single-image variant's one frame: Facebook's square, TikTok's 9:16 photo", () => {
    const image = take();
    const square = frame(image, 0, { width: 1080, height: 1080 });
    const facebook = preparePayload({
      ...base,
      platform: "FACEBOOK",
      format: "SQUARE_1_1",
      postType: "STATIC",
      takes: [image],
      frames: [square],
    });
    expect(facebook.ok && facebook.payload.media).toEqual([
      { kind: "IMAGE", url: square.url, width: 1080, height: 1080, mimeType: "image/jpeg" },
    ]);

    const vertical = frame(image, 0, { width: 1080, height: 1920 });
    const tiktok = preparePayload({
      ...base,
      platform: "TIKTOK",
      format: "VERTICAL_9_16",
      postType: "STATIC",
      takes: [image],
      frames: [vertical],
    });
    expect(tiktok.ok && tiktok.payload.media.map((media) => media.url)).toEqual([vertical.url]);
  });

  it("holds the variant back while a frame is still rendering", () => {
    const image = take();
    const rendering = frame(image, 0, {
      status: "RENDERING",
      url: null,
      width: null,
      height: null,
    });
    const prepared = preparePayload({
      ...base,
      postType: "STATIC",
      takes: [image],
      frames: [rendering],
    });
    expect(prepared).toEqual({
      ok: false,
      issues: [
        {
          path: "media",
          message: "Frame 1 of the Instagram variant isn't ready to publish (RENDERING).",
        },
      ],
    });
  });

  describe("a video variant", () => {
    const first = take({
      kind: "VIDEO",
      sceneIndex: 0,
      durationSec: 4,
      mimeType: "video/mp4",
      posterUrl: "clients/c1/poster.jpg",
    });
    const second = take({ kind: "VIDEO", sceneIndex: 1, durationSec: 12.5, mimeType: "video/mp4" });
    const frames = [first, second].map((clip, position) =>
      frame(clip, position, { width: 1080, height: 1920 }),
    );
    const noop: StoredVariantVideo = {
      assembler: "noop",
      composition: null,
      storageKey: first.storageKey,
      url: first.url,
      posterKey: "clients/c1/poster.jpg",
      posterUrl: "clients/c1/poster.jpg",
      durationSec: 4,
      overlaysBurned: false,
      clipAssetIds: [first.id, second.id],
      clipDurationsSec: null,
    };
    const reel = {
      ...base,
      format: "VERTICAL_9_16" as const,
      postType: "REEL" as const,
      takes: [second, first],
      frames,
    };

    it("publishes its assembled video at the length it runs, its poster as the cover", () => {
      // The NoopAssembler's video is the first clip alone: its own 4s, not the script's 15s.
      const prepared = preparePayload({ ...reel, video: noop });
      expect(prepared.ok).toBe(true);
      if (!prepared.ok) return;
      expect(prepared.payload.media).toEqual([
        {
          kind: "VIDEO",
          url: first.url,
          width: 1080,
          height: 1920,
          durationSec: 4,
          mimeType: "video/mp4",
        },
      ]);
      expect(prepared.payload.coverUrl).toBe("https://api.enmo.test/files/clients/c1/poster.jpg");

      const assembled = preparePayload({
        ...reel,
        video: {
          ...noop,
          assembler: "ffmpeg",
          storageKey: "clients/c1/videos/variant_1-v1.mp4",
          url: "https://files.enmo.test/clients/c1/videos/variant_1-v1.mp4",
          durationSec: 15,
          overlaysBurned: true,
          clipDurationsSec: [4, 11],
        },
      });
      expect(assembled.ok && assembled.payload.media[0]).toMatchObject({
        kind: "VIDEO",
        url: "https://files.enmo.test/clients/c1/videos/variant_1-v1.mp4",
        durationSec: 15,
        mimeType: "video/mp4",
      });
    });

    it("publishes a Remotion reel of every scene as an MP4, even when every take is a still", () => {
      const still = take({ kind: "IMAGE", sceneIndex: 0, mimeType: "image/png" });
      const prepared = preparePayload({
        ...reel,
        takes: [still, second],
        frames: [still, second].map((clip, position) => frame(clip, position)),
        video: {
          ...noop,
          assembler: "remotion",
          storageKey: "clients/c1/videos/variant_1-v1.mp4",
          url: "https://files.enmo.test/clients/c1/videos/variant_1-v1.mp4",
          posterUrl: "https://files.enmo.test/clients/c1/videos/variant_1-v1-poster.jpg",
          durationSec: 16.5,
          overlaysBurned: true,
          clipAssetIds: [still.id, second.id],
          clipDurationsSec: [4, 11],
        },
      });
      expect(prepared.ok || describeIssues(prepared.issues)).toBe(true);
      if (!prepared.ok) return;
      expect(prepared.payload.media).toEqual([
        {
          kind: "VIDEO",
          url: "https://files.enmo.test/clients/c1/videos/variant_1-v1.mp4",
          width: 1080,
          height: 1920,
          durationSec: 16.5,
          mimeType: "video/mp4",
        },
      ]);
      expect(prepared.payload.coverUrl).toBe(
        "https://files.enmo.test/clients/c1/videos/variant_1-v1-poster.jpg",
      );
    });

    it("refuses a first clip too short to go out alone, and hands TikTok the clip's own length", () => {
      const short = preparePayload({ ...reel, video: { ...noop, durationSec: 2 } });
      expect(short.ok || describeIssues(short.issues)).toBe(
        "A reel's video must run 3–900s, not 2s",
      );
      const tiktok = preparePayload({
        ...reel,
        platform: "TIKTOK",
        postType: "TIKTOK",
        video: noop,
      });
      // What creator_info's max_video_post_duration_sec is held against (tiktok-post.ts).
      expect(tiktok.ok && tiktok.payload.media[0]!.durationSec).toBe(4);
    });

    it("waits for its video, and refuses one assembled from other takes", () => {
      const waiting = preparePayload({ ...reel, video: null });
      expect(waiting.ok || describeIssues(waiting.issues)).toBe(
        "The Instagram variant's video isn't assembled yet",
      );
      const stale = preparePayload({ ...reel, video: { ...noop, clipAssetIds: [first.id] } });
      expect(stale.ok || describeIssues(stale.issues)).toBe(
        "The Instagram variant's video was assembled from other takes than its frames show",
      );
    });

    it("keeps a still first clip a still, which a reel refuses", () => {
      const still = take({ kind: "IMAGE", sceneIndex: 0, mimeType: "image/png" });
      const prepared = preparePayload({
        ...reel,
        takes: [still, second],
        frames: [still, second].map((clip, position) => frame(clip, position)),
        video: { ...noop, url: still.url, clipAssetIds: [still.id, second.id] },
      });
      expect(prepared.ok || describeIssues(prepared.issues)).toContain("A reel takes VIDEO");
    });
  });
});
