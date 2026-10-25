import type { Asset } from "@enmo/db";
import { HiggsfieldProvider, NoopAssembler, higgsfieldSeed } from "@enmo/providers";
import {
  AI_LOOK_NEGATIVE_TERMS,
  NO_LETTERING,
  AssetParams,
  AssetReview,
  CapabilitiesResponse,
  FORMAT_PIXELS,
  VisualStyleTokens,
  variantFormat,
  type AgentTaskDto,
  type PostDto,
} from "@enmo/shared";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_PIPELINE_ACTIONS } from "../../src/config";
import { FakeClock } from "../../src/lib/clock";
import { currentContentHash } from "../../src/orchestrator/approval-round";
import { takeParams } from "../../src/orchestrator/takes";
import { variantVideoKey } from "../../src/orchestrator/variant-video";
import { testDb } from "../helpers/db";
import { startHarness, type Harness, type HarnessOptions } from "../helpers/harness";
import { createFakeFfmpeg, type FakeFfmpeg } from "../fakes/ffmpeg";
import {
  FAKE_HIGGSFIELD,
  startFakeHiggsfield,
  type HiggsfieldInput,
  type FakeHiggsfield,
  type FakeHiggsfieldRequest,
} from "../fakes/higgsfield";
import { apiFor, approvePost, jobsOf, tickAt, waitForJobs } from "./phase4.fixtures";
import {
  NOW,
  PLATFORMS,
  currentMasters,
  expectNativeFrames,
  getPost,
  seedThreePlatformPlan,
  waitForStatus,
  type PlannedPostSpec,
  type SeededThreePlatformPlan,
} from "./phase5.fixtures";

/*
 * Phase 5 exit check (d), "the provider swap is one file" (DESIGN "Phase 5", §F): the whole
 * default pipeline (strategy → write → direct → adapt → qa) with VISUAL_PROVIDER=higgsfield, the
 * real HiggsfieldProvider against the fake Higgsfield server (test/fakes/higgsfield.ts), nothing
 * else changed:
 *   - every master is rendered by Higgsfield with the model input its shot asks for (prompt with
 *     the brand's keywords, negative prompt, 9:16, seed, a clip's whole seconds on the video
 *     model), downloaded from Higgsfield's CDN into our Storage and reviewed;
 *   - the Adapter cuts every platform's native variant from those masters, a reel's video is the
 *     Higgsfield clip (NoopAssembler), and the dry run publishes each post to all three platforms;
 *   - a render Higgsfield refuses (nsfw) is REJECTED and escalated, and a retry regenerates it as
 *     the next take, which the variants are then cut from;
 *   - a rate-limited submit and a failing status poll are retried by the media queue;
 *   - with FFMPEG_PATH set (a stand-in ffmpeg, test/fakes/ffmpeg.ts), each reel variant's video is
 *     joined from the Higgsfield clips as our Storage holds them.
 */

let higgsfield: FakeHiggsfield;
let harness: Harness | undefined;

beforeAll(async () => {
  higgsfield = await startFakeHiggsfield();
});

afterAll(async () => {
  await higgsfield.close();
});

beforeEach(() => {
  higgsfield.reset();
});

afterEach(async () => {
  await harness?.stop();
  harness = undefined;
});

/** Style keywords: the mock Visual Director writes the first six into its prompts. */
const KEYWORDS = ["cinematic", "intimate", "considered", "brass", "steam", "linen", "terrazzo"];
const AVOID = ["plastic cups"];

async function start(options: Pick<HarnessOptions, "ffmpegPath" | "env"> = {}): Promise<Harness> {
  harness = await startHarness({
    clock: new FakeClock(NOW),
    higgsfieldBaseUrl: higgsfield.url,
    ...options,
  });
  return harness;
}

/** A campaign for all three platforms whose client has style keywords, approved to run. */
async function runPlan(h: Harness, specs: readonly PlannedPostSpec[]) {
  const seeded = await seedThreePlatformPlan(h, specs);
  const visualStyle = VisualStyleTokens.parse({ keywords: KEYWORDS, avoid: AVOID });
  await testDb().client.update({ where: { id: seeded.client.id }, data: { visualStyle } });
  await apiFor(h, seeded.cookie)("POST", `/v1/task-graphs/${seeded.graphId}/approve`, {});
  const posts = await testDb().post.findMany({
    where: { campaignId: seeded.campaignId },
    orderBy: { ref: "asc" },
  });
  return { seeded, posts };
}

