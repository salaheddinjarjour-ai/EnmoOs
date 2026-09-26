import { MockLlm, type LlmClient, type LlmRequest, type LlmResponse } from "@enmo/agents";
import type { Client, PostVariant, User } from "@enmo/db";
import { renderPlaceholder, VideoAssemblyError, type VideoAssembler } from "@enmo/providers";
import {
  AdapterInput,
  AdapterOutput,
  CopywriterOutput,
  DEFAULT_VISUAL_STYLE,
  FORMAT_PIXELS,
  variantTextOf,
  type AlertPayload,
  type AssetDto,
  type ManagerQaOutput,
  type PostDto,
  type StoredVariantVideo,
} from "@enmo/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { JOB } from "../../src/jobs/queues";
import { FakeClock, MINUTE_MS } from "../../src/lib/clock";
import { currentContentHash } from "../../src/orchestrator/approval-round";
import { EventBatch } from "../../src/orchestrator/events";
import { adapterMastersOf, writeVariantPlan } from "../../src/orchestrator/variant-plan";
import { onVariantAssembled, renderAdaptFrame } from "../../src/orchestrator/variants";
import { sessionCookieFor } from "../helpers/auth";
import { testDb } from "../helpers/db";
import { createAsset, createClient, createUser, createVariantFrame } from "../helpers/factories";
import { startHarness, type Harness, type HarnessOptions } from "../helpers/harness";
import { seedPublishPost } from "../helpers/publish-fixtures";
import { apiFor, eventsOfType } from "./phase4.fixtures";
import {
  expectNativeFrames,
  currentMasters,
  frameRows,
  getPost,
  NOW,
  PLATFORMS,
  RIYADH,
  seedThreePlatformPlan,
  waitForStatus,
  type PlannedPostSpec,
  type SeededThreePlatformPlan,
} from "./phase5.fixtures";

/*
 * The Adapter's loop beyond the happy path (DESIGN §C "Adapter", §D "Request Changes", "Sweeper"),
 * on the harness with MockLlm, MockProvider, LocalStorage and the default pipeline
 * write → direct → adapt → qa:
 *   - revision chains: Request Changes on the visuals re-runs direct → adapt → qa, QA issues only
 *     the Adapter can fix re-run adapt → qa (LAYOUT), and a copy edit that changes the words on the
 *     frames does too; the adapt revision carries its feedback verbatim and cuts every variant again
 *     as the next frame version, and the next round covers the new frames;
 *   - outside any plan (reAdaptForPost): a Vault take that replaces a master, or a copy edit that
 *     changes the frames' words, re-cuts the variants and reopens the approval they changed;
 *   - frames that won't render escalate the adapt task, and a retry cuts them again;
 *   - the sweeper re-drives frame renders whose job was lost; stale jobs do nothing;
 *   - a video variant's assembly settles the task, or hands it to people.
 */

let harness: Harness | undefined;

afterEach(async () => {
  vi.restoreAllMocks();
  await harness?.stop();
  harness = undefined;
});

async function start(options: HarnessOptions = {}): Promise<Harness> {
  harness = await startHarness({ clock: new FakeClock(NOW), ...options });
  return harness;
}

async function runToApproval(
  h: Harness,
  specs: readonly PlannedPostSpec[],
): Promise<{ seeded: SeededThreePlatformPlan; postId: string }> {
  const seeded = await seedThreePlatformPlan(h, specs);
  await apiFor(h, seeded.cookie)("POST", `/v1/task-graphs/${seeded.graphId}/approve`, {});
  const post = await testDb().post.findFirstOrThrow({ where: { campaignId: seeded.campaignId } });
  await waitForStatus(h, post.id, "PENDING_APPROVAL");
  return { seeded, postId: post.id };
}

/** Every current frame of the post, by variant platform, as { version, source, overlay }. */
async function framesByPlatform(postId: string) {
  const variants = await testDb().postVariant.findMany({ where: { postId } });
  const result: Record<string, { id: string; version: number; source: string | null }[]> = {};
  for (const variant of variants) {
    result[variant.platform] = (await frameRows(variant.id)).map((frame) => ({
      id: frame.id,
      version: frame.version,
      source: frame.parentAssetId,
    }));
  }
  return result;
}

