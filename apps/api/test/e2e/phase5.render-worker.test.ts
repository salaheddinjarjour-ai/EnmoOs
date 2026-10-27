import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  MockProvider,
  RemotionAssembler,
  type VideoAssembleRequest,
  type VideoAssembleResult,
  type VideoAssembler,
  type VisualProvider,
} from "@enmo/providers";
import * as renderer from "@remotion/renderer";
import { CapabilitiesResponse, PostVariantOverlay } from "@enmo/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDeps, type Deps } from "../../src/deps";
import { startWorkers, type WorkerRuntime } from "../../src/jobs/runtime";
import { FakeClock } from "../../src/lib/clock";
import { variantVideoKey } from "../../src/orchestrator/variant-video";
import { testConfig } from "../helpers/app";
import { testDb } from "../helpers/db";
import { startHarness, type Harness } from "../helpers/harness";
import { apiFor } from "./phase4.fixtures";
import { NOW, getPost, seedThreePlatformPlan, waitForStatus } from "./phase5.fixtures";

/*
 * The render-worker split (docs/RENDER_WORKER.md): the API consumes `agents,ops` and a second
 * process on the same Redis prefix consumes `media` with the Remotion engine (WORKER_QUEUES).
 * A reel runs the whole pipeline across the two: the API plans, writes, directs, reviews, adapts
 * and checks; the worker renders every take, cuts the frames and assembles the video. The API's
 * own visual provider and video assembler are never asked to render anything: here they throw
 * if they are, which would fail the post and the test. @remotion/renderer is mocked as in
 * phase5.remotion.test.ts (no browser here; packages/providers/test/remotion-render.test.ts
 * renders for real), so what is proven is which process does what, and that the API, which
 * names VIDEO_ASSEMBLER=remotion without ever loading it, reports the engine the worker runs.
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
const REEL = Buffer.from("render-worker-reel-mp4");
const POSTER = Buffer.from("render-worker-poster-jpeg");

const NEVER_RENDERS = "the API process must never render: media is not in its WORKER_QUEUES";
const NEVER_ASSEMBLES = "the API process must never assemble: media is not in its WORKER_QUEUES";

/** The API side's visual provider: plans with MockProvider's capabilities, never renders. */
class ApiSideVisual implements VisualProvider {
  readonly name = "mock" as const;
  readonly #mock = new MockProvider();
  calls = 0;

  capabilities() {
    return this.#mock.capabilities();
  }

  submit(): ReturnType<VisualProvider["submit"]> {
    this.calls += 1;
    return Promise.reject(new Error(NEVER_RENDERS));
  }

  status(): ReturnType<VisualProvider["status"]> {
    this.calls += 1;
    return Promise.reject(new Error(NEVER_RENDERS));
  }
}

/** The API side's video engine: named for QA and the capabilities, never run. */
class ApiSideAssembler implements VideoAssembler {
  readonly name = "remotion" as const;
  calls = 0;

  assemble(): Promise<VideoAssembleResult> {
    this.calls += 1;
    return Promise.reject(new Error(NEVER_ASSEMBLES));
  }
}

let harness: Harness | undefined;
let worker: { deps: Deps; runtime: WorkerRuntime } | undefined;
let bundle: string;
let renders = 0;

beforeEach(async () => {
  bundle = await mkdtemp(path.join(tmpdir(), "enmo-render-worker-bundle-"));
  await writeFile(path.join(bundle, "index.html"), "<!doctype html>");
  renders = 0;
  const browser = { close: vi.fn(() => Promise.resolve()) };
  mocked.makeCancelSignal.mockReturnValue({
    cancelSignal: () => undefined,
    cancel: () => undefined,
  });
  mocked.ensureBrowser.mockResolvedValue({ type: "local-puppeteer-browser", path: "/x" });
  mocked.openBrowser.mockResolvedValue(browser as unknown as renderer.HeadlessBrowser);
  mocked.selectComposition.mockImplementation((options) => {
    const props = options.inputProps as {
      scenes: { durationInFrames: number }[];
      endCard: unknown;
    };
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
    renders += 1;
    await writeFile(options.outputLocation!, REEL);
    return { buffer: null, slowestFrames: [], contentType: "video/mp4" };
  });
  mocked.renderStill.mockImplementation(async (options) => {
    await writeFile(options.output!, POSTER);
    return { buffer: null, contentType: "image/jpeg" };
  });
});

