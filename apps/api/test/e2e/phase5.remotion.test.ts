import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  DESIGNED_END_CARD_FRAMES,
  sceneFrames,
  type DesignedProps,
  type ReelProps,
} from "@enmo/motion/props";
import { RemotionAssembler, type VideoAssembler } from "@enmo/providers";
import * as renderer from "@remotion/renderer";
import {
  CapabilitiesResponse,
  CopywriterOutput,
  DEFAULT_VISUAL_STYLE,
  PostVariantOverlay,
  VariantFrameParams,
} from "@enmo/shared";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeClock } from "../../src/lib/clock";
import { variantVideoKey } from "../../src/orchestrator/variant-video";
import { testDb } from "../helpers/db";
import { startHarness, type Harness } from "../helpers/harness";
import { apiFor } from "./phase4.fixtures";
import { NOW, getPost, seedThreePlatformPlan, waitForStatus } from "./phase5.fixtures";

/*
 * video.assemble with VIDEO_ASSEMBLER=remotion: the real RemotionAssembler, with @remotion/renderer
 * mocked (no browser here; packages/providers/test/remotion-render.test.ts renders for real). A
 * reel now goes through the Designer first (ADR-0005), so each video variant's scenes reach the
 * EnmoDesigned composition: the frames' masters in scene order, served from 127.0.0.1, timed by the
 * copy's scenes, with the Designer's spec, the client's palette, fonts and name, and the music bed
 * the spec names served beside the clips. The variant keeps the MP4 (the composition named on it,
 * the reel's length) and its poster, and the capabilities name the engine. A request without a
 * design still renders the EnmoReel template.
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

type Props = ReelProps | DesignedProps;

let harness: Harness | undefined;
let bundle: string;
/** The props of every render, and what each scene's URL (and the music's) answered while it ran. */
let renders: { id: string; props: Props; served: Buffer[]; music: Buffer | null }[];
/** Every still: the composition and the frame, and whether it was a PNG (a contact sheet tile). */
let stills: { id: string; frame: number; png: boolean }[];
let tile: Buffer;

function isDesigned(props: Props): props is DesignedProps {
  return "spec" in props;
}

beforeEach(async () => {
  bundle = await mkdtemp(path.join(tmpdir(), "enmo-reel-bundle-"));
  await writeFile(path.join(bundle, "index.html"), "<!doctype html>");
  tile = await sharp({ create: { width: 54, height: 96, channels: 3, background: "#224466" } })
    .png()
    .toBuffer();
  renders = [];
  stills = [];
  const browser = { close: vi.fn(() => Promise.resolve()) };
  mocked.makeCancelSignal.mockReturnValue({
    cancelSignal: () => undefined,
    cancel: () => undefined,
  });
  mocked.ensureBrowser.mockResolvedValue({ type: "local-puppeteer-browser", path: "/x" });
  mocked.openBrowser.mockResolvedValue(browser as unknown as renderer.HeadlessBrowser);
  mocked.selectComposition.mockImplementation((options) => {
    const props = options.inputProps as Props;
    const frames = props.scenes.reduce((sum, scene) => sum + scene.durationInFrames, 0);
    const tail = isDesigned(props) ? DESIGNED_END_CARD_FRAMES : props.endCard ? 45 : 0;
    return Promise.resolve({
      id: options.id,
      width: 1080,
      height: 1920,
      fps: 30,
      durationInFrames: frames + tail,
      props,
    } as unknown as Awaited<ReturnType<typeof renderer.selectComposition>>);
  });
  mocked.renderMedia.mockImplementation(async (options) => {
    const props = options.inputProps as Props;
    const served = await Promise.all(
      props.scenes.map(async (scene) => Buffer.from(await (await fetch(scene.src)).arrayBuffer())),
    );
    const music =
      isDesigned(props) && props.musicSrc
        ? Buffer.from(await (await fetch(props.musicSrc)).arrayBuffer())
        : null;
    renders.push({ id: options.composition.id, props, served, music });
    await writeFile(options.outputLocation!, REEL);
    return { buffer: null, slowestFrames: [], contentType: "video/mp4" };
  });
  mocked.renderStill.mockImplementation(async (options) => {
    const png = options.imageFormat === "png";
    stills.push({ id: options.composition.id, frame: options.frame ?? 0, png });
    await writeFile(options.output!, png ? tile : POSTER);
    return { buffer: null, contentType: png ? "image/png" : "image/jpeg" };
  });
});

afterEach(async () => {
  await harness?.stop();
  harness = undefined;
  vi.clearAllMocks();
  await rm(bundle, { recursive: true, force: true });
});