/** Waits until the post is back in approval on `revision`, its frames all rendered. */
function waitForRevision(h: Harness, postId: string, revision: number) {
  return h.waitFor(async () => {
    const post = await testDb().post.findUniqueOrThrow({ where: { id: postId } });
    return post.status === "PENDING_APPROVAL" && post.revision === revision ? post : null;
  }, 45_000);
}

async function expectRoundCoversPost(postId: string) {
  const db = testDb();
  const open = await db.approvalRequest.findFirstOrThrow({
    where: { postId, status: "PENDING" },
    orderBy: { round: "desc" },
  });
  expect(open.contentHash).toBe(await currentContentHash(db, postId));
  return open;
}

describe("revision chains through the Adapter", () => {
  it("re-runs direct → adapt → qa on Request Changes to the visuals, with the feedback verbatim", async () => {
    const h = await start();
    const { seeded, postId } = await runToApproval(h, [{ type: "STATIC" }]);
    const before = await framesByPlatform(postId);
    const round = await testDb().approvalRequest.findFirstOrThrow({ where: { postId } });
    const feedback = "  The square cuts the glass off.\n\tPull back so the whole cup shows.  ";
    await apiFor(h, seeded.cookie)("POST", `/v1/approvals/${round.id}/decision`, {
      decision: "REQUEST_CHANGES",
      feedback,
      target: "VISUAL",
    });
    const post = await waitForRevision(h, postId, 1);

    const chain = await testDb().agentTask.findMany({
      where: { postId, revision: 1 },
      orderBy: { createdAt: "asc" },
    });
    expect(chain.map((task) => [task.action, task.status])).toEqual([
      ["direct", "SUCCEEDED"],
      ["adapt", "SUCCEEDED"],
      ["qa", "SUCCEEDED"],
    ]);
    const decision = await testDb().approvalDecision.findFirstOrThrow({
      where: { requestId: round.id },
    });
    const expected = { verbatim: feedback, source: "HUMAN", decisionId: decision.id };
    expect(chain[1]!.feedback).toEqual(expected);
    // Byte-for-byte into the Adapter's input, next to the variants it revises.
    const run = await testDb().agentRun.findFirstOrThrow({
      where: { taskId: chain[1]!.id, agent: "ADAPTER", outcome: "OK" },
    });
    const input = AdapterInput.parse(run.inputSnapshot);
    expect(input.feedback).toEqual(expected);
    expect(input.previousVariants?.map((variant) => variant.platform)).toEqual(PLATFORMS);

    // The Visual Director re-shot the post, so every variant was cut again from the new takes.
    const masters = await currentMasters(postId);
    const after = await framesByPlatform(postId);
    for (const platform of PLATFORMS) {
      expect(after[platform]!.map((frame) => frame.version)).toEqual([2]);
      expect(after[platform]![0]!.source).toBe(masters[0]!.id);
      expect(after[platform]![0]!.id).not.toBe(before[platform]![0]!.id);
    }
    expect(
      await testDb().asset.count({
        where: {
          id: {
            in: Object.values(before)
              .flat()
              .map((frame) => frame.id),
          },
          isCurrent: true,
        },
      }),
    ).toBe(0);
    // MockLlm's Adapter answers feedback with a stronger scrim.
    const dto = await getPost(h, seeded, postId);
    for (const variant of dto.variants) {
      expect(variant.frames[0]!.overlay?.scrim).toBe("strong");
      await expectNativeFrames(h, post, variant, masters);
    }
    expect((await expectRoundCoversPost(postId)).round).toBe(2);
  });

  it("sends QA issues only the Adapter can fix through adapt → qa (LAYOUT)", async () => {
    /** MockLlm, except that the first QA call sends the Instagram frame back to the Adapter. */
    class LayoutQaLlm implements LlmClient {
      readonly provider = "mock" as const;
      readonly #mock = new MockLlm();
      readonly model = this.#mock.model;
      #revised = false;

      async complete(request: LlmRequest): Promise<LlmResponse> {
        const response = await this.#mock.complete(request);
        if (request.meta.agent !== "MANAGER" || request.meta.action !== "qa" || this.#revised) {
          return response;
        }
        this.#revised = true;
        const output: ManagerQaOutput = {
          verdict: "revise",
          issues: [
            {
              target: "ADAPTER",
              field: "variants.INSTAGRAM.frames[0].overlay",
              problem: "The words sit on the cup.",
              instruction: "Give the words a strong scrim so the cup stays readable.",
            },
          ],
          summaryForReviewer: "Sent back once: the Instagram frame's words cover the product.",
        };
        return { ...response, text: JSON.stringify(output) };
      }
    }
    const h = await start({ llm: new LayoutQaLlm() });
    const { postId } = await runToApproval(h, [{ type: "CAROUSEL" }]);
    const post = await waitForRevision(h, postId, 1);

    const tasks = await testDb().agentTask.findMany({
      where: { postId },
      orderBy: { createdAt: "asc" },
    });
    expect(tasks.map((task) => `${task.action}.r${task.revision}`)).toEqual([
      "write.r0",
      "direct.r0",
      "adapt.r0",
      "qa.r0",
      "adapt.r1",
      "qa.r1",
    ]);
    expect(tasks[4]!.feedback).toEqual({
      verbatim:
        "variants.INSTAGRAM.frames[0].overlay: The words sit on the cup. → Give the words a strong scrim so the cup stays readable.",
      source: "QA",
      decisionId: null,
    });
    // Same masters, same copy: only the frames were cut again, on every platform.
    const masters = await currentMasters(postId);
    const slides = CopywriterOutput.parse(post.copy).slides!.length;
    const after = await framesByPlatform(postId);
    for (const platform of PLATFORMS) {
      expect(after[platform]!.map((frame) => frame.version)).toEqual(Array(slides).fill(2));
      expect(after[platform]!.every((frame) => masters.some((m) => m.id === frame.source))).toBe(
        true,
      );
    }
    const rows = await frameRows(
      (await testDb().postVariant.findFirstOrThrow({ where: { postId, platform: "INSTAGRAM" } }))
        .id,
    );
    expect(rows.every((frame) => frame.plan.overlay?.scrim === "strong")).toBe(true);
    await expectRoundCoversPost(postId);
  });

  it("cuts the frames again when a copy edit changes their words, keeping the masters", async () => {
    const h = await start();
    const { seeded, postId } = await runToApproval(h, [{ type: "STATIC" }]);
    const before = await framesByPlatform(postId);
    const post = await testDb().post.findUniqueOrThrow({ where: { id: postId } });
    const copy = CopywriterOutput.parse(post.copy);
    await apiFor(h, seeded.cookie)("PATCH", `/v1/posts/${postId}/copy`, {
      copy: { ...copy, onScreenText: "Cold, finally." },
    });
    const revised = await waitForRevision(h, postId, 1);
    const chain = await testDb().agentTask.findMany({
      where: { postId, revision: 1 },
      orderBy: { createdAt: "asc" },
    });
    expect(chain.map((task) => [task.action, task.feedback])).toEqual([
      ["adapt", null],
      ["qa", null],
    ]);
    const dto = await getPost(h, seeded, postId);
    const masters = await currentMasters(postId);
    for (const variant of dto.variants) {
      expect(variant.frames[0]!.overlay?.text).toBe("Cold, finally.");
      expect(variant.frames[0]!.sourceAssetId).toBe(before[variant.platform]![0]!.source);
      expect(variant.caption).toBe(variantTextOf(copy, variant.platform).caption);
      await expectNativeFrames(h, revised, variant, masters);
    }
    await expectRoundCoversPost(postId);
  });
});

