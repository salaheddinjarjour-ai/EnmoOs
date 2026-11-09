import type { Asset, Post, PostVariant } from "@enmo/db";
import { NoopAssembler, TikTokOAuthProvider } from "@enmo/providers";
import {
  type CopywriterOutput,
  type Platform,
  type PostDto,
  type StoredVariantVideo,
  variantFormat,
  VariantFrameParams,
  variantTextOf,
} from "@enmo/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { contentHash, currentContentHash } from "../../src/orchestrator/approval-round";
import { frameOverlaysOf, qaVariantsOf } from "../../src/orchestrator/variant-frames";
import { variantsReady } from "../../src/orchestrator/variants";
import { loadPublishJob, payloadOf } from "../../src/publishing/context";
import { checkPublishGuards } from "../../src/publishing/guards";
import { schedulePost } from "../../src/publishing/schedule";
import { buildTestApp, type TestApp } from "../helpers/app";
import { testDb } from "../helpers/db";
import { createAsset, createClient, createVariantFrame } from "../helpers/factories";
import { seedPublishPost } from "../helpers/publish-fixtures";
import {
  createTeam,
  obliterateQueues,
  seedPipeline,
  sender,
  testCopy,
  type Team,
} from "../helpers/route-fixtures";

/*
 * The Phase 5 Step A seams the Adapter's variants flow through, with frames written as the
 * storage contract has them (orchestrator/variant-frames.ts): the approval hash covers each
 * variant's frames in order and its video; Manager QA reads the frames' overlay text; publishing
 * sends a variant's own frames and falls back to the post's takes only without them;
 * publisher.schedule reuses the Adapter's variants; the post DTO and the Vault show them; and a
 * copy edit that changes the words on the frames goes back through the Adapter.
 */

let t: TestApp;
let team: Team;
const send = sender(() => t.app);

beforeAll(async () => {
  t = await buildTestApp();
});

afterAll(async () => {
  await obliterateQueues(t.deps);
  await t.close();
});

beforeEach(async () => {
  team = await createTeam();
});

const OVERLAY = {
  text: "Iced, after iftar",
  position: "bottom",
  align: "center",
  style: "headline",
  scrim: "soft",
} as const;

/** A post with one master take, its variants (text from the copy) and optionally their frames. */
async function adaptedPost(options: {
  platforms?: readonly Platform[];
  framed?: readonly Platform[];
  status?: Post["status"];
}) {
  const client = await createClient({ enabledPlatforms: ["INSTAGRAM", "FACEBOOK", "TIKTOK"] });
  const seeded = await seedPublishPost({
    createdBy: team.admin,
    client,
    platforms: options.platforms ?? ["INSTAGRAM", "FACEBOOK", "TIKTOK"],
    status: options.status ?? "APPROVED",
  });
  const master = await createAsset({
    client,
    campaignId: seeded.campaignId,
    postId: seeded.post.id,
  });
  const frames: Partial<Record<Platform, Asset>> = {};
  const copy = testCopy();
  for (const [platform, variant] of Object.entries(seeded.variants) as [Platform, PostVariant][]) {
    // The Adapter writes each variant's text from the copy, as publisher.schedule derives it.
    await testDb().postVariant.update({
      where: { id: variant.id },
      data: variantTextOf(copy, platform),
    });
    if (options.framed?.includes(platform)) {
      frames[platform] = await createVariantFrame({
        variant,
        source: master,
        position: 0,
        overlay: OVERLAY,
      });
    }
  }
  return { ...seeded, client, master, frames, copy };
}

describe("deps", () => {
  it("carry the TikTok OAuth provider and the NoopAssembler without ffmpeg", () => {
    expect(t.deps.oauth.tiktok).toBeInstanceOf(TikTokOAuthProvider);
    expect(t.deps.videoAssembler).toBeInstanceOf(NoopAssembler);
  });
});

