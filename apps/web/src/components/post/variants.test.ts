import type {
  AssetThumbDto,
  CopywriterOutput,
  FrameOverlay,
  PostPlatformPublishDto,
  PostVariantDto,
  VariantFrameDto,
} from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  assembledVideoNote,
  formatFacts,
  frameName,
  hasCutFrames,
  hashtagLine,
  hexAlpha,
  isVideoFile,
  overlayAt,
  overlayInsets,
  sceneOverlays,
  tabName,
  textFit,
  variantKindOf,
  variantStage,
  variantTabs,
  videoSourceOf,
  type VariantPost,
  type VariantTab,
} from "./variants";

const OVERLAY: FrameOverlay = {
  text: "Saffron, folded in",
  position: "bottom",
  align: "left",
  style: "headline",
  scrim: "soft",
};

function frame(position: number, overrides: Partial<VariantFrameDto> = {}): VariantFrameDto {
  return {
    assetId: `frame-${position}`,
    position,
    status: "READY",
    sourceAssetId: `master-${position}`,
    url: `https://files.test/frame-${position}.jpg`,
    width: 1080,
    height: 1350,
    mimeType: "image/jpeg",
    overlay: { ...OVERLAY, text: `Slide ${position + 1}` },
    ...overrides,
  };
}

function variant(overrides: Partial<PostVariantDto> = {}): PostVariantDto {
  return {
    id: "variant-ig",
    platform: "INSTAGRAM",
    format: "PORTRAIT_4_5",
    caption: "Warm from the oven.",
    hashtags: ["#saffron", "croissant"],
    videoFailed: false,
    frames: [frame(0), frame(1), frame(2)],
    video: null,
    design: null,
    history: [],
    publishStatus: null,
    ...overrides,
  };
}

function master(id: string, overrides: Partial<AssetThumbDto> = {}): AssetThumbDto {
  return {
    id,
    kind: "IMAGE",
    status: "READY",
    version: 1,
    shotId: "s1",
    sceneIndex: null,
    slideIndex: 0,
    url: `https://files.test/${id}.png`,
    posterUrl: null,
    mimeType: "image/png",
    width: 1080,
    height: 1920,
    durationSec: null,
    ...overrides,
  };
}

function publishing(overrides: Partial<PostPlatformPublishDto> = {}): PostPlatformPublishDto {
  return {
    platform: "INSTAGRAM",
    variantId: "variant-ig",
    jobId: "job-1",
    status: "PUBLISHED",
    scheduledFor: "2026-10-01T16:00:00.000Z",
    publishedAt: "2026-10-01T16:00:05.000Z",
    liveUrl: "https://dryrun.enmo.marketing/instagram/variant-ig",
    dryRun: true,
    lastError: null,
    suggestedFor: null,
    ...overrides,
  };
}

const COPY = {
  caption: "Main caption.",
  hashtags: ["#bakery"],
  platformCaptions: [{ platform: "FACEBOOK", caption: "Facebook caption." }],
} as unknown as CopywriterOutput;

function post(overrides: Partial<VariantPost> = {}): VariantPost {
  return {
    type: "CAROUSEL",
    platforms: ["INSTAGRAM", "FACEBOOK"],
    variants: [variant()],
    publishing: [publishing(), publishing({ platform: "FACEBOOK", status: null })],
    copy: COPY,
    ...overrides,
  };
}

function tab(overrides: Partial<VariantTab> = {}): VariantTab {
  return {
    platform: "INSTAGRAM",
    format: "PORTRAIT_4_5",
    kind: "carousel",
    variant: variant(),
    publish: null,
    text: null,
    ...overrides,
  };
}

describe("variantTabs", () => {
  it("gives every platform of the post a tab in its native format, in platform order", () => {
    const tabs = variantTabs(post());
    expect(tabs.map((entry) => [entry.platform, entry.format, entry.kind])).toEqual([
      ["INSTAGRAM", "PORTRAIT_4_5", "carousel"],
      ["FACEBOOK", "SQUARE_1_1", "carousel"],
    ]);
    expect(tabs[0]!.variant?.id).toBe("variant-ig");
    expect(tabs[0]!.publish?.status).toBe("PUBLISHED");
    expect(tabs[1]!.variant).toBeNull();
  });

  it("reads the variant's own text, else what the copy gives the platform", () => {
    const [instagram, facebook] = variantTabs(post());
    expect(instagram!.text).toEqual({
      caption: "Warm from the oven.",
      hashtags: ["#saffron", "croissant"],
    });
    expect(facebook!.text).toEqual({ caption: "Facebook caption.", hashtags: ["#bakery"] });
    expect(variantTabs(post({ copy: null, variants: [] }))[0]!.text).toBeNull();
  });

  it("has no format where the platform can't take the post type", () => {
    const [tiktok] = variantTabs(post({ type: "STORY", platforms: ["TIKTOK"], variants: [] }));
    expect(tiktok!.format).toBeNull();
    expect(tabName(tiktok!)).toBe("TikTok");
  });

  it("knows each post type's kind", () => {
    expect(variantKindOf("REEL")).toBe("video");
    expect(variantKindOf("TIKTOK")).toBe("video");
    expect(variantKindOf("CAROUSEL")).toBe("carousel");
    expect(variantKindOf("STATIC")).toBe("single");
    expect(variantKindOf("STORY")).toBe("single");
  });

  it("tells whether the Adapter has cut anything yet", () => {
    expect(hasCutFrames(post())).toBe(true);
    expect(hasCutFrames(post({ variants: [variant({ frames: [] })] }))).toBe(false);
    expect(hasCutFrames(post({ variants: [] }))).toBe(false);
  });
});

