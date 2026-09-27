import type { Asset } from "@enmo/db";
import { overlaySafeArea, renderVariantFrame, type PublishPayload } from "@enmo/providers";
import {
  AdapterInput,
  FORMAT_PIXELS,
  ManagerQaInput,
  PostVariantOverlay,
  variantFormat,
  variantTextOf,
  CopywriterOutput,
  VisualStyleTokens,
  type AssetUpdatedPayload,
  type PixelSize,
  type PostDto,
  type PublishUpdatedPayload,
  type VariantFormat,
} from "@enmo/shared";
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_PIPELINE_ACTIONS } from "../../src/config";
import { FakeClock } from "../../src/lib/clock";
import { currentContentHash } from "../../src/orchestrator/approval-round";
import { takeParams } from "../../src/orchestrator/takes";
import { currentFramesOf } from "../../src/orchestrator/variant-frames";
import { loadPublishJob, payloadOf } from "../../src/publishing/context";
import { testDb } from "../helpers/db";
import { startHarness, type Harness } from "../helpers/harness";
import { apiFor, approvePost, eventsOfType, jobsOf, tickAt, waitForJobs } from "./phase4.fixtures";
import {
  currentMasters,
  expectedFrameCount,
  expectNativeFrames,
  frameRows,
  getPost,
  NOW,
  PLATFORMS,
  seedThreePlatformPlan,
  waitForStatus,
  type PlannedPostSpec,
} from "./phase5.fixtures";

/*
 * Phase 5 exit test "one brief → three platforms, in native formats" (DESIGN "Phase 5",
 * phase5.three-platforms), on the harness with MockLlm, MockProvider, LocalStorage, the
 * NoopAssembler and dry-run publishers, on the default pipeline (strategy, then write → direct →
 * adapt → qa per post):
 *   (a) every post of one brief for Instagram, Facebook and TikTok reaches approval with one
 *       variant per platform that takes its type, in that platform's native format (variantFormat):
 *       every frame a READY JPEG of exactly FORMAT_PIXELS[format] served from /files, cut from the
 *       post's own masters with the copy's words set on it, the variant's text from the copy, a
 *       video variant's video assembled from its scenes' masters; a frame with words on it differs
 *       from the plain crop of its master where the words sit, and only there; a story planned for
 *       TikTok too gets no TikTok variant (TikTok has no stories); Manager QA read the variants and
 *       the approval round covers the frames;
 *   (b) a carousel has one frame per slide on every platform, in slide order;
 *   (c) approving a post schedules it on all three platforms, and the dry-run publish gives three
 *       live URLs, each publishing that variant's own frames; a story goes out on Instagram and
 *       Facebook as each one's own 9:16 frame, and a reel on all three as its variant's video.
 */

let harness: Harness | undefined;

afterEach(async () => {
  await harness?.stop();
  harness = undefined;
});

async function start(): Promise<Harness> {
  harness = await startHarness({ clock: new FakeClock(NOW) });
  expect(harness.deps.config.PIPELINE_ACTIONS).toEqual(DEFAULT_PIPELINE_ACTIONS);
  return harness;
}

const POSTS: readonly PlannedPostSpec[] = [
  { type: "STATIC" },
  { type: "CAROUSEL" },
  { type: "REEL" },
  // Planned for all three platforms, but TikTok has no stories: it gets no TikTok variant.
  { type: "STORY" },
  { type: "TIKTOK", platforms: ["TIKTOK"] },
];

type FrameRow = Awaited<ReturnType<typeof frameRows>>[number];

/** A JPEG's pixels as 8-bit RGB. */
async function rgb(image: Buffer): Promise<Buffer> {
  return sharp(image).removeAlpha().toColourspace("srgb").raw().toBuffer();
}

/** The share of pixels in rows [top, bottom) whose colour differs by more than 48 in any channel. */
function changedShare(a: Buffer, b: Buffer, size: PixelSize, top: number, bottom: number): number {
  let changed = 0;
  for (let y = top; y < bottom; y += 1) {
    for (let x = 0; x < size.width; x += 1) {
      const i = (y * size.width + x) * 3;
      const delta = Math.max(
        Math.abs(a[i]! - b[i]!),
        Math.abs(a[i + 1]! - b[i + 1]!),
        Math.abs(a[i + 2]! - b[i + 2]!),
      );
      if (delta > 48) changed += 1;
    }
  }
  return changed / ((bottom - top) * size.width);
}

/**
 * The frame against the plain crop of its master (the same crop rendered without the overlay):
 * where the overlay's words sit (the band of the safe area its position puts them in) they differ,
 * and at the far edge, which neither the words nor their scrim reach, they are the same pixels.
 */
