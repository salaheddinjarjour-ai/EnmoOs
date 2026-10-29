import { FfmpegAssembler, VideoAssemblyError } from "@enmo/providers";
import {
  CapabilitiesResponse,
  CopywriterOutput,
  PostVariantOverlay,
  VariantFrameParams,
  type Platform,
} from "@enmo/shared";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../src/lib/clock";
import { currentContentHash } from "../../src/orchestrator/approval-round";
import { assembleVariantVideo, variantVideoKey } from "../../src/orchestrator/variant-video";
import { testDb } from "../helpers/db";
import { startHarness, type Harness } from "../helpers/harness";
import { createFakeFfmpeg, type FakeFfmpeg, type FakeFfmpegRun } from "../fakes/ffmpeg";
import { apiFor } from "./phase4.fixtures";
import { NOW, getPost, seedThreePlatformPlan, waitForStatus } from "./phase5.fixtures";

/*
 * video.assemble with FFMPEG_PATH set (DESIGN §F "Adapter formats", orchestrator/variant-video.ts):
 * the real FfmpegAssembler, spawning a stand-in ffmpeg (test/fakes/ffmpeg.ts), joins each video
 * variant's scene clips (the frames' masters, in scene order, held for the copy's scene lengths)
 * with the frames' overlays burned in, and the variant keeps the video and its JPEG poster
 * (PostVariantOverlay.video) before the adapt task completes. An ffmpeg that fails hands the task
 * to people, and a retry assembles the re-cut frames; the last attempt of a job that keeps dying
 * gives up; a late or repeated job changes nothing.
 */

let ffmpeg: FakeFfmpeg;
let harness: Harness | undefined;

beforeEach(async () => {
  ffmpeg = await createFakeFfmpeg();
});

afterEach(async () => {
  await harness?.stop();
  harness = undefined;
  await ffmpeg.remove();
});

async function start(): Promise<Harness> {
  harness = await startHarness({ clock: new FakeClock(NOW), ffmpegPath: ffmpeg.path });
  expect(harness.deps.videoAssembler).toBeInstanceOf(FfmpegAssembler);
  return harness;
}

async function runReel(h: Harness, platforms?: readonly Platform[]) {
  const seeded = await seedThreePlatformPlan(h, [{ type: "REEL", platforms }]);
  await apiFor(h, seeded.cookie)("POST", `/v1/task-graphs/${seeded.graphId}/approve`, {});
  const post = await testDb().post.findFirstOrThrow({ where: { campaignId: seeded.campaignId } });
  return { seeded, post };
}

const isAssembly = (run: FakeFfmpegRun) => run.args.includes("-filter_complex");
const isPoster = (run: FakeFfmpegRun) => run.args.includes("-frames:v");

function adaptTask(postId: string) {
  return testDb().agentTask.findFirstOrThrow({
    where: { postId, action: "adapt" },
    orderBy: { createdAt: "desc" },
  });
}