describe("labels", () => {
  it("names tabs and formats", () => {
    expect(tabName({ platform: "FACEBOOK", format: "SQUARE_1_1" })).toBe("Facebook 1:1");
    expect(formatFacts("PORTRAIT_4_5", "carousel", 5)).toBe("4:5 · 1080×1350 · 5 slides");
    expect(formatFacts("VERTICAL_9_16", "video", 1)).toBe("9:16 · 1080×1920 · 1 scene");
    expect(formatFacts("SQUARE_1_1", "single", 0)).toBe("1:1 · 1080×1080");
  });

  it("names frames by slide or scene", () => {
    expect(frameName(tab(), 1, 3)).toBe("Slide 2 of 3");
    expect(frameName(tab({ kind: "video", format: "VERTICAL_9_16" }), 0, 4)).toBe("Scene 1 of 4");
    expect(frameName(tab({ kind: "single" }), 0, 1)).toBe("Instagram 4:5 cut");
  });

  it("writes hashtags as they read", () => {
    expect(hashtagLine(["#iced", "coffee", " ", " #qahwa "])).toBe("#iced #coffee #qahwa");
  });
});

describe("textFit", () => {
  it("measures the published text (caption plus appended hashtags) against the platform", () => {
    const fit = textFit("INSTAGRAM", { caption: "Hello #iced", hashtags: ["#iced", "#qahwa"] });
    // "Hello #iced\n\n#qahwa"
    expect(fit.length).toBe(19);
    expect(fit.chars).toBe("19 / 2,200");
    expect(fit.tags).toBe("2 / 30 hashtags");
    expect(fit.overChars).toBe(false);
    expect(fit.overTags).toBe(false);
  });

  it("flags text over the limit, and platforms without a hashtag cap", () => {
    const long = textFit("TIKTOK", { caption: "x".repeat(2_201), hashtags: [] });
    expect(long.overChars).toBe(true);
    expect(long.tags).toBe("0 hashtags");
    const tags = Array.from({ length: 31 }, (_, index) => `#t${index}`);
    expect(textFit("INSTAGRAM", { caption: "Tags", hashtags: tags }).overTags).toBe(true);
    expect(textFit("FACEBOOK", { caption: "One #tag", hashtags: [] }).tags).toBe("1 hashtag");
  });
});

describe("variantStage", () => {
  const masters = [master("master-0"), master("master-1")];

  it("draws the frames of a photo variant", () => {
    const stage = variantStage(tab(), masters, null);
    expect(stage.mode).toBe("frames");
    expect(stage.mode === "frames" && stage.frames).toHaveLength(3);
  });

  it("falls back to the master while nothing is cut: a crop on Instagram, as is elsewhere", () => {
    const uncut = variant({ frames: [] });
    expect(variantStage(tab({ variant: uncut }), masters, null)).toEqual({
      mode: "master",
      take: masters[0],
      fit: "cover",
    });
    expect(
      variantStage(
        tab({ platform: "FACEBOOK", format: "SQUARE_1_1", variant: null }),
        masters,
        null,
      ),
    ).toMatchObject({ mode: "master", fit: "contain" });
  });

  it("waits while there is neither a frame nor a master still", () => {
    const rendering = [master("master-0", { status: "RENDERING", url: null })];
    expect(variantStage(tab({ variant: null }), rendering, null)).toEqual({ mode: "pending" });
    expect(variantStage(tab({ format: null }), masters, null)).toEqual({ mode: "unsupported" });
  });

  it("plays a video variant, with the first scene's overlay when only the first clip goes out", () => {
    const reel = variant({
      format: "VERTICAL_9_16",
      frames: [frame(0), frame(1)],
      video: {
        url: "https://files.test/master-0.png",
        posterUrl: null,
        assembler: "noop",
        composition: null,
        durationSec: 3,
        overlaysBurned: false,
      },
    });
    const stage = variantStage(
      tab({ kind: "video", format: "VERTICAL_9_16", variant: reel }),
      masters,
      [
        { startSec: 0, durationSec: 3 },
        { startSec: 3, durationSec: 4 },
      ],
    );
    expect(stage).toEqual({
      mode: "video",
      video: {
        source: { kind: "still", url: "https://files.test/master-0.png" },
        overlays: [{ position: 0, overlay: reel.frames[0]!.overlay, startSec: 0, endSec: null }],
        assembler: "noop",
        durationSec: 3,
      },
    });
  });

  it("draws nothing over a video whose overlays are burned in", () => {
    const reel = variant({
      format: "VERTICAL_9_16",
      video: {
        url: "https://files.test/out.mp4",
        posterUrl: "https://files.test/out.jpg",
        assembler: "ffmpeg",
        composition: null,
        durationSec: 12,
        overlaysBurned: true,
      },
    });
    const stage = variantStage(tab({ kind: "video", variant: reel }), masters, null);
    expect(stage).toMatchObject({
      mode: "video",
      video: {
        source: {
          kind: "video",
          url: "https://files.test/out.mp4",
          posterUrl: "https://files.test/out.jpg",
        },
        overlays: [],
        assembler: "ffmpeg",
      },
    });
  });
});