/** The fake's request for a take (Asset.providerJobId). */
function requestOf(take: Asset): FakeHiggsfieldRequest {
  const request = higgsfield.requests().find((candidate) => candidate.id === take.providerJobId);
  expect(request, `the Higgsfield request of ${take.id}`).toBeDefined();
  return request!;
}

/** Mean RGB of the top `fraction` of an image, resized to `size` first. */
async function topColour(
  image: Buffer,
  size: { width: number; height: number },
  fraction: number,
): Promise<number[]> {
  const height = Math.round(size.height * fraction);
  // stats() reads its input, so the region is cut out first.
  const region = await sharp(image)
    .resize(size.width, size.height, { fit: "fill" })
    .extract({ left: 0, top: 0, width: size.width, height })
    .png()
    .toBuffer();
  const stats = await sharp(region).stats();
  return stats.channels.slice(0, 3).map((channel) => channel.mean);
}

/**
 * The take was rendered by Higgsfield as its shot asked, and our Storage holds exactly the bytes
 * Higgsfield's CDN served (the clip, and its still as the poster).
 */
async function expectHiggsfieldTake(h: Harness, take: Asset): Promise<void> {
  const shot = AssetParams.parse(take.params).shot!;
  const video = take.kind === "VIDEO";
  expect(take).toMatchObject({
    status: "READY",
    provider: "higgsfield",
    providerModel: video ? FAKE_HIGGSFIELD.videoModel : FAKE_HIGGSFIELD.imageModel,
    mimeType: video ? "video/mp4" : "image/png",
    width: 1080,
    height: 1920,
  });
  expect(AssetReview.parse(take.review).verdict).toBe("accept");

  const request = requestOf(take);
  const missing = KEYWORDS.filter((word) => !take.prompt.toLowerCase().includes(word));
  expect(missing, "keywords the Visual Director left to the provider").toEqual(["terrazzo"]);
  const input: HiggsfieldInput = {
    prompt: `${take.prompt}${/[.!?]$/.test(take.prompt) ? " " : ". "}Style: terrazzo. ${NO_LETTERING}`,
    aspect_ratio: "9:16",
    // The Visual Director's negative prompt, then Enmo's terms for the generated look.
    negative_prompt: [take.negativePrompt, ...AI_LOOK_NEGATIVE_TERMS].filter(Boolean).join(", "),
    // The shot's seed as Higgsfield takes it (packages/providers/test covers the values).
    ...(shot.seed === null ? {} : { seed: higgsfieldSeed(shot.seed) }),
    ...(video ? { duration: Math.ceil(shot.durationSec!) } : {}),
  };
  expect(request.input).toEqual(input);
  expect(take.negativePrompt).toContain("plastic cups");

  // A clip first, then its still; a still alone.
  const main = request.outputs[0]!;
  const still = video ? request.outputs[1]! : null;
  expect((await h.deps.storage.get(take.storageKey!))?.body.equals(higgsfield.file(main)!)).toBe(
    true,
  );
  if (still) {
    const poster = takeParams(take).posterStorageKey!;
    expect((await h.deps.storage.get(poster))?.body.equals(higgsfield.file(still)!)).toBe(true);
    expect(take.posterUrl).toBe(h.deps.storage.publicUrl(poster));
  }
}

/** The still a take's frames are cut from: the image itself, or a clip's poster. */
async function stillOf(h: Harness, take: Asset): Promise<Buffer> {
  const key = takeParams(take).posterStorageKey ?? take.storageKey!;
  return (await h.deps.storage.get(key))!.body;
}

/**
 * Every variant of the post is its platform's native format, cut from the post's Higgsfield
 * masters; a 9:16 frame shows its master's own pixels above the overlay.
 */