describe("video variants with FFMPEG_PATH", () => {
  it("joins each video variant's scene clips with ffmpeg, overlays burned in, and keeps it with its poster", async () => {
    const h = await start();
    const { seeded, post } = await runReel(h);
    const capabilities = CapabilitiesResponse.parse(
      await apiFor(h, seeded.cookie)("GET", "/v1/capabilities"),
    );
    expect(capabilities.videoAssembly).toBe("ffmpeg");
    await waitForStatus(h, post.id, "PENDING_APPROVAL");
    expect((await adaptTask(post.id)).status).toBe("SUCCEEDED");

    const copy = CopywriterOutput.parse(
      (await testDb().post.findUniqueOrThrow({ where: { id: post.id } })).copy,
    );
    const scenes = copy.script!.scenes;
    const length = Math.round(scenes.reduce((sum, scene) => sum + scene.durationSec, 0) * 1000);
    const runs = await ffmpeg.runs();
    // One assembly and one poster per video variant: Instagram, Facebook and TikTok reels.
    expect(runs.filter(isAssembly)).toHaveLength(3);
    expect(runs.filter(isPoster)).toHaveLength(3);
    expect(runs.every((run) => isAssembly(run) || isPoster(run))).toBe(true);

    const variants = await testDb().postVariant.findMany({
      where: { postId: post.id },
      include: {
        frames: {
          where: { role: "VARIANT_FRAME", isCurrent: true },
          orderBy: { position: "asc" },
        },
      },
    });
    expect(variants).toHaveLength(3);
    const dto = await getPost(h, seeded, post.id);
    for (const variant of variants) {
      const key = variantVideoKey(post.clientId, variant.id, 1);
      const video = PostVariantOverlay.parse(variant.overlay).video!;
      expect(video).toEqual({
        assembler: "ffmpeg",
        storageKey: key,
        url: h.deps.storage.publicUrl(key),
        posterKey: key.replace(/\.mp4$/, "-poster.jpg"),
        posterUrl: h.deps.storage.publicUrl(key.replace(/\.mp4$/, "-poster.jpg")),
        durationSec: length / 1000,
        overlaysBurned: true,
        clipAssetIds: variant.frames.map((frame) => frame.parentAssetId),
        // Each clip held for its scene: the script's timings, which a retime makes stale.
        clipDurationsSec: scenes.map((scene) => scene.durationSec),
      });
      expect(dto.variants.find((v) => v.id === variant.id)!.video).toEqual({
        url: video.url,
        posterUrl: video.posterUrl,
        assembler: "ffmpeg",
        durationSec: video.durationSec,
        overlaysBurned: true,
      });
      expect((await h.deps.storage.get(key))?.body.equals(ffmpeg.videoBytes)).toBe(true);
      const poster = await h.deps.storage.get(video.posterKey!);
      const meta = await sharp(poster!.body).metadata();
      expect([poster!.contentType, meta.format, meta.width, meta.height]).toEqual([
        "image/jpeg",
        "jpeg",
        1080,
        1920,
      ]);
    }

    // Every assembly read the scenes' masters from Storage in scene order, each for its scene's
    // length, and laid each frame's overlay on as lines set beforehand as PNGs.
    const [variant] = variants;
    const masters = await testDb().asset.findMany({
      where: { id: { in: variant!.frames.map((frame) => frame.parentAssetId!) } },
    });
    const overlays = variant!.frames.flatMap((frame) => {
      const text = VariantFrameParams.parse(frame.params).overlay?.text;
      return text ? [text] : [];
    });
    expect(overlays.length).toBeGreaterThan(0);
    for (const run of runs.filter(isAssembly)) {
      const inputs = run.args.flatMap((arg, i) => (run.args[i - 1] === "-i" ? [arg] : []));
      const lines = inputs.slice(variant!.frames.length + 1);
      expect(inputs).toEqual([
        ...variant!.frames.map((_, i) => `clip-${String(i).padStart(2, "0")}.png`),
        "anullsrc=channel_layout=stereo:sample_rate=48000",
        ...lines,
      ]);
      for (const [i, frame] of variant!.frames.entries()) {
        const master = masters.find((take) => take.id === frame.parentAssetId)!;
        const stored = await h.deps.storage.get(master.storageKey!);
        expect(run.files.get(`clip-${String(i).padStart(2, "0")}.png`)?.equals(stored!.body)).toBe(
          true,
        );
      }
      const lengths = run.args.flatMap((arg, i) =>
        arg === "-t" && run.args[i + 2] === "-i" && run.args[i + 3]?.startsWith("clip-")
          ? [Number(run.args[i + 1])]
          : [],
      );
      expect(lengths).toEqual(scenes.map((scene) => Math.round(scene.durationSec * 1000) / 1000));
      // One or more line PNGs per overlay (text-<overlay>-<line>.png), each laid on by the graph.
      expect(new Set(lines.map((name) => /^text-(\d\d)-\d+\.png$/.exec(name)?.[1]))).toEqual(
        new Set(overlays.map((_, i) => String(i).padStart(2, "0"))),
      );
      for (const name of lines) {
        const meta = await sharp(run.files.get(name)).metadata();
        expect([meta.format, meta.hasAlpha]).toEqual(["png", true]);
      }
      const graph = run.args[run.args.indexOf("-filter_complex") + 1]!;
      expect(graph.match(/\]overlay=/g)).toHaveLength(lines.length);
      expect(graph).not.toContain("drawtext");
      expect(graph).toContain(`concat=n=${scenes.length}:v=1:a=0`);
      expect(run.args).toEqual(expect.arrayContaining(["libx264", "high", "+faststart", "aac"]));
    }

    // The round covers the videos; a repeated or late job changes nothing and runs nothing.
    const round = await testDb().approvalRequest.findFirstOrThrow({
      where: { postId: post.id, status: "PENDING" },
    });
    expect(round.contentHash).toBe(await currentContentHash(testDb(), post.id));
    const before = await testDb().postVariant.findMany({ orderBy: { id: "asc" } });
    for (const { id } of variants) {
      await assembleVariantVideo(h.deps, { variantId: id, version: 1 }, { isLast: false });
      await assembleVariantVideo(h.deps, { variantId: id, version: 2 }, { isLast: true });
    }
    expect(await ffmpeg.runs()).toHaveLength(runs.length);
    expect(await testDb().postVariant.findMany({ orderBy: { id: "asc" } })).toEqual(before);
    expect((await testDb().post.findUniqueOrThrow({ where: { id: post.id } })).status).toBe(
      "PENDING_APPROVAL",
    );
  }, 120_000);

  it("cuts and assembles the video again when a copy edit retimes the scenes, words unchanged", async () => {
    const h = await start();
    const { seeded, post } = await runReel(h, ["INSTAGRAM"]);
    await waitForStatus(h, post.id, "PENDING_APPROVAL");
    const copy = CopywriterOutput.parse(
      (await testDb().post.findUniqueOrThrow({ where: { id: post.id } })).copy,
    );
    const script = copy.script!;
    // Half a second moves from scene 1 to scene 0: the same words, the same total length.
    const retimed: CopywriterOutput = {
      ...copy,
      script: {
        ...script,
        scenes: script.scenes.map((scene, index) =>
          index === 0
            ? { ...scene, durationSec: scene.durationSec + 0.5 }
            : index === 1
              ? { ...scene, startSec: scene.startSec + 0.5, durationSec: scene.durationSec - 0.5 }
              : scene,
        ),
      },
    };
    const assembled = (await ffmpeg.runs()).filter(isAssembly).length;
    await apiFor(h, seeded.cookie)("PATCH", `/v1/posts/${post.id}/copy`, { copy: retimed });

    // The video's clips are held for the scenes' lengths, so the edit goes back through the
    // Adapter (and QA) like an edit of the frames' words, and the video is assembled again.
    await h.waitFor(async () => {
      const row = await testDb().post.findUniqueOrThrow({ where: { id: post.id } });
      return row.status === "PENDING_APPROVAL" && row.revision === 1 ? row : null;
    }, 45_000);
    const revision = await testDb().agentTask.findMany({
      where: { postId: post.id, revision: 1 },
      orderBy: { createdAt: "asc" },
    });
    expect(revision.map((task) => [task.action, task.status])).toEqual([
      ["adapt", "SUCCEEDED"],
      ["qa", "SUCCEEDED"],
    ]);
    const [variant] = await testDb().postVariant.findMany({
      where: { postId: post.id },
      include: {
        frames: { where: { role: "VARIANT_FRAME", isCurrent: true }, orderBy: { position: "asc" } },
      },
    });
    expect(variant!.frames.every((frame) => frame.version === 2)).toBe(true);
    const seconds = retimed.script!.scenes.map((scene) => scene.durationSec);
    expect(PostVariantOverlay.parse(variant!.overlay).video).toMatchObject({
      assembler: "ffmpeg",
      storageKey: variantVideoKey(post.clientId, variant!.id, 2),
      clipDurationsSec: seconds,
    });
    const runs = (await ffmpeg.runs()).filter(isAssembly);
    expect(runs).toHaveLength(assembled + 1);
    const last = runs.at(-1)!;
    const lengths = last.args.flatMap((arg, i) =>
      arg === "-t" && last.args[i + 2] === "-i" && last.args[i + 3]?.startsWith("clip-")
        ? [Number(last.args[i + 1])]
        : [],
    );
    expect(lengths).toEqual(seconds.map((value) => Math.round(value * 1000) / 1000));
    const round = await testDb().approvalRequest.findFirstOrThrow({
      where: { postId: post.id, status: "PENDING" },
    });
    expect(round.contentHash).toBe(await currentContentHash(testDb(), post.id));
  }, 120_000);

  it("hands the adapt task to people when ffmpeg fails, and a retry assembles the re-cut frames", async () => {
    const h = await start();
    await ffmpeg.failWith("clip-00.png: Invalid data found when processing input\n");
    const { seeded, post } = await runReel(h, ["INSTAGRAM"]);
    const escalated = await h.waitFor(async () => {
      const task = await adaptTask(post.id);
      return task.status === "ESCALATED" ? task : null;
    }, 45_000);
    expect(escalated.error).toBe(
      "Adapter (adapt, p1) couldn't assemble the Instagram video of p1 (ffmpeg exited with 1 while assembling the video: clip-00.png: Invalid data found when processing input).",
    );
    // Not worth retrying: one run, and nothing stored.
    expect(await ffmpeg.runs()).toHaveLength(1);
    const [variant] = await testDb().postVariant.findMany({ where: { postId: post.id } });
    // The variant says which frames its video gave up on, so the sweeper leaves them alone.
    expect(PostVariantOverlay.parse(variant!.overlay)).toMatchObject({
      video: null,
      videoFailure: {
        version: 1,
        reason: expect.stringContaining("ffmpeg exited with 1") as string,
      },
    });
    expect(await h.deps.storage.exists(variantVideoKey(post.clientId, variant!.id, 1))).toBe(false);

    await ffmpeg.failWith(null);
    await apiFor(h, seeded.cookie)("POST", `/v1/agent-tasks/${escalated.id}/resolve`, {
      action: "retry",
    });
    await waitForStatus(h, post.id, "PENDING_APPROVAL");
    expect((await adaptTask(post.id)).status).toBe("SUCCEEDED");
    const settled = await testDb().postVariant.findUniqueOrThrow({ where: { id: variant!.id } });
    expect(PostVariantOverlay.parse(settled.overlay)).toMatchObject({
      video: {
        assembler: "ffmpeg",
        storageKey: variantVideoKey(post.clientId, variant!.id, 2),
        overlaysBurned: true,
      },
      videoFailure: null,
    });
  }, 120_000);

  it("gives up on the last attempt of an assembly that keeps dying", async () => {
    const h = await start();
    await ffmpeg.killEveryRun(true);
    const { post } = await runReel(h, ["INSTAGRAM"]);
    // The pipeline's own job dies once and waits for BullMQ's backoff.
    await h.waitFor(async () => (await ffmpeg.runs()).length > 0, 45_000);
    expect((await adaptTask(post.id)).status).toBe("WAITING");

    const [variant] = await testDb().postVariant.findMany({ where: { postId: post.id } });
    const error = await assembleVariantVideo(
      h.deps,
      { variantId: variant!.id, version: 1 },
      { isLast: true },
    ).then(
      () => null,
      (reason: unknown) => reason,
    );
    expect(error).toBeInstanceOf(VideoAssemblyError);
    expect((error as VideoAssemblyError).retryable).toBe(true);
    const task = await adaptTask(post.id);
    expect(task.status).toBe("ESCALATED");
    expect(task.error).toBe(
      "Adapter (adapt, p1) couldn't assemble the Instagram video of p1 (gave up after every retry: ffmpeg was killed by SIGKILL while assembling the video).",
    );
    await ffmpeg.killEveryRun(false);
  }, 120_000);
});