afterEach(async () => {
  // The worker first: the harness's stop() obliterates the queues they share.
  await worker?.runtime.close();
  await worker?.deps.close();
  worker = undefined;
  await harness?.stop();
  harness = undefined;
  vi.clearAllMocks();
  await rm(bundle, { recursive: true, force: true });
});

/** The render worker: media only, the real RemotionAssembler, the harness's storage and Redis prefix. */
async function startRenderWorker(h: Harness): Promise<{ deps: Deps; runtime: WorkerRuntime }> {
  const late: { real?: RemotionAssembler } = {};
  const assembler: VideoAssembler = {
    name: "remotion",
    assemble: (request: VideoAssembleRequest) => late.real!.assemble(request),
  };
  const deps = createDeps(
    testConfig({
      STORAGE_LOCAL_DIR: h.storageDir,
      WORKER_QUEUES: "media",
      VIDEO_ASSEMBLER: "remotion",
      SCHEDULERS_ENABLED: "false",
    }),
    { clock: h.clock, queuePrefix: h.deps.queues.prefix, videoAssembler: assembler },
  );
  late.real = new RemotionAssembler({
    storage: deps.storage,
    fetch: globalThis.fetch,
    browserExecutable: null,
    concurrency: 1,
    timeoutMs: 30_000,
    serveUrl: bundle,
  });
  const runtime = await startWorkers(deps, { schedulers: false });
  return { deps, runtime };
}

describe("the render worker split (WORKER_QUEUES)", () => {
  it("has the API plan, direct, review, adapt and check a reel while the worker renders, cuts and assembles it", async () => {
    const visual = new ApiSideVisual();
    const apiAssembler = new ApiSideAssembler();
    const h = (harness = await startHarness({
      clock: new FakeClock(NOW),
      env: { WORKER_QUEUES: "agents,ops", VIDEO_ASSEMBLER: "remotion" },
      visual,
      videoAssembler: apiAssembler,
    }));
    expect(h.deps.config.WORKER_QUEUES).toEqual(["agents", "ops"]);
    worker = await startRenderWorker(h);
    expect(worker.deps.config.WORKER_QUEUES).toEqual(["media"]);
    expect(worker.deps.queues.prefix).toBe(h.deps.queues.prefix);

    const seeded = await seedThreePlatformPlan(h, [{ type: "REEL" }]);
    const api = apiFor(h, seeded.cookie);
    // The API names the engine the worker runs, so QA and the status read "remotion".
    const capabilities = CapabilitiesResponse.parse(await api("GET", "/v1/capabilities"));
    expect(capabilities.videoAssembly).toBe("remotion");

    await api("POST", `/v1/task-graphs/${seeded.graphId}/approve`, {});
    const post = await testDb().post.findFirstOrThrow({ where: { campaignId: seeded.campaignId } });
    await waitForStatus(h, post.id, "PENDING_APPROVAL");

    // Every take rendered (by the worker's MockProvider), every video assembled (by the worker).
    const takes = await testDb().asset.findMany({ where: { postId: post.id, role: "SHOT" } });
    expect(takes.length).toBeGreaterThan(0);
    expect(takes.every((take) => take.status === "READY" && take.provider === "mock")).toBe(true);
    const variants = await testDb().postVariant.findMany({ where: { postId: post.id } });
    expect(variants).toHaveLength(3);
    expect(renders).toBe(3);
    for (const variant of variants) {
      const video = PostVariantOverlay.parse(variant.overlay).video!;
      const key = variantVideoKey(post.clientId, variant.id, 1);
      expect(video).toMatchObject({ assembler: "remotion", storageKey: key, overlaysBurned: true });
      expect((await h.deps.storage.get(key))?.body.equals(REEL)).toBe(true);
    }
    const dto = await getPost(h, seeded, post.id);
    expect(dto.variants.every((variant) => variant.video?.assembler === "remotion")).toBe(true);

    // The API process never rendered or assembled anything itself.
    expect(visual.calls).toBe(0);
    expect(apiAssembler.calls).toBe(0);
  }, 120_000);
});