describe("the approval hash", () => {
  it("covers each variant's frames in reading order, and hashes a frameless post as before", async () => {
    const { post, variants, master } = await adaptedPost({ platforms: ["INSTAGRAM"] });
    const db = testDb();
    const before = await currentContentHash(db, post.id);
    const rows = await db.postVariant.findMany({ where: { postId: post.id } });
    expect(before).toBe(contentHash({ copy: post.copy, variants: rows, assetIds: [master.id] }));

    const variant = variants.INSTAGRAM!;
    const first = await createVariantFrame({ variant, source: master, position: 0 });
    const framed = await currentContentHash(db, post.id);
    expect(framed).not.toBe(before);

    // A re-cut frame is new content even at the same place.
    await db.asset.update({ where: { id: first.id }, data: { isCurrent: false } });
    await createVariantFrame({ variant, source: master, position: 0, version: 2 });
    expect(await currentContentHash(db, post.id)).not.toBe(framed);
  });

  it("covers a video variant's assembled video", async () => {
    const { post, variants, master } = await adaptedPost({ platforms: ["INSTAGRAM"] });
    const variant = variants.INSTAGRAM!;
    await createVariantFrame({ variant, source: master, position: 0 });
    const withoutVideo = await currentContentHash(testDb(), post.id);
    const video: StoredVariantVideo = {
      assembler: "noop",
      composition: null,
      storageKey: master.storageKey,
      url: master.url,
      posterKey: null,
      posterUrl: null,
      durationSec: 4,
      overlaysBurned: false,
      clipAssetIds: [master.id],
      clipDurationsSec: null,
    };
    await testDb().postVariant.update({ where: { id: variant.id }, data: { overlay: { video } } });
    expect(await currentContentHash(testDb(), post.id)).not.toBe(withoutVideo);
  });
});

describe("Manager QA", () => {
  it("sees each variant with its frames' overlay text once the Adapter cut any", async () => {
    const bare = await adaptedPost({ platforms: ["INSTAGRAM", "FACEBOOK"] });
    expect(await qaVariantsOf(testDb(), bare.post.id)).toBeNull();

    const { post, copy } = await adaptedPost({
      platforms: ["INSTAGRAM", "FACEBOOK"],
      framed: ["INSTAGRAM"],
    });
    expect(await qaVariantsOf(testDb(), post.id)).toEqual([
      {
        platform: "INSTAGRAM",
        format: "PORTRAIT_4_5",
        ...variantTextOf(copy, "INSTAGRAM"),
        frameCount: 1,
        overlays: [OVERLAY.text],
      },
      {
        platform: "FACEBOOK",
        format: "SQUARE_1_1",
        ...variantTextOf(copy, "FACEBOOK"),
        frameCount: 0,
        overlays: [],
      },
    ]);
  });
});

