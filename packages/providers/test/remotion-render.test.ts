import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { getVideoMetadata } from "@remotion/renderer";
import { DEFAULT_VISUAL_STYLE } from "@enmo/shared";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { LocalStorage, RemotionAssembler, videoPosterKey, type VideoAssembleRequest } from "../src";

/*
 * One real Remotion render, end to end: two generated PNG stills (1 s each) through
 * RemotionAssembler, the pre-built @enmo/motion bundle and a real headless Chromium, into Storage,
 * then the MP4 and the poster are measured. Needs a browser, so it only runs when
 * REMOTION_BROWSER_EXECUTABLE names one (locally the Playwright headless shell) or
 * ENMO_REMOTION_SMOKE=1 lets Remotion download its own; it is reported as skipped otherwise.
 * `turbo test` builds the bundle first (^build).
 */

const BROWSER = process.env.REMOTION_BROWSER_EXECUTABLE?.trim() || null;
const ENABLED = BROWSER !== null || process.env.ENMO_REMOTION_SMOKE === "1";

async function still(colour: string): Promise<Buffer> {
  return sharp({ create: { width: 1080, height: 1920, channels: 3, background: colour } })
    .png()
    .toBuffer();
}

describe("RemotionAssembler with a real browser", () => {
  it.skipIf(!ENABLED)(
    ENABLED
      ? `renders two stills into a 2 s 1080×1920 H.264 MP4 and a JPEG poster (${BROWSER ?? "Remotion's own browser"})`
      : "renders a real MP4 (skipped: set REMOTION_BROWSER_EXECUTABLE to a Chromium or headless shell, or ENMO_REMOTION_SMOKE=1)",
    async () => {
      const dir = await mkdtemp(path.join(tmpdir(), "enmo-remotion-real-"));
      try {
        const storage = new LocalStorage({
          dir: path.join(dir, "files"),
          publicBaseUrl: "http://x/files",
        });
        await storage.put("clients/c1/assets/a.png", await still("#1C2A3A"), "image/png");
        await storage.put("clients/c1/assets/b.png", await still("#3A1C2A"), "image/png");
        const tmpDir = await mkdtemp(path.join(dir, "tmp-"));

        const request: VideoAssembleRequest = {
          clips: ["a", "b"].map((name, sceneIndex) => ({
            sceneIndex,
            kind: "IMAGE" as const,
            storageKey: `clients/c1/assets/${name}.png`,
            url: null,
            mimeType: "image/png",
            durationSec: 1,
            renderedSec: null,
            posterKey: null,
          })),
          overlays: [
            {
              sceneIndex: 0,
              text: "Iftar, iced.",
              position: "bottom",
              align: "left",
              style: "headline",
              scrim: "soft",
            },
            {
              sceneIndex: 1,
              text: "Cold brew for the long evenings",
              position: "center",
              align: "center",
              style: "caption",
              scrim: "none",
            },
          ],
          outKey: "clients/c1/videos/var1-v1.mp4",
          fonts: DEFAULT_VISUAL_STYLE.typography,
          palette: DEFAULT_VISUAL_STYLE.palette,
        };
        const assembler = new RemotionAssembler({
          storage,
          fetch: globalThis.fetch,
          browserExecutable: BROWSER,
          concurrency: 2,
          timeoutMs: 170_000,
          tmpDir,
        });

        const started = performance.now();
        const result = await assembler.assemble(request);
        const seconds = (performance.now() - started) / 1000;
        console.info(`Remotion rendered the 2 s reel in ${seconds.toFixed(1)} s`);

        expect(result).toEqual({
          composition: "EnmoReel",
          storageKey: request.outKey,
          durationSec: 2,
          posterKey: videoPosterKey(request.outKey),
          overlaysBurned: true,
          clipDurationsSec: [1, 1],
        });
        const video = path.join(dir, "files", request.outKey);
        const metadata = await getVideoMetadata(video, { logLevel: "error" });
        expect(metadata).toMatchObject({
          width: 1080,
          height: 1920,
          fps: 30,
          codec: "h264",
          audioCodec: "aac",
        });
        expect(metadata.durationInSeconds).toBeCloseTo(2, 1);
        const poster = await sharp(
          path.join(dir, "files", videoPosterKey(request.outKey)),
        ).metadata();
        expect(poster).toMatchObject({ format: "jpeg", width: 1080, height: 1920 });
        // The scratch directory (clips, outputs) is gone.
        expect(await readdir(tmpDir)).toEqual([]);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
    180_000,
  );
});