async function expectVariantsFromMasters(
  h: Harness,
  seeded: SeededThreePlatformPlan,
  postId: string,
  ffmpeg: FakeFfmpeg | null = null,
): Promise<PostDto> {
  const post = await testDb().post.findUniqueOrThrow({ where: { id: postId } });
  const masters = await currentMasters(postId);
  const dto = await getPost(h, seeded, postId);
  const platforms = post.platforms.filter((platform) => variantFormat(post.type, platform));
  expect(dto.variants.map((variant) => variant.platform)).toEqual(platforms);
  for (const variant of dto.variants) {
    expect(variant.format).toBe(variantFormat(post.type, variant.platform));
    await expectNativeFrames(h, post, variant, masters);
    for (const frame of variant.frames) {
      const master = masters.find((take) => take.id === frame.sourceAssetId)!;
      expect(master.provider).toBe("higgsfield");
      if (variant.format !== "VERTICAL_9_16") continue;
      const size = FORMAT_PIXELS.VERTICAL_9_16;
      const served = await fetch(`${h.url}${new URL(frame.url!).pathname}`);
      const cut = await topColour(Buffer.from(await served.arrayBuffer()), size, 0.1);
      const source = await topColour(await stillOf(h, master), size, 0.1);
      cut.forEach((channel, i) => expect(Math.abs(channel - source[i]!)).toBeLessThan(6));
    }
    if (post.type === "REEL" && ffmpeg) {
      // The FfmpegAssembler: the scenes' Higgsfield clips joined, the overlays burned in.
      const key = variantVideoKey(post.clientId, variant.id, 1);
      expect(variant.video).toMatchObject({
        assembler: "ffmpeg",
        url: h.deps.storage.publicUrl(key),
        overlaysBurned: true,
      });
      const video = await fetch(`${h.url}${new URL(variant.video!.url!).pathname}`);
      expect(video.headers.get("content-type")).toBe("video/mp4");
      expect(Buffer.from(await video.arrayBuffer()).equals(ffmpeg.videoBytes)).toBe(true);
    } else if (post.type === "REEL") {
      // The NoopAssembler: the first scene's Higgsfield clip, its still as the poster.
      const first = masters.find((take) => take.id === variant.frames[0]!.sourceAssetId)!;
      expect(variant.video).toMatchObject({
        assembler: "noop",
        url: first.url,
        posterUrl: first.posterUrl,
        overlaysBurned: false,
      });
      const clip = await fetch(`${h.url}${new URL(variant.video!.url!).pathname}`);
      expect(clip.headers.get("content-type")).toBe("video/mp4");
      expect(
        Buffer.from(await clip.arrayBuffer()).equals(
          higgsfield.file(requestOf(first).outputs[0]!)!,
        ),
      ).toBe(true);
    } else {
      expect(variant.video).toBeNull();
    }
  }
  const round = await testDb().approvalRequest.findFirstOrThrow({
    where: { postId, status: "PENDING" },
  });
  expect(round.contentHash).toBe(await currentContentHash(testDb(), postId));
  return dto;
}