describe("writing a plan", () => {
  it("keeps a variant whose frames already are the plan, and cuts only the one that changed", async () => {
    const h = await start();
    const { postId } = await runToApproval(h, [{ type: "CAROUSEL" }]);
    const db = testDb();
    const post = await db.post.findUniqueOrThrow({ where: { id: postId } });
    const adapt = await db.agentTask.findFirstOrThrow({ where: { postId, action: "adapt" } });
    const plan = AdapterOutput.parse(adapt.output);
    const write = {
      post,
      copy: CopywriterOutput.parse(post.copy),
      masters: await adapterMastersOf(db, postId),
      taskId: adapt.id,
    };
    const before = await framesByPlatform(postId);

    // The same plan again: nothing to cut, the frames (and so the approval) stay as they are.
    const events = new EventBatch();
    expect(await db.$transaction((tx) => writeVariantPlan(tx, { ...write, plan }, events))).toEqual(
      [],
    );
    expect(await framesByPlatform(postId)).toEqual(before);

    // Facebook's crop moves: only that variant is cut again, every frame of it, as version 2.
    const moved = {
      variants: plan.variants.map((variant) =>
        variant.platform === "FACEBOOK"
          ? {
              ...variant,
              frames: variant.frames.map((frame) => ({
                ...frame,
                crop: { ...frame.crop, focusY: 0.3 },
              })),
            }
          : variant,
      ),
    };
    const created = await db.$transaction((tx) =>
      writeVariantPlan(tx, { ...write, plan: moved }, events),
    );
    const slides = plan.variants[0]!.frames.length;
    expect(created).toHaveLength(slides);
    expect(created.every((frame) => frame.status === "QUEUED" && frame.version === 2)).toBe(true);
    const after = await framesByPlatform(postId);
    expect(after.INSTAGRAM).toEqual(before.INSTAGRAM);
    expect(after.TIKTOK).toEqual(before.TIKTOK);
    expect(after.FACEBOOK!.map((frame) => frame.version)).toEqual(Array(slides).fill(2));
    // Each new frame continues the lineage of the one it replaced at its place.
    const rows = await db.asset.findMany({ where: { id: { in: created.map((f) => f.id) } } });
    for (const row of rows) {
      const replaced = before.FACEBOOK![row.position!]!;
      expect(row.rootAssetId).toBe(replaced.id);
      expect(row.parentAssetId).toBe(replaced.source);
    }
    expect(await currentContentHash(db, postId)).not.toBe(
      (await db.approvalRequest.findFirstOrThrow({ where: { postId } })).contentHash,
    );
  });
});

