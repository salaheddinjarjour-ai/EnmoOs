import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { designTimingIssues, validateDesign } from "@enmo/agents";
import type { DesignedProps } from "@enmo/motion/props";
import { RemotionAssembler, musicBedKey, type VideoAssembler } from "@enmo/providers";
import * as renderer from "@remotion/renderer";
import {
  CopywriterOutput,
  DesignInput,
  DesignReviewInput,
  PostVariantOverlay,
  type AgentTaskDto,
} from "@enmo/shared";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeClock } from "../../src/lib/clock";
import { adaptBasisOf, adapterMastersOf } from "../../src/orchestrator/variant-plan";
import { variantVideoKey } from "../../src/orchestrator/variant-video";
import { testDb } from "../helpers/db";
import { startHarness, type Harness, type HarnessOptions } from "../helpers/harness";
import { apiFor } from "./phase4.fixtures";
import { NOW, getPost, seedThreePlatformPlan, waitForStatus } from "./phase5.fixtures";

/*
 * Layer 3 (ADR-0005): the Designer composes a reel's motion before the Adapter cuts, judges its own
 * composition from a contact sheet of the engine's frames, and the video engine renders the spec.
 * On the harness with MockLlm and MockProvider, VIDEO_ASSEMBLER=remotion with @remotion/renderer
 * mocked (packages/providers/test/remotion-render.test.ts renders for real):
 *   - a one-reel brief runs the Designer and its review once each, stores the accepted spec (valid
 *     against the copy, designed from the masters and words the plan was cut from) with the sheet
 *     it was judged on, renders EnmoDesigned from it and exposes it on the post;
 *   - Request Changes re-runs the Designer with the feedback verbatim and the spec it replaces;
 *   - a design still "revise" after MAX_DESIGN_ITERATIONS hands the adapt task to people, and a
 *     retry runs it through;
 *   - without an engine that renders frames (the noop assembler) the review judges a sheet drawn
 *     from the spec, and the post still reaches approval.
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
let tile: Buffer;
let renders: { id: string; props: DesignedProps }[];
let stills: { id: string; frame: number; png: boolean }[];

beforeEach(async () => {
  bundle = await mkdtemp(path.join(tmpdir(), "enmo-design-bundle-"));
  await writeFile(path.join(bundle, "index.html"), "<!doctype html>");
  tile = await sharp({ create: { width: 54, height: 96, channels: 3, background: "#3A1C2A" } })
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
    const props = options.inputProps as DesignedProps;
    const frames = props.scenes.reduce((sum, scene) => sum + scene.durationInFrames, 0);
    return Promise.resolve({
      id: options.id,
      width: 1080,
      height: 1920,
      fps: 30,
      durationInFrames: frames + 90,
      props,
    } as unknown as Awaited<ReturnType<typeof renderer.selectComposition>>);
  });
  mocked.renderMedia.mockImplementation(async (options) => {
    renders.push({ id: options.composition.id, props: options.inputProps as DesignedProps });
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

/** The harness with the real RemotionAssembler (renderer mocked) as its video engine. */
async function startWithRemotion(options: HarnessOptions = {}): Promise<Harness> {
  const late: { real?: RemotionAssembler } = {};
  const assembler: VideoAssembler = {
    name: "remotion",
    assemble: (request) => late.real!.assemble(request),
    renderStills: (request, frames) => late.real!.renderStills(request, frames),
  };
  harness = await startHarness({
    clock: new FakeClock(NOW),
    videoAssembler: assembler,
    ...options,
    env: { VIDEO_ASSEMBLER: "remotion", ...options.env },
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

/** One Instagram reel, its plan approved. */
async function runOneReel(h: Harness) {
  const seeded = await seedThreePlatformPlan(h, [{ type: "REEL", platforms: ["INSTAGRAM"] }]);
  await apiFor(h, seeded.cookie)("POST", `/v1/task-graphs/${seeded.graphId}/approve`, {});
  const post = await testDb().post.findFirstOrThrow({ where: { campaignId: seeded.campaignId } });
  return { seeded, post };
}

function adaptTask(postId: string) {
  return testDb().agentTask.findFirstOrThrow({
    where: { postId, action: "adapt" },
    orderBy: { createdAt: "desc" },
  });
}

/** The Visual Director's runs of `action` for the post's tasks, oldest first. */
function designRuns(postId: string, action: "design" | "designReview") {
  return testDb().agentRun.findMany({
    where: { task: { postId }, agent: "VISUAL_DIRECTOR", action },
    orderBy: { createdAt: "asc" },
  });
}

async function variantOf(postId: string) {
  const [variant] = await testDb().postVariant.findMany({
    where: { postId },
    include: {
      frames: { where: { role: "VARIANT_FRAME", isCurrent: true }, orderBy: { position: "asc" } },
    },
  });
  expect(variant).toBeDefined();
  return { ...variant!, parsed: PostVariantOverlay.parse(variant!.overlay) };
}

describe("layer 3: the Designer composes the reel", () => {
  it("designs the reel from its takes, judges it on the engine's contact sheet and renders EnmoDesigned from the spec", async () => {
    const h = await startWithRemotion();
    const { seeded, post } = await runOneReel(h);
    await waitForStatus(h, post.id, "PENDING_APPROVAL");

    // One composition and one review, both inside the adapt task.
    const adapt = await adaptTask(post.id);
    expect(adapt.status).toBe("SUCCEEDED");
    const designs = await designRuns(post.id, "design");
    const reviews = await designRuns(post.id, "designReview");
    expect(designs.map((run) => [run.taskId, run.outcome])).toEqual([[adapt.id, "OK"]]);
    expect(reviews.map((run) => [run.taskId, run.outcome])).toEqual([[adapt.id, "OK"]]);

    const copy = CopywriterOutput.parse(
      (await testDb().post.findUniqueOrThrow({ where: { id: post.id } })).copy,
    );
    const { parsed, frames, id: variantId } = await variantOf(post.id);
    const design = parsed.design!;
    // The stored spec is the one the Designer was asked for, valid against the copy it was set from.
    const input = DesignInput.parse(designs[0]!.inputSnapshot);
    expect(input.attempt).toBe(1);
    expect(input.feedback).toBeNull();
    expect(input.previousSpec).toBeNull();
    expect(validateDesign(design.spec, input)).toEqual([]);
    expect(designTimingIssues(design.spec, copy.script!)).toEqual([]);
    expect(design.spec.scenes.map((scene) => scene.sceneIndex)).toEqual(
      copy.script!.scenes.map((scene) => scene.index),
    );
    const masters = await adapterMastersOf(testDb(), post.id);
    expect(design.basis).toBe(adaptBasisOf(masters, copy));
    expect(design.iterations).toBe(1);
    expect(design.review).toMatchObject({ verdict: "accept", attempt: 1, placeholder: false });

    // The review looked at the engine's frames: one PNG still per sheet tile, kept as one PNG.
    const reviewInput = DesignReviewInput.parse(reviews[0]!.inputSnapshot);
    expect(reviewInput.sheet.placeholder).toBe(false);
    const sheetStills = stills.filter((still) => still.png);
    expect(sheetStills).toHaveLength(reviewInput.sheet.tiles.length);
    expect(sheetStills.map((still) => still.frame)).toEqual(
      reviewInput.sheet.tiles.map((tileInfo) => tileInfo.frame),
    );
    expect(sheetStills.every((still) => still.id === "EnmoDesigned")).toBe(true);
    const sheet = await h.deps.storage.get(design.review!.sheetKey!);
    expect(sheet?.contentType).toBe("image/png");
    const meta = await sharp(sheet!.body).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual([
      "png",
      reviewInput.sheet.width,
      reviewInput.sheet.height,
    ]);

    // The video was rendered as EnmoDesigned from exactly the stored spec.
    expect(renders).toHaveLength(1);
    expect(renders[0]!.id).toBe("EnmoDesigned");
    expect(renders[0]!.props.spec).toEqual(design.spec);
    expect(stills.filter((still) => !still.png)).toHaveLength(1);
    const key = variantVideoKey(post.clientId, variantId, 1);
    expect(parsed.video).toMatchObject({
      assembler: "remotion",
      composition: "EnmoDesigned",
      storageKey: key,
      clipAssetIds: frames.map((frame) => frame.parentAssetId),
    });
    expect((await h.deps.storage.get(key))?.body.equals(REEL)).toBe(true);

    // The bed the spec names is in Storage for the web Player, and the post exposes it all.
    const bedKey = musicBedKey(design.spec.music.bed);
    expect(design.musicKey).toBe(bedKey);
    expect(design.musicUrl).toBe(h.deps.storage.publicUrl(bedKey));
    expect((await h.deps.storage.get(bedKey))?.contentType).toBe("audio/mp4");
    const dto = await getPost(h, seeded, post.id);
    expect(dto.variants[0]!.design).toEqual({
      spec: design.spec,
      musicUrl: design.musicUrl,
      review: design.review,
      iterations: 1,
    });
    expect(dto.variants[0]!.video).toMatchObject({ composition: "EnmoDesigned" });
  }, 120_000);

  it("re-runs the Designer with a change request verbatim, the previous spec beside it", async () => {
    const h = await startWithRemotion();
    const { seeded, post } = await runOneReel(h);
    await waitForStatus(h, post.id, "PENDING_APPROVAL");
    const first = (await variantOf(post.id)).parsed.design!;

    const round = await testDb().approvalRequest.findFirstOrThrow({ where: { postId: post.id } });
    const feedback = "  Bigger words on the cup.\n\tLand the hit ON the price, not after.  ";
    await apiFor(h, seeded.cookie)("POST", `/v1/approvals/${round.id}/decision`, {
      decision: "REQUEST_CHANGES",
      feedback,
      target: "VISUAL",
    });
    await h.waitFor(async () => {
      const row = await testDb().post.findUniqueOrThrow({ where: { id: post.id } });
      return row.status === "PENDING_APPROVAL" && row.revision === 1 ? row : null;
    }, 45_000);
    const revision = await testDb().agentTask.findMany({
      where: { postId: post.id, revision: 1 },
      orderBy: { createdAt: "asc" },
    });
    expect(revision.map((task) => [task.action, task.status])).toEqual([
      ["direct", "SUCCEEDED"],
      ["adapt", "SUCCEEDED"],
      ["qa", "SUCCEEDED"],
    ]);

    const designs = await designRuns(post.id, "design");
    expect(designs).toHaveLength(2);
    const input = DesignInput.parse(designs[1]!.inputSnapshot);
    expect(input.feedback).toEqual({
      verbatim: feedback,
      source: "HUMAN",
      decisionId: expect.any(String) as string,
    });
    expect(input.previousSpec).toEqual(first.spec);
    expect(input.attempt).toBe(1);

    // The frames were cut again and the new video rendered from the new design.
    const { parsed, frames, id } = await variantOf(post.id);
    expect(frames.every((frame) => frame.version === 2)).toBe(true);
    expect(parsed.design!.spec).not.toEqual(first.spec);
    expect(parsed.video).toMatchObject({
      composition: "EnmoDesigned",
      storageKey: variantVideoKey(post.clientId, id, 2),
    });
    expect(renders).toHaveLength(2);
    expect(renders[1]!.props.spec).toEqual(parsed.design!.spec);
  }, 120_000);

  it("hands the adapt task to people when the design is still weak after its iterations, and a retry runs it through", async () => {
    const h = await startWithRemotion({
      env: { MOCK_LLM_FAULTS: "VISUAL_DIRECTOR.designReview:weak*3" },
    });
    const { seeded, post } = await runOneReel(h);
    const escalated = await h.waitFor(async () => {
      const task = await adaptTask(post.id);
      return task.status === "ESCALATED" ? task : null;
    }, 45_000);
    expect(escalated.error).toMatch(/design/);
    expect(escalated.error).toMatch(/weak/);
    // 1 + MAX_DESIGN_ITERATIONS compositions, each reviewed; nothing was planned or rendered.
    expect(h.deps.config.MAX_DESIGN_ITERATIONS).toBe(2);
    expect(await designRuns(post.id, "design")).toHaveLength(3);
    expect(await designRuns(post.id, "designReview")).toHaveLength(3);
    expect(
      (await designRuns(post.id, "design")).map(
        (run) => DesignInput.parse(run.inputSnapshot).attempt,
      ),
    ).toEqual([1, 2, 3]);
    expect(
      (await designRuns(post.id, "design")).map(
        (run) => DesignInput.parse(run.inputSnapshot).reviewNotes !== null,
      ),
    ).toEqual([false, true, true]);
    expect(await testDb().postVariant.count({ where: { postId: post.id } })).toBe(0);
    expect(renders).toHaveLength(0);
    const postRow = await testDb().post.findUniqueOrThrow({ where: { id: post.id } });
    expect(postRow.needsAttention).toBe(true);

    // The fault is spent: a retry composes, is accepted, and the post reaches approval.
    const resolved = await apiFor(h, seeded.cookie)<AgentTaskDto>(
      "POST",
      `/v1/agent-tasks/${escalated.id}/resolve`,
      { action: "retry" },
    );
    expect(resolved.status).not.toBe("ESCALATED");
    await waitForStatus(h, post.id, "PENDING_APPROVAL");
    expect((await adaptTask(post.id)).status).toBe("SUCCEEDED");
    expect(await designRuns(post.id, "design")).toHaveLength(4);
    const { parsed } = await variantOf(post.id);
    expect(parsed.design?.review).toMatchObject({ verdict: "accept", attempt: 1 });
    expect(parsed.video).toMatchObject({ composition: "EnmoDesigned" });
  }, 120_000);

  it("judges a placeholder sheet when the engine renders no frames, and the post still reaches approval", async () => {
    harness = await startHarness({ clock: new FakeClock(NOW) });
    const h = harness;
    expect(h.deps.videoAssembler.name).toBe("noop");
    const { seeded, post } = await runOneReel(h);
    await waitForStatus(h, post.id, "PENDING_APPROVAL");
    const { parsed } = await variantOf(post.id);
    expect(parsed.design).not.toBeNull();
    expect(parsed.design!.review).toMatchObject({ verdict: "accept", placeholder: true });
    const reviews = await designRuns(post.id, "designReview");
    expect(DesignReviewInput.parse(reviews[0]!.inputSnapshot).sheet.placeholder).toBe(true);
    const sheet = await h.deps.storage.get(parsed.design!.review!.sheetKey!);
    expect((await sharp(sheet!.body).metadata()).format).toBe("png");
    expect(parsed.video).toMatchObject({ assembler: "noop", composition: null });
    const dto = await getPost(h, seeded, post.id);
    expect(dto.variants[0]!.video?.composition).toBeNull();
    expect(dto.variants[0]!.design?.spec).toEqual(parsed.design!.spec);
    expect(mocked.renderStill).not.toHaveBeenCalled();
  }, 120_000);
});