describe("phase5 on Higgsfield: VISUAL_PROVIDER=higgsfield against the fake server", () => {
  it("(d) renders every master on Higgsfield, cuts the three platforms' variants from them and publishes", async () => {
    const h = await start();
    expect(h.deps.config.PIPELINE_ACTIONS).toEqual(DEFAULT_PIPELINE_ACTIONS);
    // The swap is the env alone: createVisualProvider built the Higgsfield provider.
    expect(h.deps.visual).toBeInstanceOf(HiggsfieldProvider);
    expect(h.deps.visual.capabilities()).toEqual({ image: true, video: true, maxVideoSec: 10 });
    expect(h.deps.videoAssembler).toBeInstanceOf(NoopAssembler);

    const { seeded, posts } = await runPlan(h, [{ type: "REEL" }, { type: "CAROUSEL" }]);
    const capabilities = CapabilitiesResponse.parse(
      await apiFor(h, seeded.cookie)("GET", "/v1/capabilities"),
    );
    expect(capabilities.visual.provider).toBe("higgsfield");
    expect(capabilities.integrations.higgsfield).toBe(true);
    for (const post of posts) await waitForStatus(h, post.id, "PENDING_APPROVAL");

    // Every take of the campaign came from Higgsfield, one request each.
    const takes = await testDb().asset.findMany({ where: { role: "SHOT" } });
    expect(takes.length).toBeGreaterThan(posts.length);
    expect(new Set(takes.map((take) => take.providerJobId)).size).toBe(takes.length);
    expect(higgsfield.requests()).toHaveLength(takes.length);
    // Never more pending at Higgsfield than HIGGSFIELD_MAX_IN_FLIGHT (2 by default).
    expect(higgsfield.maxPending()).toBeLessThanOrEqual(2);
    for (const take of takes) await expectHiggsfieldTake(h, take);
    const reel = posts.find((post) => post.type === "REEL")!;
    expect((await currentMasters(reel.id)).every((take) => take.kind === "VIDEO")).toBe(true);
    // Every API call was authenticated with the fake's key; the CDN needs none.
    for (const call of higgsfield.calls.filter((c) => !c.path.startsWith("/cdn/"))) {
      expect(call.headers.authorization).toBe(
        `Key ${FAKE_HIGGSFIELD.keyId}:${FAKE_HIGGSFIELD.keySecret}`,
      );
    }
    expect(higgsfield.sequence().filter((call) => call.startsWith("POST /requests/"))).toEqual([]);

    for (const post of posts) await expectVariantsFromMasters(h, seeded, post.id);

    // The dry run publishes both posts on every platform, each variant with its own media.
    for (const post of posts) await approvePost(h, seeded, post.id);
    for (const post of posts) await waitForStatus(h, post.id, "SCHEDULED");
    const byPost = await Promise.all(posts.map((post) => jobsOf(post.id)));
    const slots = byPost
      .flatMap((jobs) => Object.values(jobs).map((job) => job.scheduledFor))
      .sort((a, b) => a.getTime() - b.getTime());
    expect(slots).toHaveLength(posts.length * PLATFORMS.length);
    // Each slot comes round in turn; tick.publish sends what is due.
    for (const slot of slots) await tickAt(h, slot.toISOString());
    for (const post of posts) {
      await waitForJobs(h, post.id, "PUBLISHED", PLATFORMS);
      await waitForStatus(h, post.id, "LIVE");
      const published = await jobsOf(post.id);
      expect(PLATFORMS.map((platform) => published[platform]!.liveUrl)).toEqual(
        PLATFORMS.map(
          (platform) =>
            `https://dryrun.enmo.marketing/${platform.toLowerCase()}/${published[platform]!.variantId}`,
        ),
      );
    }
  }, 180_000);

  it("holds renders back while HIGGSFIELD_MAX_IN_FLIGHT are pending, and still renders every shot", async () => {
    const h = await start({ env: { HIGGSFIELD_MAX_IN_FLIGHT: "1" } });
    const { posts } = await runPlan(h, [{ type: "CAROUSEL" }]);
    for (const post of posts) await waitForStatus(h, post.id, "PENDING_APPROVAL");

    const takes = await testDb().asset.findMany({ where: { role: "SHOT" } });
    // A carousel has a shot per slide, so without the limit they are all submitted together.
    expect(takes.length).toBeGreaterThan(1);
    expect(takes.filter((take) => take.status !== "READY")).toEqual([]);
    expect(higgsfield.requests()).toHaveLength(takes.length);
    expect(higgsfield.maxPending()).toBe(1);
  });

  it("(d) a render Higgsfield refuses as nsfw is REJECTED, and a retry regenerates it for the variants", async () => {
    const h = await start();
    higgsfield.settleNext("nsfw");
    const { seeded, posts } = await runPlan(h, [{ type: "STATIC" }]);
    const [post] = posts;
    const db = testDb();

    const escalated = await h.waitFor(async () => {
      const task = await db.agentTask.findFirst({ where: { postId: post!.id, action: "direct" } });
      return task?.status === "ESCALATED" ? task : null;
    }, 45_000);
    expect(escalated.error).toContain(
      "refused by the higgsfield provider (Higgsfield's content filter rejected the render (nsfw))",
    );
    const [refused] = await db.asset.findMany({ where: { postId: post!.id, role: "SHOT" } });
    expect(refused).toMatchObject({ status: "REJECTED", provider: "higgsfield", url: null });
    expect(higgsfield.requests().map((request) => request.state)).toEqual(["nsfw"]);
    // Nothing was downloaded, and nothing was cut for the platforms.
    expect(higgsfield.sequence().some((call) => call.startsWith("GET /cdn/"))).toBe(false);
    expect(await db.asset.count({ where: { role: "VARIANT_FRAME" } })).toBe(0);

    // The team retries: the Visual Director re-plans the shot and Higgsfield renders take 2.
    await apiFor(h, seeded.cookie)<AgentTaskDto>(
      "POST",
      `/v1/agent-tasks/${escalated.id}/resolve`,
      { action: "retry" },
    );
    await waitForStatus(h, post!.id, "PENDING_APPROVAL");
    const takes = await db.asset.findMany({
      where: { postId: post!.id, role: "SHOT" },
      orderBy: { version: "asc" },
    });
    expect(takes.map((take) => [take.version, take.status, take.isCurrent])).toEqual([
      [1, "REJECTED", false],
      [2, "READY", true],
    ]);
    expect(takes[1]!.parentAssetId).toBe(takes[0]!.id);
    expect(higgsfield.requests().map((request) => request.state)).toEqual(["nsfw", "completed"]);
    await expectHiggsfieldTake(h, takes[1]!);

    const dto = await expectVariantsFromMasters(h, seeded, post!.id);
    expect(dto.variants.map((variant) => variant.platform)).toEqual([...PLATFORMS]);
    for (const variant of dto.variants) {
      expect(variant.frames.map((frame) => frame.sourceAssetId)).toEqual([takes[1]!.id]);
    }
  }, 120_000);

  it("(d) retries a rate-limited submit and a failing status poll through the media queue", async () => {
    const h = await start();
    higgsfield.failNext({ match: /^POST \/higgsfield-ai\//, status: 429, detail: "Rate limited" });
    higgsfield.failNext({ match: /^GET \/requests\/.+\/status$/, status: 500, detail: "Oops" });
    const { seeded, posts } = await runPlan(h, [{ type: "STATIC", platforms: ["INSTAGRAM"] }]);
    const [post] = posts;
    await waitForStatus(h, post!.id, "PENDING_APPROVAL");

    const [take] = await currentMasters(post!.id);
    await expectHiggsfieldTake(h, take!);
    const sequence = higgsfield.sequence();
    const submits = sequence.filter((call) => call === `POST /${FAKE_HIGGSFIELD.imageModel}`);
    // The first submit was refused (429) and retried; one request was taken.
    expect(submits).toHaveLength(2);
    expect(higgsfield.requests()).toHaveLength(1);
    expect(higgsfield.controls.failures).toEqual([]);
    const dto = await expectVariantsFromMasters(h, seeded, post!.id);
    expect(dto.variants.map((variant) => [variant.platform, variant.format])).toEqual([
      ["INSTAGRAM", "PORTRAIT_4_5"],
    ]);
  }, 120_000);

  it("(d) fails a take Higgsfield refuses for good (bad key) at once, without the media queue's retries", async () => {
    const h = await start();
    higgsfield.failNext({
      match: /^POST \/higgsfield-ai\//,
      status: 401,
      detail: "Invalid credentials",
    });
    const { posts } = await runPlan(h, [{ type: "STATIC", platforms: ["INSTAGRAM"] }]);
    const [post] = posts;
    const task = await h.waitFor(async () => {
      const direct = await testDb().agentTask.findFirst({
        where: { postId: post!.id, action: "direct" },
      });
      return direct?.status === "FAILED" ? direct : null;
    }, 30_000);
    expect(task.error).toContain("Invalid credentials");
    const [take] = await testDb().asset.findMany({ where: { postId: post!.id, role: "SHOT" } });
    expect(take).toMatchObject({ status: "FAILED", providerJobId: null });
    // One submit, refused, and never sent again: a 401 is no better on the next attempt.
    expect(
      higgsfield.sequence().filter((call) => call === `POST /${FAKE_HIGGSFIELD.imageModel}`),
    ).toHaveLength(1);
    expect(higgsfield.requests()).toEqual([]);
  }, 60_000);

  it("(d) with FFMPEG_PATH set, joins a reel's Higgsfield clips into each platform's video", async () => {
    const ffmpeg = await createFakeFfmpeg();
    try {
      const h = await start({ ffmpegPath: ffmpeg.path });
      const { seeded, posts } = await runPlan(h, [
        { type: "REEL", platforms: ["INSTAGRAM", "TIKTOK"] },
      ]);
      const [post] = posts;
      await waitForStatus(h, post!.id, "PENDING_APPROVAL");
      const dto = await expectVariantsFromMasters(h, seeded, post!.id, ffmpeg);

      // Each assembly read the scenes' clips from our Storage: Higgsfield's CDN bytes, in order.
      const masters = await currentMasters(post!.id);
      const assemblies = (await ffmpeg.runs()).filter((run) =>
        run.args.includes("-filter_complex"),
      );
      expect(assemblies).toHaveLength(dto.variants.length);
      for (const run of assemblies) {
        const frames = dto.variants[0]!.frames;
        for (const [i, frame] of frames.entries()) {
          const master = masters.find((take) => take.id === frame.sourceAssetId)!;
          const clip = run.files.get(`clip-${String(i).padStart(2, "0")}.mp4`);
          expect(clip?.equals(higgsfield.file(requestOf(master).outputs[0]!)!)).toBe(true);
        }
      }
    } finally {
      await harness?.stop();
      harness = undefined;
      await ffmpeg.remove();
    }
  }, 120_000);
});