/* ─── outside any plan ────────────────────────────────────────────────────────────────────────── */

interface UnplannedPost {
  admin: User;
  client: Client;
  cookie: string;
  postId: string;
  masterId: string;
  variants: Record<string, PostVariant>;
}

/**
 * An approved STATIC post outside any plan (no tasks), as a Phase 5 post that was adapted and
 * approved: one master take with its file in Storage, a variant per platform with the copy's text
 * and a frame cut from the master, and round 1 APPROVED on exactly that.
 */
async function seedUnplannedPost(h: Harness): Promise<UnplannedPost> {
  const admin = await createUser({ role: "ADMIN", name: "Salah" });
  const client = await createClient({
    name: "Qahwa Co",
    timezone: RIYADH,
    enabledPlatforms: [...PLATFORMS],
  });
  const seeded = await seedPublishPost({
    createdBy: admin,
    client,
    platforms: PLATFORMS,
    status: "APPROVED",
  });
  const master = await createAsset({
    client,
    campaignId: seeded.campaignId,
    postId: seeded.post.id,
  });
  const png = await renderPlaceholder({
    width: 1080,
    height: 1920,
    palette: DEFAULT_VISUAL_STYLE.palette,
    fonts: DEFAULT_VISUAL_STYLE.typography,
    text: null,
    footer: "MOCK · s1 · v1",
  });
  await h.deps.storage.put(master.storageKey!, png, "image/png");
  const fixture = CopywriterOutput.parse(seeded.post.copy);
  const copy: CopywriterOutput = {
    ...fixture,
    platformCaptions: PLATFORMS.map((platform) => ({ platform, caption: fixture.caption })),
  };
  await testDb().post.update({ where: { id: seeded.post.id }, data: { copy } });
  for (const [platform, variant] of Object.entries(seeded.variants)) {
    await testDb().postVariant.update({
      where: { id: variant.id },
      data: variantTextOf(copy, variant.platform),
    });
    await createVariantFrame({
      variant,
      source: master,
      position: 0,
      overlay: {
        text: copy.onScreenText!,
        position: "bottom",
        align: "center",
        style: "headline",
        scrim: "soft",
      },
    });
    expect(platform).toBe(variant.platform);
  }
  await testDb().approvalRequest.updateMany({
    where: { postId: seeded.post.id },
    data: { contentHash: await currentContentHash(testDb(), seeded.post.id) },
  });
  return {
    admin,
    client,
    cookie: await sessionCookieFor(admin, { now: h.clock.now() }),
    postId: seeded.post.id,
    masterId: master.id,
    variants: seeded.variants,
  };
}

