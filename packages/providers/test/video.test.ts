import { describe, expect, it } from "vitest";
import {
  FfmpegAssembler,
  LocalStorage,
  NoopAssembler,
  VideoAssemblyError,
  createVideoAssembler,
  videoAssemblerNameFor,
  videoPosterKey,
  type VideoAssembleRequest,
  type VideoClip,
} from "../src";
import { DEFAULT_VISUAL_STYLE } from "@enmo/shared";

const storage = new LocalStorage({ dir: ".data/unused", publicBaseUrl: "http://localhost/files" });

function clip(sceneIndex: number, overrides: Partial<VideoClip> = {}): VideoClip {
  return {
    sceneIndex,
    kind: "VIDEO",
    storageKey: `clients/c1/assets/clip${sceneIndex}.mp4`,
    url: null,
    mimeType: "video/mp4",
    durationSec: 2.5 + sceneIndex,
    renderedSec: 4 + sceneIndex,
    posterKey: `clients/c1/assets/clip${sceneIndex}-poster.png`,
    ...overrides,
  };
}

function request(clips: VideoClip[]): VideoAssembleRequest {
  return {
    clips,
    overlays: clips.map((c) => ({
      sceneIndex: c.sceneIndex,
      text: `Scene ${c.sceneIndex}`,
      position: "bottom",
      align: "center",
      style: "caption",
      scrim: "soft",
    })),
    outKey: "clients/c1/videos/var1-v1.mp4",
    fonts: DEFAULT_VISUAL_STYLE.typography,
    palette: DEFAULT_VISUAL_STYLE.palette,
  };
}

describe("createVideoAssembler", () => {
  it("uses ffmpeg only when FFMPEG_PATH is set", () => {
    expect(videoAssemblerNameFor({ ffmpegPath: null })).toBe("noop");
    expect(createVideoAssembler({ ffmpegPath: null }, { storage })).toBeInstanceOf(NoopAssembler);
    const ffmpeg = createVideoAssembler({ ffmpegPath: "/usr/bin/ffmpeg" }, { storage });
    expect(ffmpeg).toBeInstanceOf(FfmpegAssembler);
    expect(ffmpeg.name).toBe(videoAssemblerNameFor({ ffmpegPath: "/usr/bin/ffmpeg" }));
  });
});

describe("NoopAssembler", () => {
  it("keeps the first clip and leaves the overlays as metadata", async () => {
    const result = await new NoopAssembler().assemble(request([clip(0), clip(1), clip(2)]));
    // The clip goes out as rendered: its own length, never its scene's (2.5s), and no timings.
    expect(result).toEqual({
      composition: null,
      storageKey: "clients/c1/assets/clip0.mp4",
      durationSec: 4,
      posterKey: "clients/c1/assets/clip0-poster.png",
      overlaysBurned: false,
      clipDurationsSec: null,
    });
  });

  it("has no length for a first clip that is a still, or whose length isn't known", async () => {
    const still = clip(0, { kind: "IMAGE", mimeType: "image/png", renderedSec: null });
    expect((await new NoopAssembler().assemble(request([still, clip(1)]))).durationSec).toBe(0);
    const unknown = clip(0, { renderedSec: null });
    expect((await new NoopAssembler().assemble(request([unknown]))).durationSec).toBe(0);
  });

  it("refuses a video without clips", async () => {
    await expect(new NoopAssembler().assemble(request([]))).rejects.toBeInstanceOf(
      VideoAssemblyError,
    );
  });

  it("puts a poster beside an assembled video", () => {
    expect(videoPosterKey("clients/c1/videos/var1-v1.mp4")).toBe(
      "clients/c1/videos/var1-v1-poster.jpg",
    );
    expect(videoPosterKey("a.b/video")).toBe("a.b/video-poster.jpg");
  });
});