async function expectOverlayDrawn(
  h: Harness,
  frame: FrameRow,
  format: VariantFormat,
  master: Asset,
  style: VisualStyleTokens,
): Promise<void> {
  const overlay = frame.plan.overlay!;
  const size = FORMAT_PIXELS[format];
  const still = await h.deps.storage.get(takeParams(master).posterStorageKey ?? master.storageKey!);
  const stored = await h.deps.storage.get(frame.storageKey!);
  const plain = await renderVariantFrame({
    master: still!.body,
    crop: frame.plan.crop,
    overlay: null,
    target: size,
    fonts: style.typography,
    palette: style.palette,
    quality: h.deps.config.ADAPT_JPEG_QUALITY,
  });
  const [drawn, bare] = await Promise.all([rgb(stored!.body), rgb(plain)]);
  const safe = overlaySafeArea(size);
  const band = Math.round(size.height * 0.12);
  const middle = safe.top + Math.round(safe.height / 2);
  const [top, bottom] =
    overlay.position === "top"
      ? [safe.top, safe.top + band]
      : overlay.position === "bottom"
        ? [safe.top + safe.height - band, safe.top + safe.height]
        : [middle - band / 2, middle + band / 2];
  const label = `${frame.id} (${overlay.position}: "${overlay.text}")`;
  expect(changedShare(drawn, bare, size, top, bottom), label).toBeGreaterThan(0.01);
  if (overlay.position !== "center") {
    const edge = Math.round(size.height * 0.08);
    const [farTop, farBottom] =
      overlay.position === "top" ? [size.height - edge, size.height] : [0, edge];
    expect(changedShare(drawn, bare, size, farTop, farBottom), label).toBeLessThan(0.001);
  }
}