/** Waits until every variant of the post shows rendered frames of `version`. */
function waitForFrameVersion(h: Harness, postId: string, version: number) {
  return h.waitFor(async () => {
    const byPlatform = await framesByPlatform(postId);
    const frames = Object.values(byPlatform).flat();
    if (frames.length === 0 || frames.some((frame) => frame.version !== version)) return null;
    const rows = await testDb().asset.findMany({
      where: { id: { in: frames.map((frame) => frame.id) } },
    });
    return rows.every((row) => row.status === "READY") ? byPlatform : null;
  }, 45_000);
}

describe("re-adapting outside any plan", () => {
  it("re-cuts the frames from a Vault take that replaced the master, and reopens approval", async () => {
    const h = await start();
    const seeded = await seedUnplannedPost(h);
    const api = apiFor(h, seeded.cookie);
    const take = await api<AssetDto>("POST", `/v1/assets/${seeded.masterId}/regenerate`, {
      instruction: "Closer on the glass.",
    });
    const frames = await waitForFrameVersion(h, seeded.postId, 2);

    const db = testDb();
    const replaced = await db.asset.findUniqueOrThrow({ where: { id: take.id } });
    expect(replaced).toMatchObject({ isCurrent: true, status: "READY" });
    for (const platform of PLATFORMS) {
      expect(frames[platform]).toEqual([expect.objectContaining({ version: 2, source: take.id })]);
    }
    // The Adapter re-planned from the variants it had cut, with no task to record against.
    const run = await db.agentRun.findFirstOrThrow({
      where: { agent: "ADAPTER", action: "adapt", outcome: "OK" },
    });
    expect(run.taskId).toBeNull();
    const input = AdapterInput.parse(run.inputSnapshot);
    expect(input.masters.map((master) => master.assetId)).toEqual([take.id]);
    expect(input.previousVariants?.map((variant) => variant.frames[0]!.sourceAssetId)).toEqual([
      seeded.masterId,
      seeded.masterId,
      seeded.masterId,
    ]);

    // The approval the new take reopened no longer covered the frames: a new round covers them.
    const post = await waitForStatus(h, seeded.postId, "PENDING_APPROVAL");
    const rounds = await h.waitFor(async () => {
      const all = await db.approvalRequest.findMany({
        where: { postId: seeded.postId },
        orderBy: { round: "asc" },
      });
      return all.at(-1)?.contentHash === (await currentContentHash(db, seeded.postId)) ? all : null;
    });
    expect(rounds.map((round) => [round.round, round.status])).toEqual([
      [1, "CANCELLED"],
      [2, "CANCELLED"],
      [3, "PENDING"],
    ]);
    const dto: PostDto = await apiFor(h, seeded.cookie)("GET", `/v1/posts/${seeded.postId}`);
    for (const variant of dto.variants) {
      await expectNativeFrames(h, post, variant, [replaced]);
    }
  });

  it("re-cuts the frames when a copy edit changes their words", async () => {
    const h = await start();
    const seeded = await seedUnplannedPost(h);
    const post = await testDb().post.findUniqueOrThrow({ where: { id: seeded.postId } });
    const copy = CopywriterOutput.parse(post.copy);
    await apiFor(h, seeded.cookie)("PATCH", `/v1/posts/${seeded.postId}/copy`, {
      copy: { ...copy, onScreenText: "Cold, finally." },
    });
    await waitForFrameVersion(h, seeded.postId, 2);
    const dto: PostDto = await apiFor(h, seeded.cookie)("GET", `/v1/posts/${seeded.postId}`);
    for (const variant of dto.variants) {
      expect(variant.frames[0]).toMatchObject({
        status: "READY",
        sourceAssetId: seeded.masterId,
        overlay: { text: "Cold, finally." },
        width: FORMAT_PIXELS[variant.format].width,
        height: FORMAT_PIXELS[variant.format].height,
      });
    }
    expect(dto.status).toBe("PENDING_APPROVAL");
    await expectRoundCoversPost(seeded.postId);
    const rounds = await testDb().approvalRequest.findMany({
      where: { postId: seeded.postId },
      orderBy: { round: "asc" },
    });
    expect(rounds.map((round) => round.status)).toEqual(["CANCELLED", "CANCELLED", "PENDING"]);
  });
});

/* ─── failures and the sweeper ────────────────────────────────────────────────────────────────── */