describe("publishing", () => {
  it("sends a variant's own frames, and the post's takes only for a variant without them", async () => {
    const client = await createClient({ enabledPlatforms: ["INSTAGRAM", "FACEBOOK"] });
    const seeded = await seedPublishPost({
      createdBy: team.admin,
      client,
      jobs: [
        { platform: "INSTAGRAM", scheduledFor: "2027-03-02T09:00:00Z" },
        { platform: "FACEBOOK", scheduledFor: "2027-03-02T12:00:00Z" },
      ],
    });
    const master = await createAsset({
      client,
      campaignId: seeded.campaignId,
      postId: seeded.post.id,
    });
    const frame = await createVariantFrame({
      variant: seeded.variants.INSTAGRAM!,
      source: master,
      position: 0,
    });

    const instagram = await loadPublishJob(testDb(), seeded.jobs.INSTAGRAM!.id);
    expect(instagram?.frames.map((row) => row.id)).toEqual([frame.id]);
    const cut = payloadOf(t.deps, instagram!);
    expect(cut).toMatchObject({
      ok: true,
      renditions: [],
      payload: {
        media: [{ kind: "IMAGE", url: frame.url, width: 1080, height: 1350 }],
      },
    });

    const facebook = payloadOf(t.deps, (await loadPublishJob(testDb(), seeded.jobs.FACEBOOK!.id))!);
    expect(facebook).toMatchObject({
      ok: true,
      payload: { media: [{ kind: "IMAGE", url: master.url, width: 1080, height: 1920 }] },
    });
  });

  it("refuses a frame whose overlay uses a banned word, as it would the caption", async () => {
    const client = await createClient({
      enabledPlatforms: ["INSTAGRAM"],
      bannedWords: ["cheap"],
    });
    const seeded = await seedPublishPost({
      createdBy: team.admin,
      client,
      platforms: ["INSTAGRAM"],
      jobs: [{ platform: "INSTAGRAM", scheduledFor: "2027-03-02T09:00:00Z" }],
    });
    const master = await createAsset({ client, postId: seeded.post.id });
    await createVariantFrame({
      variant: seeded.variants.INSTAGRAM!,
      source: master,
      position: 0,
      overlay: { ...OVERLAY, text: "Cheap thrills, iced" },
    });
    const db = testDb();
    await db.approvalRequest.updateMany({
      where: { postId: seeded.post.id },
      data: { contentHash: await currentContentHash(db, seeded.post.id) },
    });
    const job = (await loadPublishJob(db, seeded.jobs.INSTAGRAM!.id))!;
    const outcome = await db.$transaction((tx) =>
      checkPublishGuards(tx, t.deps.tokenCipher, {
        postId: seeded.post.id,
        clientId: client.id,
        archived: null,
        postStatus: seeded.post.status,
        copy: seeded.post.copy,
        bannedWords: client.bannedWords,
        variant: { platform: "INSTAGRAM", caption: "Cold brew", hashtags: [] },
        frameOverlays: frameOverlaysOf(job.frames),
        job: { dryRun: true, socialAccountId: null },
        now: t.clock.now(),
      }),
    );
    expect(outcome).toMatchObject({ ok: false, failure: { guard: "bannedWords" } });
  });

  it("schedules the Adapter's variants instead of making its own", async () => {
    const { post, variants } = await adaptedPost({
      platforms: ["INSTAGRAM", "FACEBOOK", "TIKTOK"],
      framed: ["INSTAGRAM", "FACEBOOK", "TIKTOK"],
    });
    expect(await variantsReady(testDb(), post.id)).toBe(true);

    const result = await schedulePost(t.deps, { postId: post.id, round: 1 });
    expect(result).toEqual({ status: "done", scheduled: 3, suggested: 0, unscheduled: 0 });
    const rows = await testDb().postVariant.findMany({
      where: { postId: post.id },
      include: { publishJob: { select: { status: true } } },
    });
    expect(rows.map((row) => row.id).sort()).toEqual(
      Object.values(variants)
        .map((variant) => variant.id)
        .sort(),
    );
    expect(rows.map((row) => row.publishJob?.status)).toEqual([
      "SCHEDULED",
      "SCHEDULED",
      "SCHEDULED",
    ]);
  });

  it("holds a variant back from scheduling while a frame is still rendering", async () => {
    const { post, variants, master } = await adaptedPost({ platforms: ["INSTAGRAM"] });
    await createVariantFrame({
      variant: variants.INSTAGRAM!,
      source: master,
      position: 0,
      status: "RENDERING",
    });
    expect(await variantsReady(testDb(), post.id)).toBe(false);
    expect(await schedulePost(t.deps, { postId: post.id, round: 1 })).toEqual({
      status: "done",
      scheduled: 0,
      suggested: 0,
      unscheduled: 1,
    });
  });
});

