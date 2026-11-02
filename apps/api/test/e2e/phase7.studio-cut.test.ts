import {
  CopywriterOutput,
  FRAME_TEMPLATES,
  PostVariantOverlay,
  applyFrameTemplate,
  fitSpecToScript,
  retimeScene,
  syncScriptText,
  type AdapterFrame,
  type CompositionSpec,
  type PostDto,
  type SaveCutRequest,
} from "@enmo/shared";
import { afterEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../src/lib/clock";
import { adaptBasisOf, adapterMastersOf } from "../../src/orchestrator/variant-plan";
import { browserHeaders } from "../helpers/app";
import { testDb } from "../helpers/db";
import { startHarness, type Harness } from "../helpers/harness";
import { apiFor } from "./phase4.fixtures";
import {
  NOW,
  getPost,
  seedThreePlatformPlan,
  waitForStatus,
  type SeededThreePlatformPlan,
} from "./phase5.fixtures";

/*
 * The Studio's editor saving a cut (docs/ROADMAP_2026-10.md item 1, services/cut.ts): on the
 * harness with MockLlm, MockProvider and the noop assembler,
 *   - a reel's scene is retimed and a caption line rewritten in one PUT /posts/:id/cut: no agent
 *     runs, the spec and the copy are stored, every frame is cut again (taskId null), the post
 *     waits on approval without a round while they render, then round 2 opens on the new cut; the
 *     variant records the team's cut and the person's as versions;
 *   - a spec that breaks a composition rule is refused with the validator's message and nothing
 *     is stored;
 *   - restoring the team's version saves it again as the newest version;
 *   - a carousel's frames are laid out again from a template, and a modest-visuals term in the
 *     words is refused.
 */

let harness: Harness | undefined;

afterEach(async () => {
  await harness?.stop();
  harness = undefined;
});

async function start(): Promise<Harness> {
  harness = await startHarness({ clock: new FakeClock(NOW) });
  return harness;
}

async function runOne(h: Harness, type: "REEL" | "CAROUSEL") {
  const seeded = await seedThreePlatformPlan(h, [{ type, platforms: ["INSTAGRAM"] }]);
  await apiFor(h, seeded.cookie)("POST", `/v1/task-graphs/${seeded.graphId}/approve`, {});
  const post = await testDb().post.findFirstOrThrow({ where: { campaignId: seeded.campaignId } });
  await waitForStatus(h, post.id, "PENDING_APPROVAL");
  return { seeded, post, dto: await getPost(h, seeded, post.id) };
}

function agentRuns(postId: string) {
  return testDb().agentRun.count({ where: { task: { postId } } });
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

function pendingRound(postId: string) {
  return testDb().approvalRequest.findFirst({ where: { postId, status: "PENDING" } });
}

/** The reel's draft a person would save: scene 1 half a second longer, a card's first line rewritten. */
function reelDraft(dto: PostDto): {
  body: SaveCutRequest;
  copy: CopywriterOutput;
  spec: CompositionSpec;
} {
  const copy = CopywriterOutput.parse(dto.copy);
  const stored = dto.variants[0]!.design!.spec;
  const script = retimeScene(copy.script!, 0, copy.script!.scenes[0]!.durationSec + 0.5);
  const fitted = fitSpecToScript(stored, script);
  const scene = fitted.scenes[0]!;
  const card = scene.cards[0]!;
  const spec: CompositionSpec = {
    ...fitted,
    scenes: [
      {
        ...scene,
        cards: [
          {
            ...card,
            lines: [{ ...card.lines[0]!, text: "Cold brew", emphasis: [] }, ...card.lines.slice(1)],
          },
          ...scene.cards.slice(1),
        ],
      },
      ...fitted.scenes.slice(1),
    ],
  };
  const synced = syncScriptText({ ...copy, script }, spec);
  return {
    body: { copy: synced, design: spec, frames: null, order: null, note: "" },
    copy: synced,
    spec,
  };
}

async function put(
  h: Harness,
  seeded: SeededThreePlatformPlan,
  postId: string,
  body: SaveCutRequest,
) {
  return h.app.inject({
    method: "PUT",
    url: `/v1/posts/${postId}/cut`,
    headers: browserHeaders(seeded.cookie),
    payload: body,
  });
}

describe("the Studio's editor saves a cut", () => {
  it("retimes a scene and rewrites a caption with no agent call, cuts the frames again and opens the next round", async () => {
    const h = await start();
    const { seeded, post, dto } = await runOne(h, "REEL");
    const runsBefore = await agentRuns(post.id);
    const before = await variantOf(post.id);
    expect(before.parsed.design).not.toBeNull();
    expect(before.frames.every((frame) => frame.version === 1)).toBe(true);
    const firstRound = await pendingRound(post.id);
    expect(firstRound?.round).toBe(1);

    const { body, copy, spec } = reelDraft(dto);
    expect(copy.script!.scenes[0]!.overlayText).toContain("Cold brew");
    const saved = await put(h, seeded, post.id, body);
    expect(saved.statusCode, saved.body).toBe(200);
    const answer = saved.json<PostDto>();

    // Stored as sent, by a person: the copy, the spec (its music bed kept in Storage), no review.
    expect(await agentRuns(post.id)).toBe(runsBefore);
    expect(answer.humanEditCount).toBe(1);
    expect(answer.copy!.script!.scenes.map((scene) => scene.durationSec)).toEqual(
      copy.script!.scenes.map((scene) => scene.durationSec),
    );
    expect(answer.variants[0]!.design!.spec).toEqual(spec);
    expect(answer.variants[0]!.design!.review).toBeNull();
    const after = await variantOf(post.id);
    expect(after.parsed.design).toMatchObject({
      spec,
      promptVersion: "studio",
      iterations: 1,
      basis: adaptBasisOf(await adapterMastersOf(testDb(), post.id), copy),
    });
    expect(after.parsed.design!.musicUrl).toBe(before.parsed.design!.musicUrl);

    // Every frame is cut again as version 2, outside any task; the old video is dropped.
    expect(after.frames).toHaveLength(before.frames.length);
    expect(after.frames.every((frame) => frame.version === 2)).toBe(true);
    expect(after.frames.map((frame) => (frame.params as { taskId: unknown }).taskId)).toEqual(
      after.frames.map(() => null),
    );
    expect(after.parsed.video).toBeNull();

    // The team's cut and this one are recorded; the post waits without a round meanwhile.
    expect(
      answer.variants[0]!.history.map((entry) => [entry.version, entry.source, entry.current]),
    ).toEqual([
      [2, "human", true],
      [1, "agent", false],
    ]);
    // What changed, in the API's words ("design" too when the mock's emphasis had to be cleared).
    expect(answer.variants[0]!.history[0]!.label).toMatch(/^Timing, captions(, design)?, words$/);
    expect(answer.variants[0]!.history[1]!.label).toBe("The team's cut");
    expect(answer.variants[0]!.history[0]!.by).toEqual({ id: seeded.admin.id, name: "Salah" });
    expect(answer.status).toBe("PENDING_APPROVAL");
    expect(answer.currentApproval?.status).toBe("CANCELLED");

    // The frames render, the noop assembler keeps the first clip, and round 2 opens on the new cut.
    const round = await h.waitFor(async () => {
      const open = await pendingRound(post.id);
      return open && open.round === 2 ? open : null;
    }, 45_000);
    expect(round.round).toBe(2);
    const settled = await variantOf(post.id);
    expect(settled.frames.every((frame) => frame.status === "READY" && frame.version === 2)).toBe(
      true,
    );
    expect(settled.parsed.video).toMatchObject({
      assembler: "noop",
      clipAssetIds: settled.frames.map((frame) => frame.parentAssetId),
    });
    const shown = await getPost(h, seeded, post.id);
    expect(shown.variants[0]!.design!.spec.scenes[0]!.cards[0]!.lines[0]!.text).toBe("Cold brew");
    expect(shown.variants[0]!.history[0]).toMatchObject({ version: 2, current: true });
    expect(shown.currentApproval).toMatchObject({ round: 2, status: "PENDING" });
  }, 120_000);

  it("refuses a spec that breaks a composition rule, with the validator's message, and stores nothing", async () => {
    const h = await start();
    const { seeded, post, dto } = await runOne(h, "REEL");
    const copy = CopywriterOutput.parse(dto.copy);
    const stored = dto.variants[0]!.design!.spec;
    const scene = stored.scenes[0]!;
    const broken: CompositionSpec = {
      ...stored,
      scenes: [
        {
          ...scene,
          cards: [
            { ...scene.cards[0]!, endSec: copy.script!.scenes[0]!.durationSec + 1 },
            ...scene.cards.slice(1),
          ],
        },
        ...stored.scenes.slice(1),
      ],
    };
    const refused = await put(h, seeded, post.id, {
      copy,
      design: broken,
      frames: null,
      order: null,
      note: "",
    });
    expect(refused.statusCode).toBe(422);
    const error = refused.json<{
      error: { message: string; details: { issues: { path: string; message: string }[] } };
    }>();
    expect(error.error.message).toMatch(/can't be saved/);
    expect(error.error.details.issues[0]).toMatchObject({
      path: "scenes[0].cards[0].endSec",
      message: expect.stringMatching(/clear of the next cut/) as string,
    });

    const variant = await variantOf(post.id);
    expect(variant.parsed.design!.spec).toEqual(stored);
    expect(variant.parsed.history).toEqual([]);
    expect(variant.frames.every((frame) => frame.version === 1)).toBe(true);
    const row = await testDb().post.findUniqueOrThrow({ where: { id: post.id } });
    expect(row.humanEditCount).toBe(0);
    expect((await pendingRound(post.id))?.round).toBe(1);
  }, 120_000);

  it("restores the team's version as the newest one", async () => {
    const h = await start();
    const { seeded, post, dto } = await runOne(h, "REEL");
    const original = dto.variants[0]!.design!.spec;
    const originalLengths = dto.copy!.script!.scenes.map((scene) => scene.durationSec);
    const { body } = reelDraft(dto);
    expect((await put(h, seeded, post.id, body)).statusCode).toBe(200);
    await h.waitFor(async () => (await pendingRound(post.id))?.round === 2, 45_000);
    const teamVersion = (await getPost(h, seeded, post.id)).variants[0]!.history.find(
      (entry) => entry.source === "agent",
    )!;

    const restored = await apiFor(h, seeded.cookie)<PostDto>(
      "POST",
      `/v1/posts/${post.id}/cut/restore`,
      { versionId: teamVersion.id },
    );
    expect(restored.variants[0]!.design!.spec).toEqual(original);
    expect(restored.copy!.script!.scenes.map((scene) => scene.durationSec)).toEqual(
      originalLengths,
    );
    expect(restored.variants[0]!.history.map((entry) => [entry.version, entry.source])).toEqual([
      [3, "restore"],
      [2, "human"],
      [1, "agent"],
    ]);
    expect(restored.variants[0]!.history[0]!.label).toBe("Restored version 1");
    expect(restored.variants[0]!.history[0]!.current).toBe(true);
    const variant = await variantOf(post.id);
    expect(variant.frames.every((frame) => frame.version === 3)).toBe(true);
    await h.waitFor(async () => (await pendingRound(post.id))?.round === 3, 45_000);
  }, 150_000);

  it("lays a carousel's frames out again from a template, and refuses a modest-visuals term in the words", async () => {
    const h = await start();
    const { seeded, post, dto } = await runOne(h, "CAROUSEL");
    const copy = CopywriterOutput.parse(dto.copy);
    const variant = dto.variants[0]!;
    const frames: AdapterFrame[] = variant.frames.map((frame) => ({
      position: frame.position,
      sourceAssetId: frame.sourceAssetId!,
      crop: frame.crop!,
      overlay: frame.overlay,
    }));
    const centred = FRAME_TEMPLATES.find((template) => template.id === "statement-centre")!;
    const laidOut = applyFrameTemplate(
      frames,
      centred,
      (position) => copy.slides![position]!.headline,
    );

    const immodest = laidOut.map((frame, index) =>
      index === 0
        ? { ...frame, overlay: { ...frame.overlay!, text: "A bikini on slide one" } }
        : frame,
    );
    const refused = await put(h, seeded, post.id, {
      copy,
      design: null,
      frames: [{ platform: "INSTAGRAM", frames: immodest }],
      order: null,
      note: "",
    });
    expect(refused.statusCode).toBe(422);
    const error = refused.json<{
      error: { details: { issues: { path: string; message: string }[] } };
    }>();
    expect(error.error.details.issues[0]).toMatchObject({
      path: "variants[0].frames[0].overlay.text",
      message: expect.stringMatching(/banned word "bikini"/) as string,
    });

    const runsBefore = await agentRuns(post.id);
    const saved = await put(h, seeded, post.id, {
      copy,
      design: null,
      frames: [{ platform: "INSTAGRAM", frames: laidOut }],
      order: null,
      note: "Centred statements",
    });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(await agentRuns(post.id)).toBe(runsBefore);
    const answer = saved.json<PostDto>();
    expect(answer.variants[0]!.history[0]).toMatchObject({
      version: 2,
      source: "human",
      label: "Centred statements",
    });
    const recut = await variantOf(post.id);
    expect(recut.frames.every((frame) => frame.version === 2)).toBe(true);
    expect(
      recut.frames.map(
        (frame) => (frame.params as { overlay: { position: string } }).overlay.position,
      ),
    ).toEqual(laidOut.map(() => "center"));

    await h.waitFor(async () => (await pendingRound(post.id))?.round === 2, 45_000);
    const shown = await getPost(h, seeded, post.id);
    expect(shown.variants[0]!.frames.every((frame) => frame.status === "READY")).toBe(true);
    expect(shown.variants[0]!.frames.map((frame) => frame.overlay?.position)).toEqual(
      laidOut.map(() => "center"),
    );
    expect(shown.variants[0]!.history[0]!.current).toBe(true);
  }, 120_000);
});
