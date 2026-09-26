import type { Asset, Client, Post, User } from "@enmo/db";
import {
  canonicalGraph,
  COPY_SHAPE_BY_POST_TYPE,
  CopywriterOutput,
  estimatePlan,
  FORMAT_PIXELS,
  Platform,
  VariantFrameParams,
  type Brief,
  type ManagerPlanOutput,
  type PostDto,
  type PostType,
  type PostVariantDto,
} from "@enmo/shared";
import sharp from "sharp";
import { expect } from "vitest";
import { DAY_MS } from "../../src/lib/clock";
import { sessionCookieFor } from "../helpers/auth";
import { testDb } from "../helpers/db";
import { createClient, createUser } from "../helpers/factories";
import type { Harness } from "../helpers/harness";
import { apiFor } from "./phase4.fixtures";

/*
 * Shared arrangements of the Phase 5 Adapter suites (phase5.*.test.ts): a campaign for Instagram,
 * Facebook and TikTok whose plan (write → direct → adapt → qa per post) waits for approval, written
 * straight to the database, and the checks every adapted variant must pass.
 */

/** Every platform, in the order a post lists them. */
export const PLATFORMS: readonly Platform[] = Platform.options;

/** Monday 1 March 2027, 09:00 in Riyadh (the Phase 4 suites' clock). */
export const NOW = "2027-03-01T06:00:00.000Z";
export const RIYADH = "Asia/Riyadh";

export interface PlannedPostSpec {
  type: PostType;
  /** Defaults to all three platforms. */
  platforms?: readonly Platform[];
}

export interface SeededThreePlatformPlan {
  admin: User;
  client: Client;
  campaignId: string;
  threadId: string;
  graphId: string;
  cookie: string;
}

/**
 * A client on all three platforms in Riyadh and a campaign whose plan v1 (one post per spec, p1
 * first, dated from Tuesday on) waits for approval.
 */
export async function seedThreePlatformPlan(
  h: Harness,
  specs: readonly PlannedPostSpec[],
  options: { bannedWords?: string[] } = {},
): Promise<SeededThreePlatformPlan> {
  const db = testDb();
  const admin = await createUser({ role: "ADMIN", name: "Salah" });
  const client = await createClient({
    name: "Qahwa Co",
    timezone: RIYADH,
    enabledPlatforms: [...PLATFORMS],
    bannedWords: options.bannedWords ?? [],
  });
  const day = (offset: number) =>
    new Date(h.clock.now().getTime() + offset * DAY_MS).toISOString().slice(0, 10);
  const types = specs.map((spec) => spec.type);
  const postMix = [...new Set(types)].map((type) => ({
    type,
    count: types.filter((other) => other === type).length,
  }));
  const brief: Brief = {
    clientId: client.id,
    title: "Iced Line",
    objective: "Drive trial of the iced line after iftar.",
    productFocus: "iced line",
    audience: "Young professionals in Riyadh",
    keyMessages: ["Cold brew, done properly."],
    platforms: [...PLATFORMS],
    postCount: specs.length,
    postMix,
    window: { start: day(1), end: day(specs.length + 14) },
    cadenceNotes: null,
    constraints: [],
    assumptions: [],
  };
  const posts = specs.map((spec, i) => ({
    ref: `p${i + 1}`,
    type: spec.type,
    platforms: [...(spec.platforms ?? PLATFORMS)],
    targetDate: day(i + 1),
    angle: `Golden hour ${i + 1}: the iced line after iftar`,
    pillarHint: null,
  }));
  const plan: ManagerPlanOutput = {
    summary: `${specs.length} posts for Instagram, Facebook and TikTok.`,
    posts,
    nodes: canonicalGraph(posts, h.deps.config.PIPELINE_ACTIONS),
  };
  const campaign = await db.campaign.create({
    data: {
      clientId: client.id,
      name: brief.title,
      status: "PLANNING",
      brief,
      briefLockedAt: h.clock.now(),
      createdById: admin.id,
      thread: { create: {} },
    },
    include: { thread: true },
  });
  const graph = await db.taskGraph.create({
    data: {
      campaignId: campaign.id,
      version: 1,
      summary: plan.summary,
      graph: plan,
      estimate: estimatePlan(plan),
    },
  });
  return {
    admin,
    client,
    campaignId: campaign.id,
    threadId: campaign.thread!.id,
    graphId: graph.id,
    cookie: await sessionCookieFor(admin, { now: h.clock.now() }),
  };
}

/** GET /v1/posts/:id as the seeded admin. */
export function getPost(h: Harness, seeded: SeededThreePlatformPlan, postId: string) {
  return apiFor(h, seeded.cookie)<PostDto>("GET", `/v1/posts/${postId}`);
}