describe("videoSourceOf", () => {
  it("plays the first scene's clip until the video is assembled", () => {
    const clip = master("master-0", {
      kind: "VIDEO",
      url: "https://cdn.test/clip.mp4",
      mimeType: "video/mp4",
      posterUrl: "https://cdn.test/clip.jpg",
    });
    expect(videoSourceOf({ frames: [frame(0)], video: null }, [clip])).toEqual({
      kind: "video",
      url: "https://cdn.test/clip.mp4",
      posterUrl: "https://cdn.test/clip.jpg",
    });
    expect(videoSourceOf({ frames: [frame(0)], video: null }, [master("master-0")])).toEqual({
      kind: "still",
      url: "https://files.test/master-0.png",
    });
    expect(videoSourceOf({ frames: [frame(0)], video: null }, [])).toEqual({ kind: "rendering" });
  });

  it("tells a video file by its master's type, else its extension", () => {
    const masters = [master("m", { url: "https://files.test/clip", mimeType: "video/mp4" })];
    expect(isVideoFile("https://files.test/clip", masters)).toBe(true);
    expect(isVideoFile("https://files.test/out.MP4?sig=1", [])).toBe(true);
    expect(isVideoFile("https://files.test/poster.png", [])).toBe(false);
  });
});

describe("scene overlays", () => {
  const frames = [frame(0), frame(1, { overlay: null }), frame(2)];
  const scenes = [
    { startSec: 0, durationSec: 3 },
    { startSec: 3, durationSec: 4 },
    { startSec: 7, durationSec: 5 },
  ];

  it("times each frame's overlay to its scene, skipping clean frames", () => {
    const overlays = sceneOverlays(frames, scenes, false);
    expect(overlays.map((entry) => [entry.position, entry.startSec, entry.endSec])).toEqual([
      [0, 0, 3],
      [2, 7, 12],
    ]);
    expect(overlayAt(overlays, 1)?.position).toBe(0);
    expect(overlayAt(overlays, 4)).toBeNull();
    expect(overlayAt(overlays, 8)?.position).toBe(2);
    expect(overlayAt(overlays, 12)).toBeNull();
  });

  it("keeps only the first frame's overlay when only the first clip plays", () => {
    const overlays = sceneOverlays(frames, scenes, true);
    expect(overlays).toHaveLength(1);
    expect(overlayAt(overlays, 30)?.position).toBe(0);
    expect(sceneOverlays([frame(0, { overlay: null })], scenes, true)).toEqual([]);
  });
});

describe("overlay geometry", () => {
  it("keeps full-screen text clear of the apps' chrome and feed text off the edges", () => {
    expect(overlayInsets({ width: 1080, height: 1920 })).toEqual({
      top: 0.12,
      right: 0.12,
      bottom: 0.2,
      left: 0.06,
    });
    expect(overlayInsets({ width: 1080, height: 1350 })).toEqual({
      top: 0.06,
      right: 0.06,
      bottom: 0.06,
      left: 0.06,
    });
  });

  it("says an assembled video of stand-in pictures is a test, and nothing else", () => {
    for (const assembler of ["ffmpeg", "remotion"] as const) {
      expect(assembledVideoNote(assembler, true)).toBe("Test video made from stand-in pictures");
      // Real visuals: the video is what it looks like.
      expect(assembledVideoNote(assembler, false)).toBeNull();
    }
    // The first-clip-only file has its own label; before assembly there is no video to describe.
    expect(assembledVideoNote("noop", true)).toBeNull();
    expect(assembledVideoNote(null, true)).toBeNull();
    expect(assembledVideoNote(null, false)).toBeNull();
  });

  it("writes a palette colour with alpha", () => {
    expect(hexAlpha("#0A141E", 0.55)).toBe("rgb(10 20 30 / 0.55)");
    expect(hexAlpha("nope", 0.2)).toBe("rgb(6 6 6 / 0.2)");
  });
});
