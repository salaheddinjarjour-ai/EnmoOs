import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { sceneFrames, type ReelProps } from "@enmo/motion/props";
import { RemotionAssembler, type VideoAssembler } from "@enmo/providers";
import * as renderer from "@remotion/renderer";
import {
  CapabilitiesResponse,
  CopywriterOutput,
  PostVariantOverlay,
  VariantFrameParams,
} from "@enmo/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeClock } from "../../src/lib/clock";
import { variantVideoKey } from "../../src/orchestrator/variant-video";
import { testDb } from "../helpers/db";
import { startHarness, type Harness } from "../helpers/harness";
import { apiFor } from "./phase4.fixtures";
import { NOW, getPost, seedThreePlatformPlan, waitForStatus } from "./phase5.fixtures";

/*
 * video.assemble with VIDEO_ASSEMBLER=remotion: the real RemotionAssembler, with @remotion/renderer
 * mocked (no browser here; packages/providers/test/remotion-render.test.ts renders for real). Each
 * video variant's scenes reach the composition as EnmoReel props: the frames' masters in scene
 * order, served from 127.0.0.1, timed by the copy's scenes, with the frames' overlays, the client's
 * palette and fonts and its name on the end card. The variant keeps the MP4 (overlays burned in,
 * the reel's length) and its poster, and the capabilities name the engine.
 */

vi.mock("@remotion/renderer", () => ({
  ensureBrowser: vi.fn(),
  openBrowser: vi.fn(),
  selectComposition: vi.fn(),
  renderMedia: vi.fn(),
  renderStill: vi.fn(),
  makeCancelSignal: vi.fn(),
}));

const mocked = vi.mocked(renderer);
const REEL = Buffer.from("remotion-reel-mp4");
const POSTER = Buffer.from("remotion-poster-jpeg");

let harness: Harness | undefined;
let bundle: string;
/** The props of every render, and what each scene's URL answered while it ran. */
let renders: { props: ReelProps; served: Buffer[] }[];

beforeEach(async () => {
  bundle = await mkdtemp(path.join(tmpdir(), "enmo-reel-bundle-"));
  await writeFile(path.join(bundle, "index.html"), "<!doctype html>");
  renders = [];
  const browser = { close: vi.fn(() => Promise.resolve()) };
  mocked.makeCancelSignal.mockReturnValue({
    cancelSignal: () => undefined,
    cancel: () => undefined,
  });
  mocked.ensureBrowser.mockResolvedValue({ type: "local-puppeteer-browser", path: "/x" });
  mocked.openBrowser.mockResolvedValue(browser as unknown as renderer.HeadlessBrowser);
  mocked.selectComposition.mockImplementation((options) => {
    const props = options.inputProps as ReelProps;
    const frames = props.scenes.reduce((sum, scene) => sum + scene.durationInFrames, 0);
    return Promise.resolve({
      id: "EnmoReel",
      width: 1080,
      height: 1920,
      fps: 30,
      durationInFrames: frames + (props.endCard ? 45 : 0),
      props,
    } as unknown as Awaited<ReturnType<typeof renderer.selectComposition>>);
  });
  mocked.renderMedia.mockImplementation(async (options) => {
    const props = options.inputProps as ReelProps;
    const served = await Promise.all(
      props.scenes.map(async (scene) => Buffer.from(await (await fetch(scene.src)).arrayBuffer())),
    );
    renders.push({ props, served });
    await writeFile(options.outputLocation!, REEL);
    return { buffer: null, slowestFrames: [], contentType: "video/mp4" };
  });
  mocked.renderStill.mockImplementation(async (options) => {
    await writeFile(options.output!, POSTER);
    return { buffer: null, contentType: "image/jpeg" };
  });
});

afterEach(async () => {
  await harness?.stop();
  harness = undefined;
  vi.clearAllMocks();
  await rm(bundle, { recursive: true, force: true });
});

async function start(): Promise<Harness> {
  // The assembler needs the harness's Storage, which exists only once the harness does.
  const late: { real?: RemotionAssembler } = {};
  const assembler: VideoAssembler = {
    name: "remotion",
    assemble: (request) => late.real!.assemble(request),
  };
  harness = await startHarness({
    clock: new FakeClock(NOW),
    env: { VIDEO_ASSEMBLER: "remotion" },
    videoAssembler: assembler,
  });
  late.real = new RemotionAssembler({
    storage: harness.deps.storage,
    fetch: globalThis.fetch,
    browserExecutable: null,
    concurrency: 1,
    timeoutMs: 30_000,
    serveUrl: bundle,
  });
  return harness;
}