describe("phase5.three-platforms", () => {
  it("(a)(b) cuts every post of one brief into each platform's native format", async () => {
    const h = await start();
    const seeded = await seedThreePlatformPlan(h, POSTS);
    await apiFor(h, seeded.cookie)("POST", `/v1/task-graphs/${seeded.graphId}/approve`, {});
    const posts = await testDb().post.findMany({
      where: { campaignId: seeded.campaignId },
      orderBy: { ref: "asc" },
    });
    expect(posts.map((post) => post.type)).toEqual(POSTS.map((spec) => spec.type));
    for (const post of posts) await waitForStatus(h, post.id, "PENDING_APPROVAL");

    const db = testDb();
    const client = await db.client.findUniqueOrThrow({ where: { id: seeded.client.id } });
    const style = VisualStyleTokens.parse(client.visualStyle);
    let overlaid = 0;
    for (const row of posts) {
      const post = await db.post.findUniqueOrThrow({ where: { id: row.id } });
      const copy = CopywriterOutput.parse(post.copy);
      const dto = await getPost(h, seeded, post.id);
      const masters = await currentMasters(post.id);
      const platforms = post.platforms.filter((platform) => variantFormat(post.type, platform));
      expect(
        dto.variants.map((variant) => variant.platform),
        post.ref,
      ).toEqual(platforms);
      if (post.type === "STORY") {
        expect(post.platforms).toEqual([...PLATFORMS]);
        expect(platforms).toEqual(["INSTAGRAM", "FACEBOOK"]);
      }

      for (const variant of dto.variants) {
        // (a) the native format, and exactly its pixel size for every frame.
        expect(variant.format, `${post.ref} ${variant.platform}`).toBe(
          variantFormat(post.type, variant.platform),
        );
        expect({ caption: variant.caption, hashtags: variant.hashtags }).toEqual(
          variantTextOf(copy, variant.platform),
        );
        await expectNativeFrames(h, post, variant, masters);
        const rows = await frameRows(variant.id);
        expect(rows.every((frame) => frame.version === 1 && frame.provider === "sharp")).toBe(true);
        expect(rows.map((frame) => frame.parentAssetId)).toEqual(
          rows.map((frame) => frame.plan.sourceAssetId),
        );
        for (const frame of rows.filter((candidate) => candidate.plan.overlay !== null)) {
          const master = masters.find((take) => take.id === frame.plan.sourceAssetId)!;
          await expectOverlayDrawn(h, frame, variant.format, master, style);
          overlaid += 1;
        }

        if (post.type === "REEL" || post.type === "TIKTOK") {
          // The NoopAssembler: the first scene's clip, its overlays left for the preview to draw.
          const first = masters.find((take) => take.id === variant.frames[0]!.sourceAssetId)!;
          expect(variant.video, `${post.ref} ${variant.platform}`).toMatchObject({
            assembler: "noop",
            url: first.url,
            overlaysBurned: false,
          });
        } else {
          expect(variant.video).toBeNull();
        }
      }

      // (b) a carousel: one frame per slide on every platform.
      if (post.type === "CAROUSEL") {
        expect(copy.slides!.length).toBeGreaterThanOrEqual(3);
        for (const variant of dto.variants) {
          expect(variant.frames).toHaveLength(copy.slides!.length);
        }
      }

      // The adapt task finished once every frame (and video) was in; QA read the variants.
      const tasks = await db.agentTask.findMany({
        where: { postId: post.id },
        orderBy: { createdAt: "asc" },
      });
      expect(tasks.map((task) => [task.action, task.status])).toEqual([
        ["write", "SUCCEEDED"],
        ["direct", "SUCCEEDED"],
        ["adapt", "SUCCEEDED"],
        ["qa", "SUCCEEDED"],
      ]);
      const adaptInput = AdapterInput.parse(tasks[2]!.input);
      expect(adaptInput.targets).toEqual(
        platforms.map((platform) => ({
          platform,
          format: variantFormat(post.type, platform),
          frameCount: expectedFrameCount(post),
        })),
      );
      expect(adaptInput.masters.map((master) => master.assetId).sort()).toEqual(
        masters.map((take) => take.id).sort(),
      );
      expect(adaptInput.previousVariants).toBeNull();
      const qaInput = ManagerQaInput.parse(tasks[3]!.input);
      expect(qaInput.variants?.map((variant) => [variant.platform, variant.frameCount])).toEqual(
        dto.variants.map((variant) => [variant.platform, variant.frames.length]),
      );
      expect(qaInput.variants?.[0]?.overlays).toEqual(
        dto.variants[0]!.frames.map((frame) => frame.overlay?.text ?? null),
      );

      // The round the reviewers see covers exactly these frames.
      const round = await db.approvalRequest.findFirstOrThrow({
        where: { postId: post.id, status: "PENDING" },
      });
      expect(round.contentHash).toBe(await currentContentHash(db, post.id));
    }

    // The copy puts words on most frames: every one of them was checked above.
    expect(overlaid).toBeGreaterThanOrEqual(POSTS.length);

    // Every frame was announced as it went READY.
    const frames = await db.asset.findMany({ where: { role: "VARIANT_FRAME" } });
    const updates = await eventsOfType<AssetUpdatedPayload>("asset.updated");
    for (const frame of frames) {
      expect(
        updates.some((event) => event.assetId === frame.id && event.status === "READY"),
        frame.id,
      ).toBe(true);
    }
  });

  it("(c) publishes one approved post to all three platforms as a dry run: three live URLs", async () => {
    const h = await start();
    const seeded = await seedThreePlatformPlan(h, [{ type: "STATIC" }]);
    await apiFor(h, seeded.cookie)("POST", `/v1/task-graphs/${seeded.graphId}/approve`, {});
    const [post] = await testDb().post.findMany({ where: { campaignId: seeded.campaignId } });
    await waitForStatus(h, post!.id, "PENDING_APPROVAL");
    const adapted = await getPost(h, seeded, post!.id);

    const round = await approvePost(h, seeded, post!.id);
    await waitForStatus(h, post!.id, "SCHEDULED");
    const scheduled = await jobsOf(post!.id);
    expect(Object.keys(scheduled).sort()).toEqual([...PLATFORMS].sort());
    // publisher.schedule reused the Adapter's variants: the approval still covers them.
    const approved = await testDb().approvalRequest.findUniqueOrThrow({ where: { id: round.id } });
    expect(approved.contentHash).toBe(await currentContentHash(testDb(), post!.id));
    for (const variant of adapted.variants) {
      expect(scheduled[variant.platform]!.variantId).toBe(variant.id);
    }

    // Each slot comes round in turn; tick.publish sends that variant out.
    const slots = Object.values(scheduled).sort(
      (a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime(),
    );
    for (const job of slots) await tickAt(h, job.scheduledFor.toISOString());
    await waitForJobs(h, post!.id, "PUBLISHED", PLATFORMS);
    const live = await waitForStatus(h, post!.id, "LIVE");
    expect(live.liveAt).not.toBeNull();

    const published = await jobsOf(post!.id);
    const urls = PLATFORMS.map((platform) => published[platform]!.liveUrl);
    expect(urls).toEqual(
      PLATFORMS.map(
        (platform) =>
          `https://dryrun.enmo.marketing/${platform.toLowerCase()}/${published[platform]!.variantId}`,
      ),
    );
    expect(new Set(urls).size).toBe(3);

    // Each platform went out with its own native frame, not a rendition of the master.
    const final: PostDto = await getPost(h, seeded, post!.id);
    for (const variant of final.variants) {
      expect(variant.publishStatus).toBe("PUBLISHED");
      expect(variant.frames[0]).toMatchObject({
        width: FORMAT_PIXELS[variant.format].width,
        height: FORMAT_PIXELS[variant.format].height,
      });
    }
    const renditions = await h.deps.storage.exists(
      `${(await currentMasters(post!.id))[0]!.storageKey!.replace(/\.png$/, "")}-instagram-1080x1350.jpg`,
    );
    expect(renditions).toBe(false);
    const updates = await eventsOfType<PublishUpdatedPayload>("publish.updated");
    expect(
      PLATFORMS.every((platform) =>
        updates.some((update) => update.platform === platform && update.status === "PUBLISHED"),
      ),
    ).toBe(true);
  });

  it("(c) publishes a story and a reel on every platform that takes them, each from its own frames or video", async () => {
    const h = await start();
    const seeded = await seedThreePlatformPlan(h, [{ type: "STORY" }, { type: "REEL" }]);
    await apiFor(h, seeded.cookie)("POST", `/v1/task-graphs/${seeded.graphId}/approve`, {});
    const [story, reel] = await testDb().post.findMany({
      where: { campaignId: seeded.campaignId },
      orderBy: { ref: "asc" },
    });
    for (const post of [story!, reel!]) await waitForStatus(h, post.id, "PENDING_APPROVAL");
    for (const post of [story!, reel!]) await approvePost(h, seeded, post.id);
    for (const post of [story!, reel!]) await waitForStatus(h, post.id, "SCHEDULED");

    // TikTok has no stories: the story is scheduled on Instagram and Facebook only.
    const storyPlatforms = ["INSTAGRAM", "FACEBOOK"] as const;
    expect(Object.keys(await jobsOf(story!.id)).sort()).toEqual([...storyPlatforms].sort());
    expect(Object.keys(await jobsOf(reel!.id)).sort()).toEqual([...PLATFORMS].sort());
    const slots = [
      ...Object.values(await jobsOf(story!.id)),
      ...Object.values(await jobsOf(reel!.id)),
    ].sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime());
    for (const job of slots) await tickAt(h, job.scheduledFor.toISOString());
    const storyJobs = await waitForJobs(h, story!.id, "PUBLISHED", storyPlatforms);
    const reelJobs = await waitForJobs(h, reel!.id, "PUBLISHED", PLATFORMS);
    await waitForStatus(h, story!.id, "LIVE");
    await waitForStatus(h, reel!.id, "LIVE");

    // Five variants, five live URLs.
    const jobs = [...Object.values(storyJobs), ...Object.values(reelJobs)];
    for (const job of jobs) {
      expect(job.liveUrl).toBe(
        `https://dryrun.enmo.marketing/${job.platform.toLowerCase()}/${job.variantId}`,
      );
    }
    expect(new Set(jobs.map((job) => job.liveUrl)).size).toBe(5);

    // The story went out as each platform's own 9:16 frame, a JPEG at the native size.
    const base = `${h.deps.config.PUBLIC_ASSET_BASE_URL.replace(/\/+$/, "")}/`;
    for (const platform of storyPlatforms) {
      const job = storyJobs[platform]!;
      const [frame, ...more] = await currentFramesOf(testDb(), job.variantId);
      expect(more).toEqual([]);
      const payload = await payloadOfJob(h, job.id);
      expect(payload.media).toEqual([
        {
          kind: "IMAGE",
          url: new URL(frame!.url!, base).toString(),
          width: FORMAT_PIXELS.VERTICAL_9_16.width,
          height: FORMAT_PIXELS.VERTICAL_9_16.height,
          mimeType: "image/jpeg",
        },
      ]);
      expect([frame!.width, frame!.height, frame!.mimeType]).toEqual([1080, 1920, "image/jpeg"]);
    }
    // The reel went out as its variant's video (the first scene's take, as rendered); a
    // MockProvider take is its own poster, so no separate cover goes with it.
    for (const platform of PLATFORMS) {
      const job = reelJobs[platform]!;
      const variant = await testDb().postVariant.findUniqueOrThrow({
        where: { id: job.variantId },
      });
      const video = PostVariantOverlay.parse(variant.overlay).video!;
      const payload = await payloadOfJob(h, job.id);
      expect(payload.media).toEqual([
        expect.objectContaining({
          kind: "VIDEO",
          url: new URL(video.url!, base).toString(),
          durationSec: video.durationSec,
        }),
      ]);
      expect(video.durationSec).toBeGreaterThanOrEqual(3);
      expect(video.posterUrl).toBe(video.url);
      expect(payload.coverUrl).toBeUndefined();
    }
  });
});

/** What the job's variant publishes, as the publish service builds it. */
async function payloadOfJob(h: Harness, jobId: string): Promise<PublishPayload> {
  const job = await loadPublishJob(testDb(), jobId);
  const prepared = payloadOf(h.deps, job!);
  expect(prepared.ok, JSON.stringify(prepared)).toBe(true);
  return (prepared as Extract<typeof prepared, { ok: true }>).payload;
}
