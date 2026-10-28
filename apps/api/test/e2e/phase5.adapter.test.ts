import { MockLlm, type LlmClient, type LlmRequest, type LlmResponse } from "@enmo/agents";
import type { Client, PostVariant, User } from "@enmo/db";
import {
  NoopAssembler,
  renderPlaceholder,
  VideoAssemblyError,
  type VideoAssembleRequest,
  type VideoAssembleResult,
  type VideoAssembler,
} from "@enmo/providers";
import {
  AdapterInput,
  AdapterOutput,
  CopywriterOutput,
  DEFAULT_VISUAL_STYLE,
  FORMAT_PIXELS,
  PostVariantOverlay,
  VariantFrameParams,
  variantTextOf,
  type AlertPayload,
  type AssetDto,
  type ManagerQaOutput,
  type PostDto,
  type StoredVariantVideo,
} from "@enmo/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { JOB, jobIds } from "../../src/jobs/queues";
import { FakeClock, MINUTE_MS } from "../../src/lib/clock";
import { currentContentHash } from "../../src/orchestrator/approval-round";
import { EventBatch } from "../../src/orchestrator/events";
import {
  adaptBasisOf,
  adapterMastersOf,
  writeVariantPlan,
} from "../../src/orchestrator/variant-plan";
import { onVariantAssembled, renderAdaptFrame } from "../../src/orchestrator/variants";
import { nextUtcMidnight, utcDay, utcDayStart } from "../../src/services/budget";
import { browserHeaders } from "../helpers/app";
import { sessionCookieFor } from "../helpers/auth";
import { testDb } from "../helpers/db";
import { createAsset, createClient, createUser, createVariantFrame } from "../helpers/factories";
import { startHarness, type Harness, type HarnessOptions } from "../helpers/harness";
import { seedPublishPost } from "../helpers/publish-fixtures";
import {
  apiFor,
  approvePost,
  eventsOfType,
  jobsOf,
  runToApproval as runMetaPlanToApproval,
  seedMetaPlan,
  tickAt,
  waitForJobs,
  waitForPostStatus,
  type SeededMetaPlan,
} from "./phase4.fixtures";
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
 *     changes the frames' words, re-cuts the variants and reopens the approval they changed; a
 *     re-cut reel's round catches up with its videos once they are assembled (re-hashed when
 *     nobody decided on it yet, reopened when someone approved it before the video existed), so
 *     the approved post publishes; an edit of the caption alone moves the variants' text with it;
 *   - frames that won't render escalate the adapt task, and a retry cuts them again;
 *   - the sweeper re-drives frame renders whose job was lost (only once they are stale); stale
 *     jobs do nothing; a video whose assembly gave up for good isn't queued again;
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

    const chain = inChainOrder(
      await testDb().agentTask.findMany({ where: { postId, revision: 1 } }),
    );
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

    const tasks = inChainOrder(await testDb().agentTask.findMany({ where: { postId } }));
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
    const chain = inChainOrder(
      await testDb().agentTask.findMany({ where: { postId, revision: 1 } }),
    );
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
      // A carousel has no motion design.
      design: null,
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

  it("cuts a video variant again when the script is retimed, unless its video is a take as rendered", async () => {
    const h = await start();
    const { postId } = await runToApproval(h, [{ type: "REEL", platforms: ["INSTAGRAM"] }]);
    const db = testDb();
    const post = await db.post.findUniqueOrThrow({ where: { id: postId } });
    const adapt = await db.agentTask.findFirstOrThrow({ where: { postId, action: "adapt" } });
    const plan = AdapterOutput.parse(adapt.output);
    const copy = CopywriterOutput.parse(post.copy);
    const script = copy.script!;
    expect(script.scenes.length).toBeGreaterThan(1);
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
    const masters = await adapterMastersOf(db, postId);
    const [variant] = await db.postVariant.findMany({ where: { postId } });
    const overlayOf = async () =>
      PostVariantOverlay.parse(
        (await db.postVariant.findUniqueOrThrow({ where: { id: variant!.id } })).overlay,
      );
    // The Designer's spec the reel was planned with (ADR-0005): the plan carries it on.
    const design = (await overlayOf()).design;
    expect(design).not.toBeNull();
    const write = (plannedCopy: CopywriterOutput, planned = design) =>
      db.$transaction((tx) =>
        writeVariantPlan(
          tx,
          { post, copy: plannedCopy, masters, plan, taskId: adapt.id, design: planned },
          new EventBatch(),
        ),
      );

    // The noop assembler's video is scene 0's take as rendered: no retiming changes it.
    expect(await write(retimed)).toEqual([]);
    // The variant says what it was planned from: the masters and the words, not the timings.
    expect((await overlayOf()).cutFrom).toBe(adaptBasisOf(masters, copy));

    // A video joined from the scenes (ffmpeg) holds each clip for its scene: kept while it is
    // timed as the script is, cut and assembled again once the script is retimed.
    const stored = await overlayOf();
    const joined: StoredVariantVideo = {
      ...stored.video!,
      assembler: "ffmpeg",
      overlaysBurned: true,
      clipDurationsSec: script.scenes.map((scene) => scene.durationSec),
    };
    await db.postVariant.update({
      where: { id: variant!.id },
      data: { overlay: JSON.parse(JSON.stringify({ ...stored, video: joined })) as object },
    });
    expect(await write(copy)).toEqual([]);
    const created = await write(retimed);
    expect(created).toHaveLength(script.scenes.length);
    expect(created.every((frame) => frame.version === 2)).toBe(true);
    expect((await overlayOf()).video).toBeNull();

    // A new design needs a new render: the same frames and timing are cut again when the spec
    // the plan carries differs from the one the variant's video was rendered with. (The new
    // frames are rendered and the video assembled from them first, as the loop would.)
    await db.asset.updateMany({
      where: { id: { in: created.map((frame) => frame.id) } },
      data: { status: "READY" },
    });
    const retimedVideo: StoredVariantVideo = {
      ...joined,
      clipDurationsSec: retimed.script!.scenes.map((scene) => scene.durationSec),
    };
    const current = await overlayOf();
    await db.postVariant.update({
      where: { id: variant!.id },
      data: {
        overlay: JSON.parse(JSON.stringify({ ...current, video: retimedVideo })) as object,
      },
    });
    expect(await write(retimed)).toEqual([]);
    const redesigned = {
      ...design!,
      spec: { ...design!.spec, notes: "Another take on the motion: tighter cards." },
    };
    const recut = await write(retimed, redesigned);
    expect(recut).toHaveLength(script.scenes.length);
    expect(recut.every((frame) => frame.version === 3)).toBe(true);
    const after = await overlayOf();
    expect(after.video).toBeNull();
    expect(after.design?.spec.notes).toBe("Another take on the motion: tighter cards.");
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

/**
 * A post's tasks in the order they run: revision by revision, each task after those it waits on.
 * Not by createdAt alone: a chain's tasks are written a millisecond or less apart in one
 * transaction, so their createdAt can tie, or run backwards when the machine's clock steps back.
 */
function inChainOrder<
  T extends { id: string; dependsOn: string[]; revision: number; createdAt: Date },
>(tasks: readonly T[]): T[] {
  const ids = new Set(tasks.map((task) => task.id));
  const queue = [...tasks].sort(
    (a, b) => a.revision - b.revision || a.createdAt.getTime() - b.createdAt.getTime(),
  );
  const placed = new Set<string>();
  const ordered: T[] = [];
  for (;;) {
    const next = queue.find(
      (task) =>
        !placed.has(task.id) && task.dependsOn.every((id) => !ids.has(id) || placed.has(id)),
    );
    if (!next) return ordered;
    placed.add(next.id);
    ordered.push(next);
  }
}

/** Every round of the post, oldest first, as [round, status]. */
async function roundsOf(postId: string) {
  const rounds = await testDb().approvalRequest.findMany({
    where: { postId },
    orderBy: { round: "asc" },
  });
  return rounds.map((round) => [round.round, round.status]);
}

/** The latest round, once it covers exactly what the post shows. */
function waitForCoveringRound(h: Harness, postId: string) {
  return h.waitFor(async () => {
    const latest = await testDb().approvalRequest.findFirst({
      where: { postId },
      orderBy: { round: "desc" },
    });
    return latest?.status === "PENDING" &&
      latest.contentHash === (await currentContentHash(testDb(), postId))
      ? latest
      : null;
  }, 45_000);
}

/** MockLlm, running `onAdapt` (once) inside the next ADAPTER.adapt call, before it answers. */
class AdaptHookLlm implements LlmClient {
  readonly provider = "mock" as const;
  readonly #mock = new MockLlm();
  readonly model = this.#mock.model;
  onAdapt: (() => Promise<void>) | null = null;

  async complete(request: LlmRequest): Promise<LlmResponse> {
    const hook = this.onAdapt;
    if (hook && request.meta.agent === "ADAPTER" && request.meta.action === "adapt") {
      this.onAdapt = null;
      await hook();
    }
    return this.#mock.complete(request);
  }
}

/** The overlay words of every frame of the post cut after the seeded one (version 1). */
async function recutWords(postId: string): Promise<Set<string | null>> {
  const frames = await testDb().asset.findMany({
    where: { postId, role: "VARIANT_FRAME", version: { gt: 1 } },
  });
  return new Set(
    frames.map((frame) => VariantFrameParams.parse(frame.params).overlay?.text ?? null),
  );
}

describe("re-adapting outside any plan", () => {
  it("re-cuts the frames from a Vault take that replaced the master, and opens approval only on them", async () => {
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

    // The new take called the approval off: no round ever covered frames of the take it replaced,
    // and the next one opened once the frames cut from the new take were in.
    const round = await waitForCoveringRound(h, seeded.postId);
    expect(round.round).toBe(2);
    expect(await roundsOf(seeded.postId)).toEqual([
      [1, "CANCELLED"],
      [2, "PENDING"],
    ]);
    const post = await waitForStatus(h, seeded.postId, "PENDING_APPROVAL");
    const dto: PostDto = await apiFor(h, seeded.cookie)("GET", `/v1/posts/${seeded.postId}`);
    for (const variant of dto.variants) {
      await expectNativeFrames(h, post, variant, [replaced]);
    }
  });

  it("re-cuts the frames when a copy edit changes their words, with no round on the old ones meanwhile", async () => {
    const h = await start();
    const seeded = await seedUnplannedPost(h);
    const post = await testDb().post.findUniqueOrThrow({ where: { id: seeded.postId } });
    const copy = CopywriterOutput.parse(post.copy);
    const edited = await apiFor(h, seeded.cookie)<PostDto>(
      "PATCH",
      `/v1/posts/${seeded.postId}/copy`,
      { copy: { ...copy, onScreenText: "Cold, finally." } },
    );
    // The edit calls the approval off and opens none: the frames still show the old words.
    expect(edited.status).toBe("PENDING_APPROVAL");
    expect(edited.currentApproval).toMatchObject({ round: 1, status: "CANCELLED" });
    await waitForFrameVersion(h, seeded.postId, 2);
    await waitForCoveringRound(h, seeded.postId);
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
    expect(await roundsOf(seeded.postId)).toEqual([
      [1, "CANCELLED"],
      [2, "PENDING"],
    ]);
  });

  it("moves the variants' caption and hashtags with an edit that leaves the frames' words alone", async () => {
    const h = await start();
    const seeded = await seedUnplannedPost(h);
    const db = testDb();
    const before = await framesByPlatform(seeded.postId);
    const copy = CopywriterOutput.parse(
      (await db.post.findUniqueOrThrow({ where: { id: seeded.postId } })).copy,
    );
    const edited: CopywriterOutput = {
      ...copy,
      hashtags: ["#ColdBrew"],
      platformCaptions: copy.platformCaptions.map((entry) => ({
        ...entry,
        caption: `${entry.caption} Now with oat milk.`,
      })),
    };
    await apiFor(h, seeded.cookie)("PATCH", `/v1/posts/${seeded.postId}/copy`, { copy: edited });

    // No re-cut: the frames stay as they are, and the variants carry the edited text right away.
    expect(await framesByPlatform(seeded.postId)).toEqual(before);
    const dto: PostDto = await apiFor(h, seeded.cookie)("GET", `/v1/posts/${seeded.postId}`);
    for (const variant of dto.variants) {
      const text = variantTextOf(edited, variant.platform);
      expect(text.caption).toContain("Now with oat milk.");
      expect({ caption: variant.caption, hashtags: variant.hashtags }).toEqual(text);
    }
    // The round the edit reopened covers that text: the publish guard lets it through as it is.
    const rounds = await db.approvalRequest.findMany({
      where: { postId: seeded.postId },
      orderBy: { round: "asc" },
    });
    expect(rounds.map((round) => round.status)).toEqual(["CANCELLED", "PENDING"]);
    await expectRoundCoversPost(seeded.postId);
  });

  it("plans again when the post changed while the Adapter planned, never writing the older words", async () => {
    const llm = new AdaptHookLlm();
    const h = await start({ llm });
    const seeded = await seedUnplannedPost(h);
    const db = testDb();
    const api = apiFor(h, seeded.cookie);
    const copy = CopywriterOutput.parse(
      (await db.post.findUniqueOrThrow({ where: { id: seeded.postId } })).copy,
    );
    // While the Adapter plans the first edit's words, a second edit of them commits.
    llm.onAdapt = async () => {
      await api("PATCH", `/v1/posts/${seeded.postId}/copy`, {
        copy: { ...copy, onScreenText: "Second, colder." },
      });
    };
    await api("PATCH", `/v1/posts/${seeded.postId}/copy`, {
      copy: { ...copy, onScreenText: "First, cold." },
    });
    await waitForCoveringRound(h, seeded.postId);
    await waitForFrameVersion(h, seeded.postId, 2);

    // The plan made from the first words was never written: every frame cut since carries the
    // words the post has, in one new version (each state is cut once, however many re-cuts ran),
    // and the round covers exactly that.
    expect(await recutWords(seeded.postId)).toEqual(new Set(["Second, colder."]));
    expect(
      await db.asset.count({ where: { postId: seeded.postId, role: "VARIANT_FRAME", version: 3 } }),
    ).toBe(0);
    const runs = await db.agentRun.findMany({
      where: { agent: "ADAPTER", action: "adapt", outcome: "OK" },
    });
    const planned = runs.map((run) => AdapterInput.parse(run.inputSnapshot).copy.onScreenText);
    expect(new Set(planned)).toEqual(new Set(["First, cold.", "Second, colder."]));
    await expectRoundCoversPost(seeded.postId);
    expect(await roundsOf(seeded.postId)).toEqual([
      [1, "CANCELLED"],
      [2, "PENDING"],
    ]);
  });

  it("keeps a caption edit made while a re-cut plans: the variants go out with the copy the post has", async () => {
    const llm = new AdaptHookLlm();
    const h = await start({ llm });
    const seeded = await seedUnplannedPost(h);
    const db = testDb();
    const api = apiFor(h, seeded.cookie);
    const copy = CopywriterOutput.parse(
      (await db.post.findUniqueOrThrow({ where: { id: seeded.postId } })).copy,
    );
    const words: CopywriterOutput = { ...copy, onScreenText: "Cold, finally." };
    const captioned: CopywriterOutput = {
      ...words,
      platformCaptions: words.platformCaptions.map((entry) => ({
        ...entry,
        caption: `${entry.caption} Now with oat milk.`,
      })),
    };
    llm.onAdapt = async () => {
      await api("PATCH", `/v1/posts/${seeded.postId}/copy`, { copy: captioned });
    };
    await api("PATCH", `/v1/posts/${seeded.postId}/copy`, { copy: words });
    await waitForFrameVersion(h, seeded.postId, 2);
    await waitForCoveringRound(h, seeded.postId);

    const dto: PostDto = await api("GET", `/v1/posts/${seeded.postId}`);
    expect(dto.copy).toEqual(captioned);
    for (const variant of dto.variants) {
      expect({ caption: variant.caption, hashtags: variant.hashtags }).toEqual(
        variantTextOf(captioned, variant.platform),
      );
      expect(variant.frames[0]!.overlay?.text).toBe("Cold, finally.");
    }
    await expectRoundCoversPost(seeded.postId);
  });

  it("finishes a re-cut whose job was lost: the sweeper queues it again, and no round opens meanwhile", async () => {
    // A clock at the real time: the sweeper compares it with the rows' updatedAt, which Postgres
    // stamps from the wall clock.
    const h = await start({ clock: new FakeClock() });
    let dropping = true;
    const add = h.deps.queues.add.bind(h.deps.queues);
    const adds = vi
      .spyOn(h.deps.queues, "add")
      .mockImplementation((name, data, options) =>
        dropping && name === JOB.variantReAdapt
          ? Promise.reject(new Error("Redis lost the job"))
          : add(name, data, options),
      );
    const seeded = await seedUnplannedPost(h);
    const take = await apiFor(h, seeded.cookie)<AssetDto>(
      "POST",
      `/v1/assets/${seeded.masterId}/regenerate`,
      { instruction: "Closer on the glass." },
    );
    // The new take goes up (a worker dying right after that commit loses the re-cut the same way).
    await h.waitFor(async () => {
      const row = await testDb().asset.findUniqueOrThrow({ where: { id: take.id } });
      return row.isCurrent ? row : null;
    }, 45_000);
    const reCuts = () => adds.mock.calls.filter(([name]) => name === JOB.variantReAdapt);
    await h.waitFor(() => Promise.resolve(reCuts().length > 0 ? true : null));

    // The approval stays held: nothing can approve frames of the take the post no longer shows.
    const post = await testDb().post.findUniqueOrThrow({ where: { id: seeded.postId } });
    expect(post.status).toBe("PENDING_APPROVAL");
    expect(await roundsOf(seeded.postId)).toEqual([[1, "CANCELLED"]]);
    const stale = await framesByPlatform(seeded.postId);
    for (const platform of PLATFORMS) {
      expect(stale[platform]).toEqual([
        expect.objectContaining({ version: 1, source: seeded.masterId }),
      ]);
    }

    // Not stale yet: its job may still be on the way, so the sweep leaves it alone.
    dropping = false;
    const attempted = reCuts().length;
    await h.runTick("tick.sweeper");
    expect(reCuts()).toHaveLength(attempted);

    h.clock.advance(10 * MINUTE_MS);
    await h.runTick("tick.sweeper");
    expect(reCuts().at(-1)![1]).toEqual({ postId: seeded.postId, reason: "outOfStep" });
    const frames = await waitForFrameVersion(h, seeded.postId, 2);
    for (const platform of PLATFORMS) {
      expect(frames[platform]).toEqual([expect.objectContaining({ version: 2, source: take.id })]);
    }
    const round = await waitForCoveringRound(h, seeded.postId);
    expect(round.round).toBe(2);

    // In step and approvable now: a later sweep has nothing to do.
    const settled = reCuts().length;
    h.clock.advance(10 * MINUTE_MS);
    await h.runTick("tick.sweeper");
    expect(reCuts()).toHaveLength(settled);
  });

  it("opens no round while the re-cut frames render; the last one in opens it", async () => {
    const h = await start({ clock: new FakeClock() });
    let dropping = true;
    const add = h.deps.queues.add.bind(h.deps.queues);
    vi.spyOn(h.deps.queues, "add").mockImplementation((name, data, options) =>
      dropping && name === JOB.adaptRender
        ? Promise.reject(new Error("Redis lost the job"))
        : add(name, data, options),
    );
    const seeded = await seedUnplannedPost(h);
    const copy = CopywriterOutput.parse(
      (await testDb().post.findUniqueOrThrow({ where: { id: seeded.postId } })).copy,
    );
    await apiFor(h, seeded.cookie)("PATCH", `/v1/posts/${seeded.postId}/copy`, {
      copy: { ...copy, onScreenText: "Cold, finally." },
    });
    const queued = await h.waitFor(async () => {
      const frames = await testDb().asset.findMany({
        where: { postId: seeded.postId, role: "VARIANT_FRAME", isCurrent: true, version: 2 },
      });
      return frames.length === PLATFORMS.length ? frames : null;
    }, 45_000);
    expect(queued.map((frame) => frame.status)).toEqual(PLATFORMS.map(() => "QUEUED"));
    // Planned from what the post shows, but not rendered: still nothing to approve.
    expect(await roundsOf(seeded.postId)).toEqual([[1, "CANCELLED"]]);
    const approvals = await apiFor(h, seeded.cookie)<{ items: { postId: string }[] }>(
      "GET",
      "/v1/approvals",
    );
    expect(approvals.items.filter((item) => item.postId === seeded.postId)).toEqual([]);

    // The renders come in (the sweeper re-drives the lost jobs); the last opens the round.
    dropping = false;
    h.clock.advance(10 * MINUTE_MS);
    await h.runTick("tick.sweeper");
    await waitForFrameVersion(h, seeded.postId, 2);
    const round = await waitForCoveringRound(h, seeded.postId);
    expect(round.round).toBe(2);
  });
});

describe("re-adapting a reel outside any plan", () => {
  /**
   * A REEL on every platform run through the pipeline to approval, then left without its plan
   * (no task refers to it any more), as a post outside any plan is.
   */
  async function unplannedReel(h: Harness) {
    const seeded = await seedMetaPlan(h, { platforms: [...PLATFORMS], types: ["REEL"] });
    const [planned] = await runMetaPlanToApproval(h, seeded);
    await testDb().agentTask.updateMany({
      where: { postId: planned!.id },
      data: { postId: null },
    });
    const post = await testDb().post.findUniqueOrThrow({ where: { id: planned!.id } });
    return { seeded, postId: post.id, copy: CopywriterOutput.parse(post.copy) };
  }

  /** The copy with new words on its first scene: every variant's frames are cut again. */
  function newSceneWords(copy: CopywriterOutput): CopywriterOutput {
    const script = copy.script!;
    return {
      ...copy,
      script: {
        ...script,
        scenes: script.scenes.map((scene, index) =>
          index === 0 ? { ...scene, overlayText: "Iced, at last." } : scene,
        ),
      },
    };
  }

  /** Every variant cut as `version`, rendered, with its video assembled from those frames. */
  function waitForVideos(h: Harness, postId: string, version: number) {
    return h.waitFor(async () => {
      const variants = await testDb().postVariant.findMany({
        where: { postId },
        include: {
          frames: {
            where: { role: "VARIANT_FRAME", isCurrent: true },
            orderBy: { position: "asc" },
          },
        },
      });
      const done =
        variants.length === PLATFORMS.length &&
        variants.every((variant) => {
          const video = PostVariantOverlay.parse(variant.overlay).video;
          return (
            variant.frames.length > 0 &&
            variant.frames.every(
              (frame) => frame.version === version && frame.status === "READY",
            ) &&
            video?.clipAssetIds.join() === variant.frames.map((f) => f.parentAssetId).join()
          );
        });
      return done ? variants : null;
    }, 45_000);
  }

  async function publishAll(h: Harness, seeded: SeededMetaPlan, postId: string) {
    await approvePost(h, seeded, postId);
    await waitForPostStatus(h, postId, "SCHEDULED");
    const jobs = Object.values(await jobsOf(postId));
    expect(jobs).toHaveLength(PLATFORMS.length);
    const last = Math.max(...jobs.map((job) => job.scheduledFor.getTime()));
    await tickAt(h, new Date(last).toISOString());
    return waitForJobs(h, postId, "PUBLISHED", PLATFORMS);
  }

  it("opens the round once the re-cut videos exist, and the approved post publishes", async () => {
    const h = await start();
    const { seeded, postId, copy } = await unplannedReel(h);
    await apiFor(h, seeded.cookie)("PATCH", `/v1/posts/${postId}/copy`, {
      copy: newSceneWords(copy),
    });
    await waitForVideos(h, postId, 2);
    const round = await waitForCoveringRound(h, postId);
    // The only round since the edit opened on the re-cut frames with their videos.
    expect(round).toMatchObject({ round: 2, status: "PENDING" });
    expect(await roundsOf(postId)).toEqual([
      [1, "CANCELLED"],
      [2, "PENDING"],
    ]);

    // What was approved is what goes out: the guard lets every platform's video through.
    const published = await publishAll(h, seeded, postId);
    for (const platform of PLATFORMS) {
      expect(published[platform]).toMatchObject({ status: "PUBLISHED", lastError: null });
    }
    await waitForPostStatus(h, postId, "LIVE");
  }, 180_000);

  it("calls off an approved reel's publishing and offers no round until its re-cut videos exist", async () => {
    /** The NoopAssembler, held while `hold` is set so the test can act before a video exists. */
    class HeldAssembler implements VideoAssembler {
      readonly name = "noop" as const;
      readonly #noop = new NoopAssembler();
      hold: Promise<void> | null = null;
      async assemble(request: VideoAssembleRequest): Promise<VideoAssembleResult> {
        await this.hold;
        return this.#noop.assemble(request);
      }
    }
    const assembler = new HeldAssembler();
    const h = await start({ videoAssembler: assembler });
    const { seeded, postId, copy } = await unplannedReel(h);
    const approved = await approvePost(h, seeded, postId);
    await waitForPostStatus(h, postId, "SCHEDULED");
    expect(Object.values(await jobsOf(postId))).toHaveLength(PLATFORMS.length);

    let release = () => {};
    assembler.hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    await apiFor(h, seeded.cookie)("PATCH", `/v1/posts/${postId}/copy`, {
      copy: newSceneWords(copy),
    });
    // The frames are cut and rendered; their videos aren't assembled yet.
    await h.waitFor(async () => {
      const frames = await testDb().asset.findMany({
        where: { postId, role: "VARIANT_FRAME", isCurrent: true },
      });
      return frames.length > 0 && frames.every((f) => f.version === 2 && f.status === "READY");
    }, 45_000);
    // Nothing scheduled goes out on content its approval never saw, and nothing can be approved
    // until the post is whole: no round is open, and the approved one takes no decision.
    for (const job of Object.values(await jobsOf(postId))) expect(job.status).toBe("CANCELLED");
    expect(await roundsOf(postId)).toEqual([[1, "CANCELLED"]]);
    expect((await testDb().post.findUniqueOrThrow({ where: { id: postId } })).status).toBe(
      "PENDING_APPROVAL",
    );
    const decision = await h.app.inject({
      method: "POST",
      url: `/v1/approvals/${approved.id}/decision`,
      headers: browserHeaders(seeded.cookie),
      payload: { decision: "APPROVE" },
    });
    expect(decision.statusCode, decision.body).toBe(409);

    release();
    await waitForVideos(h, postId, 2);
    const round = await waitForCoveringRound(h, postId);
    expect(round).toMatchObject({ round: 2, status: "PENDING" });
    const published = await publishAll(h, seeded, postId);
    for (const platform of PLATFORMS) expect(published[platform]!.status).toBe("PUBLISHED");
  }, 180_000);
});

describe("when the Adapter has nothing to cut, or can't cut", () => {
  it("fails an adapt task whose post has no rendered take to cut from", async () => {
    const h = await start();
    const { seeded, postId } = await runToApproval(h, [{ type: "STATIC" }]);
    const db = testDb();
    // The post's takes are gone by the time the Adapter cuts again (a copy edit of the words).
    await db.asset.updateMany({ where: { postId, role: "SHOT" }, data: { status: "FAILED" } });
    const copy = CopywriterOutput.parse(
      (await db.post.findUniqueOrThrow({ where: { id: postId } })).copy,
    );
    await apiFor(h, seeded.cookie)("PATCH", `/v1/posts/${postId}/copy`, {
      copy: { ...copy, onScreenText: "Cold, finally." },
    });
    const failed = await h.waitFor(async () => {
      const task = await db.agentTask.findFirst({
        where: { postId, action: "adapt", revision: 1 },
      });
      return task?.status === "FAILED" ? task : null;
    }, 45_000);
    expect(failed.error).toContain("has no rendered take to cut the platform frames from.");
    // No frame was cut: the variants keep what they had.
    expect(
      await db.asset.count({ where: { postId, role: "VARIANT_FRAME", version: { gt: 1 } } }),
    ).toBe(0);
    expect(
      await db.agentRun.count({ where: { agent: "ADAPTER", action: "adapt", taskId: failed.id } }),
    ).toBe(0);
  });

  it("finishes an adapt task at once when no platform of the post takes its type", async () => {
    const h = await start();
    // A story only for TikTok, which has no stories: nothing to cut, nothing publishes it.
    const { postId } = await runToApproval(h, [{ type: "STORY", platforms: ["TIKTOK"] }]);
    const db = testDb();
    const adapt = await db.agentTask.findFirstOrThrow({ where: { postId, action: "adapt" } });
    expect(adapt).toMatchObject({ status: "SUCCEEDED", output: null });
    expect(await db.agentRun.count({ where: { agent: "ADAPTER" } })).toBe(0);
    expect(await db.postVariant.count({ where: { postId, frames: { some: {} } } })).toBe(0);
    await expectRoundCoversPost(postId);
  });

  it("keeps the previous frames of a post outside any plan when the Adapter escalates, with an alert", async () => {
    const h = await start({ env: { MOCK_LLM_FAULTS: "ADAPTER.adapt:invalid*3" } });
    const seeded = await seedUnplannedPost(h);
    const copy = CopywriterOutput.parse(
      (await testDb().post.findUniqueOrThrow({ where: { id: seeded.postId } })).copy,
    );
    const before = await framesByPlatform(seeded.postId);
    await apiFor(h, seeded.cookie)("PATCH", `/v1/posts/${seeded.postId}/copy`, {
      copy: { ...copy, onScreenText: "Cold, finally." },
    });
    const [alert] = await h.waitFor(async () => {
      const alerts = (await eventsOfType<AlertPayload>("alert")).filter(
        (candidate) => candidate.entityType === "Post" && candidate.entityId === seeded.postId,
      );
      return alerts.length > 0 ? alerts : null;
    }, 45_000);
    expect(alert!.message).toMatch(
      /^The Adapter couldn't cut p1's platform frames again after its copy was edited: .+\. The post keeps its previous frames\.$/,
    );
    // People were told; the post goes back to approval on the frames it has.
    const round = await waitForCoveringRound(h, seeded.postId);
    expect(round.round).toBe(2);
    expect(await framesByPlatform(seeded.postId)).toEqual(before);
  });

  it("defers a re-cut the daily token budget stops until just after UTC midnight", async () => {
    const h = await start();
    const seeded = await seedUnplannedPost(h);
    const db = testDb();
    const copy = CopywriterOutput.parse(
      (await db.post.findUniqueOrThrow({ where: { id: seeded.postId } })).copy,
    );
    const day = utcDayStart(h.clock.now());
    const cap = BigInt(h.deps.config.DAILY_TOKEN_CAP);
    await db.tokenUsage.upsert({
      where: { day },
      create: { day, inputTokens: cap, outputTokens: 0n, calls: 1 },
      update: { inputTokens: cap },
    });
    await apiFor(h, seeded.cookie)("PATCH", `/v1/posts/${seeded.postId}/copy`, {
      copy: { ...copy, onScreenText: "Cold, finally." },
    });
    const resumeAt = nextUtcMidnight(h.clock.now());
    const deferred = await h.waitFor(
      () =>
        h.deps.queues
          .queue("agents")
          .getJob(jobIds.variantReAdapt({ postId: seeded.postId }, `budget-${utcDay(resumeAt)}`)),
      30_000,
    );
    expect(await deferred.isDelayed()).toBe(true);
    expect(deferred.data).toEqual({ postId: seeded.postId, reason: "copyEdited" });
    // Meanwhile nothing is approvable on the old words.
    expect(await roundsOf(seeded.postId)).toEqual([[1, "CANCELLED"]]);

    // The day rolls over: the re-cut runs and the round opens on the new frames.
    await db.tokenUsage.update({ where: { day }, data: { inputTokens: 0n } });
    await deferred.promote();
    await waitForFrameVersion(h, seeded.postId, 2);
    const round = await waitForCoveringRound(h, seeded.postId);
    expect(round.round).toBe(2);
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
    // The alert's row is written once the hand-off has committed, just after the task shows it.
    const alert = await h.waitFor(async () =>
      (await eventsOfType<AlertPayload>("alert")).find(
        (candidate) => candidate.entityType === "AgentTask" && candidate.entityId === adapt.id,
      ),
    );
    expect(alert).toMatchObject({ kind: "escalated" });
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
  it("re-drives frame renders whose job was lost once they are stale; a stale job does nothing", async () => {
    // A clock at the real time: the sweeper compares it with the rows' updatedAt, which Postgres
    // stamps from the wall clock.
    const h = await start({ clock: new FakeClock() });
    let dropping = true;
    const add = h.deps.queues.add.bind(h.deps.queues);
    const adds = vi
      .spyOn(h.deps.queues, "add")
      .mockImplementation((name, data, options) =>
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
    // The renders are queued after the commit that made the task wait, so the rows can be seen
    // before every enqueue has been tried: Redis comes back only once all three were lost.
    const rendersQueued = () => adds.mock.calls.filter(([name]) => name === JOB.adaptRender).length;
    await h.waitFor(() => rendersQueued() >= queued.length);

    // Not stale yet: their jobs may still be on the way, so the sweep leaves them alone.
    dropping = false;
    const attempted = rendersQueued();
    await h.runTick("tick.sweeper");
    expect(rendersQueued()).toBe(attempted);
    expect(
      (await testDb().asset.findMany({ where: { role: "VARIANT_FRAME" } })).map((f) => f.status),
    ).toEqual(["QUEUED", "QUEUED", "QUEUED"]);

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

describe("a reel without video assembly", () => {
  it("renders a first take too short to go out alone again, and the revised reel publishes", async () => {
    /**
     * MockLlm, except that the first draft's scene 0 runs 2.5s (the hook still lands in it), and
     * its revision lengthens scene 0 to 3s while every word the frames carry stays as it was.
     */
    class ShortFirstSceneLlm implements LlmClient {
      readonly provider = "mock" as const;
      readonly #mock = new MockLlm();
      readonly model = this.#mock.model;
      #draft: CopywriterOutput | null = null;

      async complete(request: LlmRequest): Promise<LlmResponse> {
        const response = await this.#mock.complete(request);
        const { agent, action } = request.meta;
        if (agent !== "COPYWRITER" || action !== "write") return response;
        const tenths = (seconds: number) => Math.round(seconds * 10) / 10;
        const retimed = (copy: CopywriterOutput, first: number): CopywriterOutput => {
          const script = copy.script!;
          const shift = first - script.scenes[0]!.durationSec;
          return {
            ...copy,
            script: {
              ...script,
              totalDurationSec: tenths(script.totalDurationSec + shift),
              hookTimestampSec: Math.min(script.hookTimestampSec, 2),
              scenes: script.scenes.map((scene, index) =>
                index === 0
                  ? { ...scene, durationSec: first }
                  : { ...scene, startSec: tenths(scene.startSec + shift) },
              ),
            },
          };
        };
        if (!this.#draft) {
          this.#draft = retimed(CopywriterOutput.parse(JSON.parse(response.text)), 2.5);
          return { ...response, text: JSON.stringify(this.#draft) };
        }
        const revision: CopywriterOutput = {
          ...retimed(this.#draft, 3),
          caption: `${this.#draft.caption} Longer on the first sip.`,
        };
        return { ...response, text: JSON.stringify(revision) };
      }
    }
    const h = await start({ llm: new ShortFirstSceneLlm() });
    expect(h.deps.videoAssembler.name).toBe("noop");
    const seeded = await seedMetaPlan(h, { platforms: ["INSTAGRAM"], types: ["REEL"] });
    const [planned] = await runMetaPlanToApproval(h, seeded);
    const postId = planned!.id;
    const db = testDb();

    const tasks = inChainOrder(await db.agentTask.findMany({ where: { postId } }));
    const [firstQa] = tasks.filter((task) => task.action === "qa");
    const input = firstQa!.input as { automatedChecks: { name: string; passed: boolean }[] };
    expect(input.automatedChecks).toContainEqual(
      expect.objectContaining({ name: "first_clip", passed: false }),
    );
    // The take that goes out follows the script: the Copywriter lengthens scene 0 and the Visual
    // Director renders the takes again at the new length, before the Adapter cuts and QA looks.
    const revision = tasks.filter((task) => task.revision === 1);
    expect(revision.map((task) => [task.action, task.status])).toEqual([
      ["write", "SUCCEEDED"],
      ["direct", "SUCCEEDED"],
      ["adapt", "SUCCEEDED"],
      ["qa", "SUCCEEDED"],
    ]);
    expect(revision[0]!.feedback).toMatchObject({
      source: "QA",
      verbatim: expect.stringContaining("first scene's clip alone, which runs 2.5s") as string,
    });
    expect(revision[1]!.feedback).toMatchObject({
      source: "QA",
      verbatim: expect.stringContaining("first scene's take alone, rendered at 2.5s") as string,
    });
    const post = await db.post.findUniqueOrThrow({ where: { id: postId } });
    const copy = CopywriterOutput.parse(post.copy);
    expect(copy.script!.scenes[0]!.durationSec).toBe(3);

    // What was approved can go out: the video is scene 0's new take, as long as it was rendered.
    const [first] = await adapterMastersOf(db, postId);
    expect(first).toMatchObject({ kind: "VIDEO", durationSec: 3 });
    const [variant] = await db.postVariant.findMany({ where: { postId } });
    const video = PostVariantOverlay.parse(variant!.overlay).video!;
    expect(video).toMatchObject({
      assembler: "noop",
      composition: null,
      durationSec: first!.durationSec,
      clipDurationsSec: null,
    });
    expect(video.clipAssetIds[0]).toBe(first!.id);
    await expectRoundCoversPost(postId);

    await approvePost(h, seeded, postId);
    await waitForPostStatus(h, postId, "SCHEDULED");
    const job = (await jobsOf(postId)).INSTAGRAM!;
    await tickAt(h, job.scheduledFor.toISOString());
    const published = await waitForJobs(h, postId, "PUBLISHED", ["INSTAGRAM"]);
    expect(published.INSTAGRAM).toMatchObject({
      status: "PUBLISHED",
      dryRun: true,
      lastError: null,
      liveUrl: expect.stringMatching(/^https:\/\/dryrun\.enmo\.marketing\//) as string,
    });
  }, 180_000);
});

describe("the sweeper and a video that won't assemble outside any plan", () => {
  it("records the failure on the variant, alerts once, and never queues the assembly again", async () => {
    /** The NoopAssembler until `failing`, then an assembly no retry can fix. */
    class BreakingAssembler implements VideoAssembler {
      readonly name = "noop" as const;
      readonly #noop = new NoopAssembler();
      failing = false;
      assemble(request: VideoAssembleRequest): Promise<VideoAssembleResult> {
        if (!this.failing) return this.#noop.assemble(request);
        return Promise.reject(new VideoAssemblyError("ffmpeg exited with 1", { retryable: false }));
      }
    }
    const assembler = new BreakingAssembler();
    // A clock at the real time, which the sweeper holds the rows' updatedAt against.
    const h = await start({ clock: new FakeClock(), videoAssembler: assembler });
    const seeded = await seedMetaPlan(h, { platforms: ["INSTAGRAM"], types: ["REEL"] });
    const [planned] = await runMetaPlanToApproval(h, seeded);
    const postId = planned!.id;
    await testDb().agentTask.updateMany({ where: { postId }, data: { postId: null } });
    const copy = CopywriterOutput.parse(
      (await testDb().post.findUniqueOrThrow({ where: { id: postId } })).copy,
    );

    assembler.failing = true;
    const script = copy.script!;
    await apiFor(h, seeded.cookie)("PATCH", `/v1/posts/${postId}/copy`, {
      copy: {
        ...copy,
        script: {
          ...script,
          scenes: script.scenes.map((scene, index) =>
            index === 0 ? { ...scene, overlayText: "Iced, at last." } : scene,
          ),
        },
      },
    });
    const failedAlerts = async () =>
      (await eventsOfType<AlertPayload>("alert")).filter(
        (alert) => alert.kind === "failed" && alert.entityType === "PostVariant",
      );
    const [variant] = await h.waitFor(async () => {
      const rows = await testDb().postVariant.findMany({ where: { postId } });
      return rows.every(
        (row) => PostVariantOverlay.parse(row.overlay).videoFailure?.version === 2,
      ) && (await failedAlerts()).length === 1
        ? rows
        : null;
    }, 45_000);
    expect(PostVariantOverlay.parse(variant!.overlay)).toMatchObject({
      video: null,
      videoFailure: { version: 2, reason: "ffmpeg exited with 1" },
    });
    expect((await failedAlerts())[0]!.message).toBe(
      "The Adapter couldn't assemble the Instagram video of p1: ffmpeg exited with 1.",
    );

    // Its frames are rendered and stale, its video missing: the sweeper leaves it alone all the same.
    const add = vi.spyOn(h.deps.queues, "add");
    for (let sweep = 0; sweep < 2; sweep += 1) {
      h.clock.advance(10 * MINUTE_MS);
      await h.runTick("tick.sweeper");
    }
    expect(add.mock.calls.filter(([name]) => name === JOB.videoAssemble)).toEqual([]);
    expect(await failedAlerts()).toHaveLength(1);

    // Frames cut again are another try: the new version clears the failure and assembles.
    assembler.failing = false;
    await apiFor(h, seeded.cookie)("PATCH", `/v1/posts/${postId}/copy`, { copy });
    const settled = await h.waitFor(async () => {
      const row = await testDb().postVariant.findUniqueOrThrow({ where: { id: variant!.id } });
      const overlay = PostVariantOverlay.parse(row.overlay);
      return overlay.video !== null ? overlay : null;
    }, 45_000);
    expect(settled.videoFailure).toBeNull();
  }, 180_000);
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
          composition: null,
          storageKey: first.storageKey,
          url: first.url,
          posterKey: null,
          posterUrl: first.url,
          durationSec: 3,
          overlaysBurned: false,
          clipAssetIds: variant.frames.map((frame) => frame.parentAssetId!),
          clipDurationsSec: null,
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