describe("video variants with VIDEO_ASSEMBLER=remotion", () => {
  it("renders each video variant's scenes as the EnmoReel, closing on the client's name, and keeps the MP4 and poster", async () => {
    const h = await start();
    const seeded = await seedThreePlatformPlan(h, [{ type: "REEL" }]);
    const api = apiFor(h, seeded.cookie);
    const capabilities = CapabilitiesResponse.parse(await api("GET", "/v1/capabilities"));
    expect(capabilities.videoAssembly).toBe("remotion");
    await api("POST", `/v1/task-graphs/${seeded.graphId}/approve`, {});
    const post = await testDb().post.findFirstOrThrow({ where: { campaignId: seeded.campaignId } });
    await waitForStatus(h, post.id, "PENDING_APPROVAL");

    const copy = CopywriterOutput.parse(
      (await testDb().post.findUniqueOrThrow({ where: { id: post.id } })).copy,
    );
    const scenes = copy.script!.scenes;
    const client = await testDb().client.findUniqueOrThrow({ where: { id: post.clientId } });
    const variants = await testDb().postVariant.findMany({
      where: { postId: post.id },
      include: {
        frames: {
          where: { role: "VARIANT_FRAME", isCurrent: true },
          orderBy: { position: "asc" },
        },
      },
    });
    // Instagram, Facebook and TikTok reels: one render each.
    expect(variants).toHaveLength(3);
    expect(renders).toHaveLength(3);

    const dto = await getPost(h, seeded, post.id);
    for (const [index, variant] of variants.entries()) {
      const key = variantVideoKey(post.clientId, variant.id, 1);
      const posterKey = key.replace(/\.mp4$/, "-poster.jpg");
      const video = PostVariantOverlay.parse(variant.overlay).video!;
      const frames = sceneFrames(scenes.map((scene) => scene.durationSec));
      const scenesFrames = frames.reduce((sum, count) => sum + count, 0);
      expect(video).toEqual({
        assembler: "remotion",
        storageKey: key,
        url: h.deps.storage.publicUrl(key),
        posterKey,
        posterUrl: h.deps.storage.publicUrl(posterKey),
        durationSec: (scenesFrames + 45) / 30,
        overlaysBurned: true,
        clipAssetIds: variant.frames.map((frame) => frame.parentAssetId),
        clipDurationsSec: scenes.map((scene) => scene.durationSec),
      });
      expect(dto.variants.find((v) => v.id === variant.id)!.video).toMatchObject({
        assembler: "remotion",
        overlaysBurned: true,
      });
      expect((await h.deps.storage.get(key))?.body.equals(REEL)).toBe(true);
      expect((await h.deps.storage.get(posterKey))?.body.equals(POSTER)).toBe(true);

      // What the composition got: the masters in scene order, the frames' words, the brand.
      const render = renders[index]!;
      const masters = await testDb().asset.findMany({
        where: { id: { in: variant.frames.map((frame) => frame.parentAssetId!) } },
      });
      expect(render.props.scenes).toHaveLength(variant.frames.length);
      for (const [position, frame] of variant.frames.entries()) {
        const scene = render.props.scenes[position]!;
        const master = masters.find((take) => take.id === frame.parentAssetId)!;
        const stored = await h.deps.storage.get(master.storageKey!);
        expect(render.served[position]!.equals(stored!.body)).toBe(true);
        expect(scene.src).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/clip-\d\d\.png$/);
        expect(scene.kind).toBe("IMAGE");
        const overlay = VariantFrameParams.parse(frame.params).overlay;
        expect(scene.overlays).toEqual(overlay ? [overlay] : []);
      }
      expect(render.props.scenes.map((scene) => scene.durationInFrames)).toEqual(frames);
      expect(render.props.endCard).toEqual({ name: client.name });
      expect(render.props.palette).toMatchObject({
        background: expect.stringMatching(/^#/) as unknown,
      });
    }
  }, 120_000);
});