describe("frames that won't render", () => {
  it("escalates the adapt task, and a retry cuts every frame again", async () => {
    const h = await start();
    // The master's file goes missing after its review read it: every frame cut from it fails.
    const reads = new Map<string, number>();
    let losing = true;
    const get = h.deps.storage.get.bind(h.deps.storage);
    vi.spyOn(h.deps.storage, "get").mockImplementation(async (key) => {
      const count = (reads.get(key) ?? 0) + 1;
      reads.set(key, count);
      if (losing && key.endsWith(".png") && count > 1) return null;
      return get(key);
    });
    const seeded = await seedThreePlatformPlan(h, [{ type: "STATIC" }]);
    await apiFor(h, seeded.cookie)("POST", `/v1/task-graphs/${seeded.graphId}/approve`, {});
    const post = await testDb().post.findFirstOrThrow({ where: { campaignId: seeded.campaignId } });
    const adapt = await h.waitFor(async () => {
      const task = await testDb().agentTask.findFirst({
        where: { postId: post.id, action: "adapt" },
      });
      return task?.status === "ESCALATED" ? task : null;
    }, 45_000);
    expect(adapt.error).toMatch(
      /^Adapter \(adapt, p1\) couldn't render the .+ frame 1 of p1 \(its master's file .+ is missing from storage\)\.$/,
    );
    const flagged = await testDb().post.findUniqueOrThrow({ where: { id: post.id } });
    expect(flagged).toMatchObject({ status: "ADAPTING", needsAttention: true });
    const escalation = await testDb().chatMessage.findFirstOrThrow({
      where: { threadId: seeded.threadId, kind: "ESCALATION" },
    });
    expect(escalation).toMatchObject({ agent: "MANAGER" });
    expect(escalation.content).toContain("It needs a human: retry it from the task list");
    const alerts = await eventsOfType<AlertPayload>("alert");
    expect(alerts).toContainEqual(
      expect.objectContaining({ kind: "escalated", entityType: "AgentTask", entityId: adapt.id }),
    );
    const failed = await testDb().asset.findMany({
      where: { role: "VARIANT_FRAME", status: "FAILED" },
    });
    expect(failed.length).toBeGreaterThan(0);

    losing = false;
    await apiFor(h, seeded.cookie)("POST", `/v1/agent-tasks/${adapt.id}/resolve`, {
      action: "retry",
    });
    await waitForStatus(h, post.id, "PENDING_APPROVAL");
    const frames = await framesByPlatform(post.id);
    for (const platform of PLATFORMS) {
      expect(frames[platform]!.map((frame) => frame.version)).toEqual([2]);
    }
    const dto = await getPost(h, seeded, post.id);
    const masters = await currentMasters(post.id);
    const final = await testDb().post.findUniqueOrThrow({ where: { id: post.id } });
    expect(final.needsAttention).toBe(false);
    for (const variant of dto.variants) await expectNativeFrames(h, final, variant, masters);
  });
});

describe("the sweeper", () => {
  it("re-drives frame renders whose job was lost; a stale job does nothing", async () => {
    const h = await start();
    let dropping = true;
    const add = h.deps.queues.add.bind(h.deps.queues);
    vi.spyOn(h.deps.queues, "add").mockImplementation((name, data, options) =>
      dropping && name === JOB.adaptRender
        ? Promise.reject(new Error("Redis lost the job"))
        : add(name, data, options),
    );
    const seeded = await seedThreePlatformPlan(h, [{ type: "STATIC" }]);
    await apiFor(h, seeded.cookie)("POST", `/v1/task-graphs/${seeded.graphId}/approve`, {});
    const post = await testDb().post.findFirstOrThrow({ where: { campaignId: seeded.campaignId } });
    const adapt = await h.waitFor(async () => {
      const task = await testDb().agentTask.findFirst({
        where: { postId: post.id, action: "adapt" },
      });
      return task?.status === "WAITING" ? task : null;
    });
    const queued = await testDb().asset.findMany({ where: { role: "VARIANT_FRAME" } });
    expect(queued.map((frame) => frame.status)).toEqual(["QUEUED", "QUEUED", "QUEUED"]);

    dropping = false;
    h.clock.advance(10 * MINUTE_MS);
    await h.runTick("tick.sweeper");
    await waitForStatus(h, post.id, "PENDING_APPROVAL");
    expect((await testDb().agentTask.findUniqueOrThrow({ where: { id: adapt.id } })).status).toBe(
      "SUCCEEDED",
    );

    // A late job for a version no longer current (a re-cut made the next one) changes nothing.
    const [frame] = await frameRows(queued[0]!.variantId!);
    const before = await testDb().asset.findMany({ orderBy: { id: "asc" } });
    await renderAdaptFrame(
      h.deps,
      { taskId: adapt.id, variantId: frame!.variantId!, position: 0, version: frame!.version + 1 },
      { isLast: true },
    );
    expect(await testDb().asset.findMany({ orderBy: { id: "asc" } })).toEqual(before);
  });
});

