import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkPicture, checkVideo } from "./media-check";

/*
 * The pictures are made here with sharp; the videos are real files ffmpeg made
 * (test/fixtures/design): a 108×192 MP4 with its movie header first, one with it last, a MOV
 * stored 192×108 with a quarter-turn display matrix (as a phone records portrait), and an AAC file
 * with no picture track. moving.webp is a three-frame animation.
 */

const FIXTURES = path.resolve(__dirname, "../../test/fixtures/design");
let dir: string;

async function picture(name: string, bytes: Buffer): Promise<string> {
  const file = path.join(dir, name);
  await writeFile(file, bytes);
  return file;
}

const solid = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: 42, g: 111, b: 75 } } });

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "media-check-"));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("checkPicture", () => {
  it("reads PNG, JPEG and WebP with their pixel size", async () => {
    const png = await picture("a.png", await solid(1080, 1920).png().toBuffer());
    const jpeg = await picture("a.jpg", await solid(1080, 1350).jpeg().toBuffer());
    const webp = await picture("a.webp", await solid(1080, 1080).webp().toBuffer());
    expect(await checkPicture(png)).toEqual({
      ok: true,
      media: { mimeType: "image/png", width: 1080, height: 1920, durationSec: null },
    });
    expect(await checkPicture(jpeg)).toMatchObject({
      ok: true,
      media: { mimeType: "image/jpeg", width: 1080, height: 1350 },
    });
    expect(await checkPicture(webp)).toMatchObject({
      ok: true,
      media: { mimeType: "image/webp", width: 1080, height: 1080 },
    });
  });

  it("goes by the bytes, not the name", async () => {
    const jpegNamedPng = await picture("lies.png", await solid(40, 40).jpeg().toBuffer());
    expect(await checkPicture(jpegNamedPng)).toMatchObject({
      ok: true,
      media: { mimeType: "image/jpeg" },
    });
    const pageNamedPng = await picture("page.png", Buffer.from("<script>alert(1)</script>"));
    expect(await checkPicture(pageNamedPng)).toEqual({
      ok: false,
      reason: "It isn't a picture ENMO can read. Export it as PNG, JPEG or WebP.",
    });
  });

  it("refuses a picture cut off part way", async () => {
    const whole = await solid(600, 600).png({ compressionLevel: 0 }).toBuffer();
    const cut = await picture("cut.png", whole.subarray(0, Math.floor(whole.length / 2)));
    expect(await checkPicture(cut)).toEqual({
      ok: false,
      reason: "The picture is damaged or cut off. Export it again.",
    });
  });

  it("refuses a picture stored on its side with a flag to turn it upright", async () => {
    const turned = await picture(
      "turned.jpg",
      await solid(160, 90).jpeg().withMetadata({ orientation: 6 }).toBuffer(),
    );
    expect(await checkPicture(turned)).toEqual({
      ok: false,
      reason:
        "The picture is stored on its side and turned upright by a flag. Export it again so it is upright.",
    });
    const upright = await picture(
      "upright.jpg",
      await solid(90, 160).jpeg().withMetadata({ orientation: 1 }).toBuffer(),
    );
    expect(await checkPicture(upright)).toMatchObject({
      ok: true,
      media: { width: 90, height: 160 },
    });
  });

  it("refuses other formats and moving pictures", async () => {
    const gif = await picture("a.gif", await solid(20, 20).gif().toBuffer());
    expect(await checkPicture(gif)).toEqual({
      ok: false,
      reason: "Only PNG, JPEG and WebP pictures can be used. Export it as one.",
    });
    // Three frames that differ (ffmpeg drops repeated ones): sharp reads it as three pages.
    const moving = path.join(FIXTURES, "moving.webp");
    expect(await checkPicture(moving)).toEqual({
      ok: false,
      reason: "Moving pictures can't be used. Export a still.",
    });
  });
});

describe("checkVideo", () => {
  it("reads an MP4 whose movie header comes first", async () => {
    expect(await checkVideo(path.join(FIXTURES, "portrait-faststart.mp4"))).toEqual({
      ok: true,
      media: { mimeType: "video/mp4", width: 108, height: 192, durationSec: 1 },
    });
  });

  it("reads an MP4 whose movie header comes after the pictures", async () => {
    expect(await checkVideo(path.join(FIXTURES, "portrait-tail.mp4"))).toEqual({
      ok: true,
      media: { mimeType: "video/mp4", width: 108, height: 192, durationSec: 2 },
    });
  });

  it("reads a MOV the way it is shown: portrait when a phone turned it", async () => {
    expect(await checkVideo(path.join(FIXTURES, "rotated.mov"))).toEqual({
      ok: true,
      media: { mimeType: "video/quicktime", width: 108, height: 192, durationSec: 1 },
    });
  });

  it("refuses sound without pictures, and anything that isn't a movie", async () => {
    expect(await checkVideo(path.join(FIXTURES, "tone.m4a"))).toEqual({
      ok: false,
      reason: "The file has no picture track. Export it as a video.",
    });
    const png = await picture("still.mp4", await solid(20, 20).png().toBuffer());
    expect(await checkVideo(png)).toEqual({
      ok: false,
      reason: "It isn't a video ENMO can read. Export it as MP4.",
    });
  });

  it("refuses a video cut off in its pictures, after a header that came first", async () => {
    const whole = await import("node:fs/promises").then((fs) =>
      fs.readFile(path.join(FIXTURES, "portrait-faststart.mp4")),
    );
    const cut = await picture("cut-start.mp4", whole.subarray(0, whole.length - 100));
    expect(await checkVideo(cut)).toEqual({
      ok: false,
      reason: "It isn't a video ENMO can read. Export it as MP4.",
    });
  });

  it("refuses a video cut off before its movie header", async () => {
    const whole = await import("node:fs/promises").then((fs) =>
      fs.readFile(path.join(FIXTURES, "portrait-tail.mp4")),
    );
    const cut = await picture("cut.mp4", whole.subarray(0, whole.length - 200));
    expect(await checkVideo(cut)).toEqual({
      ok: false,
      reason: "It isn't a video ENMO can read. Export it as MP4.",
    });
  });
});