/** The post's current masters (the Visual Director's accepted takes). */
export function currentMasters(postId: string): Promise<Asset[]> {
  return testDb().asset.findMany({ where: { postId, role: "SHOT", isCurrent: true } });
}

/** Frames per variant of the post: one per slide or scene, else the single image. */
export function expectedFrameCount(post: Pick<Post, "type" | "copy">): number {
  const copy = CopywriterOutput.parse(post.copy);
  switch (COPY_SHAPE_BY_POST_TYPE[post.type]) {
    case "script":
      return copy.script!.scenes.length;
    case "slides":
      return copy.slides!.length;
    case "onScreenText":
      return 1;
  }
}

/**
 * The master each frame of a post must be cut from, in reading order: the take of that scene or
 * slide (by the copy's index at the position), else the post's single take.
 */
export function expectedSources(post: Pick<Post, "type" | "copy">, masters: readonly Asset[]) {
  const copy = CopywriterOutput.parse(post.copy);
  const slideOf = (take: Asset) =>
    (take.params as { shot?: { slideIndex?: number | null } }).shot?.slideIndex ?? null;
  switch (COPY_SHAPE_BY_POST_TYPE[post.type]) {
    case "script":
      return copy.script!.scenes.map(
        (scene) => masters.find((take) => take.sceneIndex === scene.index)!.id,
      );
    case "slides":
      return copy.slides!.map((slide) => masters.find((take) => slideOf(take) === slide.index)!.id);
    case "onScreenText":
      return [masters[0]!.id];
  }
}

/** The words the copy puts on frame `position` (what the Adapter sets there), or null. */
export function copyWordsAt(post: Pick<Post, "type" | "copy">, position: number): string | null {
  const copy = CopywriterOutput.parse(post.copy);
  switch (COPY_SHAPE_BY_POST_TYPE[post.type]) {
    case "script":
      return copy.script!.scenes[position]!.overlayText.trim() || null;
    case "slides": {
      const slide = copy.slides![position]!;
      return slide.headline.trim() || slide.body.trim() || null;
    }
    case "onScreenText":
      return copy.onScreenText?.trim() || null;
  }
}

/** Downloads a frame from /files over the real port: a JPEG of exactly `size`. */
export async function expectServedJpeg(
  h: Harness,
  url: string | null,
  size: { width: number; height: number },
): Promise<Buffer> {
  expect(url).not.toBeNull();
  expect(url!.startsWith(`${h.deps.config.PUBLIC_ASSET_BASE_URL}/`)).toBe(true);
  const response = await fetch(`${h.url}${new URL(url!).pathname}`);
  expect(response.status, url!).toBe(200);
  expect(response.headers.get("content-type")).toBe("image/jpeg");
  const body = Buffer.from(await response.arrayBuffer());
  const meta = await sharp(body).metadata();
  expect({ format: meta.format, width: meta.width, height: meta.height }, url!).toEqual({
    format: "jpeg",
    ...size,
  });
  return body;
}

/**
 * Every frame of the variant is READY at the format's native size, served as that JPEG, in
 * reading order and cut from its own scene's or slide's master, with the copy's words on it.
 */
export async function expectNativeFrames(
  h: Harness,
  post: Pick<Post, "type" | "copy">,
  variant: PostVariantDto,
  masters: readonly Asset[],
): Promise<void> {
  const size = FORMAT_PIXELS[variant.format];
  const sources = expectedSources(post, masters);
  expect(variant.frames, variant.platform).toHaveLength(expectedFrameCount(post));
  for (const [position, frame] of variant.frames.entries()) {
    const label = `${variant.platform} frame ${position}`;
    expect(frame, label).toMatchObject({
      position,
      status: "READY",
      width: size.width,
      height: size.height,
      mimeType: "image/jpeg",
      sourceAssetId: sources[position],
    });
    const words = copyWordsAt(post, position);
    if (words === null) {
      expect(frame.overlay, label).toBeNull();
    } else {
      expect(frame.overlay, label).not.toBeNull();
      expect(words, label).toContain(frame.overlay!.text.replace(/…$/u, ""));
    }
    await expectServedJpeg(h, frame.url, size);
  }
}

/** The variant's current frame rows (Asset.params as VariantFrameParams), in reading order. */
export async function frameRows(variantId: string) {
  const rows = await testDb().asset.findMany({
    where: { variantId, role: "VARIANT_FRAME", isCurrent: true },
    orderBy: [{ position: "asc" }, { id: "asc" }],
  });
  return rows.map((row) => ({ ...row, plan: VariantFrameParams.parse(row.params) }));
}

/** Waits until the post is in `status` (45s: a campaign's frames render on four media workers). */
export function waitForStatus(h: Harness, postId: string, status: Post["status"]) {
  return h.waitFor(async () => {
    const post = await testDb().post.findUniqueOrThrow({ where: { id: postId } });
    return post.status === status ? post : null;
  }, 45_000);
}