describe("video variants", () => {
  it("wait for their video: an assembly settles the adapt task, a failed one escalates it", async () => {
    // An assembler that never answers until the test lets it go, so the task keeps waiting.
    let release: (() => void) | undefined;
    const held = new Promise<never>((_resolve, reject) => {
      release = () => reject(new VideoAssemblyError("held by the test", { retryable: false }));
    });
    held.catch(() => undefined);
    const assembler: VideoAssembler = { name: "noop", assemble: () => held };
    const h = await start({ videoAssembler: assembler });
    try {
      const seeded = await seedThreePlatformPlan(h, [
        { type: "REEL", platforms: ["TIKTOK", "INSTAGRAM"] },
      ]);
      await apiFor(h, seeded.cookie)("POST", `/v1/task-graphs/${seeded.graphId}/approve`, {});
      const post = await testDb().post.findFirstOrThrow({
        where: { campaignId: seeded.campaignId },
      });
      const variants = await h.waitFor(async () => {
        const rows = await testDb().postVariant.findMany({
          where: { postId: post.id },
          include: { frames: { where: { role: "VARIANT_FRAME", isCurrent: true } } },
        });
        return rows.length === 2 &&
          rows.every(
            (row) => row.frames.length > 0 && row.frames.every((f) => f.status === "READY"),
          )
          ? rows
          : null;
      }, 45_000);
      const adapt = await testDb().agentTask.findFirstOrThrow({
        where: { postId: post.id, action: "adapt" },
      });
      expect(adapt.status).toBe("WAITING");

      // One variant fails to assemble: the task goes to people.
      const [tiktok, instagram] = [
        variants.find((row) => row.platform === "TIKTOK")!,
        variants.find((row) => row.platform === "INSTAGRAM")!,
      ];
      await onVariantAssembled(h.deps, tiktok.id, { ok: false, reason: "ffmpeg exited with 1" });
      const escalated = await testDb().agentTask.findUniqueOrThrow({ where: { id: adapt.id } });
      expect(escalated.status).toBe("ESCALATED");
      expect(escalated.error).toBe(
        "Adapter (adapt, p1) couldn't assemble the TikTok video of p1 (ffmpeg exited with 1).",
      );

      // A retry cuts the variants again; this time both videos are stored and the task settles.
      await apiFor(h, seeded.cookie)("POST", `/v1/agent-tasks/${adapt.id}/resolve`, {
        action: "retry",
      });
      const recut = await h.waitFor(async () => {
        const rows = await testDb().postVariant.findMany({
          where: { postId: post.id },
          include: {
            frames: {
              where: { role: "VARIANT_FRAME", isCurrent: true },
              orderBy: { position: "asc" },
            },
          },
        });
        return rows.every(
          (row) =>
            row.frames.length > 0 &&
            row.frames.every((f) => f.version === 2 && f.status === "READY"),
        )
          ? rows
          : null;
      }, 45_000);
      for (const variant of recut) {
        const first = await testDb().asset.findUniqueOrThrow({
          where: { id: variant.frames[0]!.parentAssetId! },
        });
        const video: StoredVariantVideo = {
          assembler: "noop",
          storageKey: first.storageKey,
          url: first.url,
          posterKey: null,
          posterUrl: first.url,
          durationSec: 3,
          overlaysBurned: false,
          clipAssetIds: variant.frames.map((frame) => frame.parentAssetId!),
        };
        await testDb().postVariant.update({
          where: { id: variant.id },
          data: { overlay: { video } },
        });
        await onVariantAssembled(h.deps, variant.id, { ok: true });
      }
      expect(instagram.platform).toBe("INSTAGRAM");
      await waitForStatus(h, post.id, "PENDING_APPROVAL");
      expect((await testDb().agentTask.findUniqueOrThrow({ where: { id: adapt.id } })).status).toBe(
        "SUCCEEDED",
      );
      await expectRoundCoversPost(post.id);
    } finally {
      release?.();
    }
  });
});