describe("reads", () => {
  it("GET /posts/:id returns the variants in platform order with their frames and video", async () => {
    const { post, frames, master, variants } = await adaptedPost({
      platforms: ["INSTAGRAM", "TIKTOK"],
      framed: ["INSTAGRAM", "TIKTOK"],
    });
    const video: StoredVariantVideo = {
      assembler: "noop",
      composition: null,
      storageKey: master.storageKey,
      url: master.url,
      posterKey: null,
      posterUrl: master.url,
      durationSec: 4,
      overlaysBurned: false,
      clipAssetIds: [master.id],
      clipDurationsSec: null,
    };
    await testDb().postVariant.update({
      where: { id: variants.TIKTOK!.id },
      data: { overlay: { video } },
    });
    const response = await send("GET", `/v1/posts/${post.id}`, team.cookies.editor);
    expect(response.statusCode, response.body).toBe(200);
    const dto = response.json<PostDto>();
    expect(dto.variants.map((variant) => [variant.platform, variant.format])).toEqual([
      ["INSTAGRAM", variantFormat("STATIC", "INSTAGRAM")],
      ["TIKTOK", variantFormat("STATIC", "TIKTOK")],
    ]);
    expect(dto.variants[0]?.frames).toEqual([
      {
        assetId: frames.INSTAGRAM!.id,
        position: 0,
        status: "READY",
        sourceAssetId: master.id,
        url: frames.INSTAGRAM!.url,
        width: 1080,
        height: 1350,
        mimeType: "image/jpeg",
        overlay: OVERLAY,
        crop: VariantFrameParams.parse(frames.INSTAGRAM!.params).crop,
      },
    ]);
    expect(dto.variants[1]?.video).toEqual({
      url: master.url,
      posterUrl: master.url,
      assembler: "noop",
      composition: null,
      durationSec: 4,
      overlaysBurned: false,
    });
  });

  it("the Vault lists the Visual Director's takes unless asked for the frames", async () => {
    const { post, master, frames } = await adaptedPost({
      platforms: ["INSTAGRAM"],
      framed: ["INSTAGRAM"],
    });
    const takes = await send("GET", `/v1/assets?postId=${post.id}`, team.cookies.editor);
    expect(takes.json<{ items: { id: string }[] }>().items.map((item) => item.id)).toEqual([
      master.id,
    ]);
    const cut = await send(
      "GET",
      `/v1/assets?postId=${post.id}&role=VARIANT_FRAME`,
      team.cookies.editor,
    );
    expect(cut.json<{ items: { id: string }[] }>().items.map((item) => item.id)).toEqual([
      frames.INSTAGRAM!.id,
    ]);
  });
});

describe("a copy edit on an adapted post", () => {
  async function plannedAdaptedPost() {
    const client = await createClient({ enabledPlatforms: ["INSTAGRAM", "TIKTOK"] });
    const { posts, graph } = await seedPipeline({ createdBy: team.admin, client, postCount: 1 });
    const post = posts[0]!;
    const master = await createAsset({ client, campaignId: post.campaignId, postId: post.id });
    const format = variantFormat(post.type, "INSTAGRAM")!;
    const variant = await testDb().postVariant.create({
      data: { postId: post.id, platform: "INSTAGRAM", format, caption: "", hashtags: [] },
    });
    await createVariantFrame({ variant, source: master, position: 0, overlay: OVERLAY });
    return { post, graphId: graph.id };
  }

  const edit = (post: Post, copy: CopywriterOutput) =>
    send("PATCH", `/v1/posts/${post.id}/copy`, team.cookies.manager, { copy });

  it("goes back through the Adapter and QA when it changes the words on the frames", async () => {
    const { post, graphId } = await plannedAdaptedPost();
    const response = await edit(post, {
      ...testCopy(`Caption for ${post.ref}`),
      onScreenText: "Cold, finally",
    });
    expect(response.statusCode, response.body).toBe(200);
    const db = testDb();
    expect(await db.post.findUniqueOrThrow({ where: { id: post.id } })).toMatchObject({
      status: "CHANGES_REQUESTED",
      revision: 1,
      humanEditCount: 1,
    });
    const chain = await db.agentTask.findMany({
      where: { graphId, revision: 1 },
      orderBy: { createdAt: "asc" },
    });
    expect(chain.map((task) => task.action)).toEqual(["adapt", "qa"]);
    expect(chain.every((task) => task.feedback === null)).toBe(true);
    expect(await db.approvalRequest.findFirstOrThrow({ where: { postId: post.id } })).toMatchObject(
      { status: "CANCELLED" },
    );
  });

  it("reopens approval directly when the frames' words stay the same", async () => {
    const { post } = await plannedAdaptedPost();
    const response = await edit(post, testCopy("A new caption, same frames"));
    expect(response.statusCode, response.body).toBe(200);
    const db = testDb();
    expect(await db.post.findUniqueOrThrow({ where: { id: post.id } })).toMatchObject({
      status: "PENDING_APPROVAL",
      revision: 0,
    });
    expect(await db.agentTask.count({ where: { postId: post.id, revision: { gt: 0 } } })).toBe(0);
  });
});