async function start(): Promise<{ h: Harness; real: RemotionAssembler }> {
  // The assembler needs the harness's Storage, which exists only once the harness does.
  const late: { real?: RemotionAssembler } = {};
  const assembler: VideoAssembler = {
    name: "remotion",
    assemble: (request) => late.real!.assemble(request),
    renderStills: (request, frames) => late.real!.renderStills(request, frames),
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
  return { h: harness, real: late.real };
}

describe("video variants with VIDEO_ASSEMBLER=remotion", () => {
  it("renders each video variant's scenes as the Designer's EnmoDesigned composition, with the bed, and keeps the MP4 and poster", async () => {
    const { h, real } = await start();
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
    // Instagram, Facebook and TikTok reels: one render each, all designed.
    expect(variants).toHaveLength(3);
    expect(renders).toHaveLength(3);
    expect(renders.map((render) => render.id)).toEqual(Array(3).fill("EnmoDesigned"));
    // The Designer's contact sheet was drawn by the engine (PNG stills), then one poster per video.
    expect(stills.filter((still) => still.png).length).toBeGreaterThan(0);
    expect(stills.filter((still) => !still.png)).toHaveLength(3);

    const dto = await getPost(h, seeded, post.id);
    const frames = sceneFrames(scenes.map((scene) => scene.durationSec));
    const scenesFrames = frames.reduce((sum, count) => sum + count, 0);
    for (const [index, variant] of variants.entries()) {
      const key = variantVideoKey(post.clientId, variant.id, 1);
      const posterKey = key.replace(/\.mp4$/, "-poster.jpg");
      const overlay = PostVariantOverlay.parse(variant.overlay);
      const video = overlay.video!;
      const design = overlay.design!;
      expect(video).toEqual({
        assembler: "remotion",
        composition: "EnmoDesigned",
        storageKey: key,
        url: h.deps.storage.publicUrl(key),
        posterKey,
        posterUrl: h.deps.storage.publicUrl(posterKey),
        durationSec: (scenesFrames + DESIGNED_END_CARD_FRAMES) / 30,
        overlaysBurned: true,
        clipAssetIds: variant.frames.map((frame) => frame.parentAssetId),
        clipDurationsSec: scenes.map((scene) => scene.durationSec),
      });
      expect(dto.variants.find((v) => v.id === variant.id)!.video).toMatchObject({
        assembler: "remotion",
        composition: "EnmoDesigned",
        overlaysBurned: true,
      });
      expect((await h.deps.storage.get(key))?.body.equals(REEL)).toBe(true);
      expect((await h.deps.storage.get(posterKey))?.body.equals(POSTER)).toBe(true);

      // What the composition got: the masters in scene order, the spec, the brand, the bed.
      const render = renders[index]!;
      const props = render.props as DesignedProps;
      const masters = await testDb().asset.findMany({
        where: { id: { in: variant.frames.map((frame) => frame.parentAssetId!) } },
      });
      expect(props.scenes).toHaveLength(variant.frames.length);
      for (const [position, frame] of variant.frames.entries()) {
        const scene = props.scenes[position]!;
        const master = masters.find((take) => take.id === frame.parentAssetId)!;
        const stored = await h.deps.storage.get(master.storageKey!);
        expect(render.served[position]!.equals(stored!.body)).toBe(true);
        expect(scene.src).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/clip-\d\d\.png$/);
        expect(scene.kind).toBe("IMAGE");
        // The frames' overlays are the Adapter's; the designed reel sets the spec's cards instead.
        expect(VariantFrameParams.parse(frame.params).overlay).not.toBeUndefined();
        expect("overlays" in scene).toBe(false);
      }
      expect(props.scenes.map((scene) => scene.durationInFrames)).toEqual(frames);
      expect(props.spec).toEqual(design.spec);
      expect(props.brandName).toBe(client.name);
      expect(props.musicSrc).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/music\.m4a$/);
      expect(render.music?.length).toBeGreaterThan(0);
      expect(props.palette).toMatchObject({
        background: expect.stringMatching(/^#/) as unknown,
      });
    }

    // Without a design the same clips render the EnmoReel template.
    const first = variants[0]!;
    const masters = await testDb().asset.findMany({
      where: { id: { in: first.frames.map((frame) => frame.parentAssetId!) } },
    });
    const plain = await real.assemble({
      clips: first.frames.map((frame, position) => {
        const master = masters.find((take) => take.id === frame.parentAssetId)!;
        return {
          sceneIndex: position,
          kind: master.kind,
          storageKey: master.storageKey,
          url: master.url,
          mimeType: master.mimeType,
          durationSec: scenes[position]!.durationSec,
          renderedSec: null,
          posterKey: null,
        };
      }),
      overlays: [],
      outKey: `clients/${post.clientId}/videos/plain.mp4`,
      fonts: DEFAULT_VISUAL_STYLE.typography,
      palette: DEFAULT_VISUAL_STYLE.palette,
      brandName: client.name,
    });
    expect(plain.composition).toBe("EnmoReel");
    expect(renders.at(-1)!.id).toBe("EnmoReel");
    expect((renders.at(-1)!.props as ReelProps).endCard).toEqual({ name: client.name });
  }, 120_000);
});
