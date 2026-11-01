import { randomUUID } from "node:crypto";
import type { Asset, Client, DbTransaction, Post, Prisma } from "@enmo/db";
import { ensureMusicBedStored } from "@enmo/providers";
import {
  COPY_SHAPE_BY_POST_TYPE,
  CUT_HISTORY_MAX,
  PLATFORM_LABEL,
  PostVariantOverlay,
  designBannedMatcher,
  designCopyOf,
  validateAdapter,
  validateCompositionSpec,
  type AdapterFrame,
  type AdapterOutput,
  type AdapterTarget,
  type AdapterVariant,
  type BannedWordMatcher,
  type CompositionSpec,
  type CopywriterOutput,
  type CutFramesRequest,
  type CutVersionSource,
  type Issue,
  type PostDto,
  type SaveCutRequest,
  type StoredCutVersion,
  type StoredVariantDesign,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { conflict, notFound, unprocessable } from "../lib/errors";
import { lockReopenableRounds } from "../orchestrator/approval-round";
import { brandContextOf } from "../orchestrator/context";
import { EventBatch } from "../orchestrator/events";
import { lockPost, shareLockCampaign } from "../orchestrator/locks";
import { postUpdated } from "../orchestrator/post-status";
import { jsonParams, shotGaps, storedCopy, takeParams } from "../orchestrator/takes";
import { holdApprovalForReCut, openReCutApproval } from "../orchestrator/variant-approval";
import { CURRENT_FRAME_WHERE, frameOrder, isVideoPostType } from "../orchestrator/variant-frames";
import {
  adaptBasisOf,
  prepareAdapt,
  previousVariantsOf,
  queueFrameRenders,
  refreshVariantText,
  writeVariantPlan,
} from "../orchestrator/variant-plan";
import type { ServiceUser } from "./actor";
import { cutTextOf, describeCutChange, framesPlanOf, sameCut, type CutState } from "./cut-versions";
import {
  EDIT_STATE_INCLUDE,
  editRejection,
  getPost,
  loadEditState,
  whyNotEditable,
  withCarriedCaptions,
} from "./posts";

/*
 * The Studio's editor saving a deliverable (docs/ROADMAP_2026-10.md item 1): the words (scene
 * text and timing, slides, on-screen text), a reel's composition spec and a photo post's frame
 * plan, in one write and with no agent call. The copy is held to what PATCH /posts/:id/copy holds
 * an edit to; the spec to the composition rules against that copy (@enmo/shared design-rules, the
 * Designer's own validator); the frames to the Adapter's contract, with the brand's banned words
 * and ENMO's modest-visuals terms scanned over every word. Nothing is stored when a rule breaks.
 *
 * What changed is cut again in place through the Adapter's own plan writer (variant-plan.ts
 * writeVariantPlan: a variant whose frames and design are already what was saved keeps them, any
 * other is cut as its next frame version, taskId null, and its video assembled again from the new
 * design), the post waits on approval without a round while that renders (variant-approval.ts
 * holdApprovalForReCut), and the frame or video that completes the cut opens the next round
 * (variant-completion.ts). A version is recorded on every variant for the Versions panel, and an
 * earlier one is restored by saving it again.
 */

/** StoredVariantDesign.promptVersion of a design a person saved. */
const STUDIO_PROMPT_VERSION = "studio";
const CENTRE_CROP = { focusX: 0.5, focusY: 0.5, zoom: 1 } as const;

type EditablePost = Prisma.PostGetPayload<{
  include: {
    client: true;
    campaign: { select: { status: true } };
    _count: { select: { tasks: true } };
  };
}>;

interface SaveOptions {
  source: CutVersionSource;
  /** The version's label when the request carries no note. */
  label?: string;
}

function issuesError(what: string, issues: readonly Issue[]): never {
  const [first] = issues;
  const where = first?.path ? `${first.path}: ` : "";
  const more = issues.length > 1 ? ` (and ${issues.length - 1} more)` : "";
  throw unprocessable(`${what} ${where}${first?.message ?? ""}${more}`.trim(), { issues });
}

/** The brand's banned words, what its style never shows, and ENMO's modest-visuals terms. */
function wordRules(client: Client): BannedWordMatcher {
  const brand = brandContextOf(client);
  return designBannedMatcher({ bannedWords: brand.bannedWords, avoid: brand.visualStyle.avoid });
}

/** The bed's copy in Storage, for the web Player; without it the preview plays silent. */
async function storedMusic(
  deps: Deps,
  spec: CompositionSpec,
  postId: string,
): Promise<Pick<StoredVariantDesign, "musicKey" | "musicUrl">> {
  try {
    const stored = await ensureMusicBedStored(deps.storage, spec.music.bed);
    return { musicKey: stored.key, musicUrl: stored.url };
  } catch (error) {
    deps.logger.warn(
      { err: error, postId, bed: spec.music.bed },
      "the music bed could not be copied into storage; the web preview plays silent",
    );
    return { musicKey: null, musicUrl: null };
  }
}

/** How many scenes or slides the copy has: what `order` must permute. */
function slotCount(post: Pick<Post, "type">, copy: CopywriterOutput): number {
  switch (COPY_SHAPE_BY_POST_TYPE[post.type]) {
    case "script":
      return copy.script?.scenes.length ?? 0;
    case "slides":
      return copy.slides?.length ?? 0;
    case "onScreenText":
      return 0;
  }
}

/**
 * The takes follow their scenes (or slides) to the new order: the take that illustrated the scene
 * at `order[position]` now illustrates the scene at `position`, in its sceneIndex and its shot.
 * Every version of a lineage moves, so a lineage stays one scene's.
 */
async function reorderTakes(
  tx: DbTransaction,
  post: Pick<Post, "id" | "type">,
  copy: CopywriterOutput,
  order: readonly number[],
): Promise<void> {
  const count = slotCount(post, copy);
  const sorted = [...order].sort((a, b) => a - b);
  if (order.length !== count || sorted.some((value, index) => value !== index)) {
    throw unprocessable("The order doesn't name every scene once", {
      issues: [
        {
          path: "order",
          message: `The post has ${count} ${COPY_SHAPE_BY_POST_TYPE[post.type] === "slides" ? "slides" : "scenes"}; the order lists each of their indexes exactly once.`,
        },
      ],
    });
  }
  if (order.every((value, index) => value === index)) return;
  const byScene = COPY_SHAPE_BY_POST_TYPE[post.type] === "script";
  const takes = await tx.asset.findMany({ where: { postId: post.id, role: "SHOT" } });
  for (const take of takes) {
    const params = takeParams(take);
    const slot = byScene
      ? (params.shot?.sceneIndex ?? take.sceneIndex)
      : (params.shot?.slideIndex ?? null);
    if (slot === null) continue;
    const next = order.indexOf(slot);
    if (next < 0 || next === slot) continue;
    const shot = params.shot
      ? byScene
        ? { ...params.shot, sceneIndex: next }
        : { ...params.shot, slideIndex: next }
      : null;
    await tx.asset.update({
      where: { id: take.id },
      data: {
        ...(byScene ? { sceneIndex: next } : {}),
        params: jsonParams({ ...params, shot }),
      },
    });
  }
}

/** The frames re-sourced to the masters' order (after a move), each keeping its crop and words. */
function followMasters(frames: readonly AdapterFrame[], masters: readonly Asset[]): AdapterFrame[] {
  return masters.map((master, position) => {
    const previous = frames.find((frame) => frame.sourceAssetId === master.id);
    return {
      position,
      sourceAssetId: master.id,
      crop: previous?.crop ?? { ...CENTRE_CROP },
      overlay: previous?.overlay ?? null,
    };
  });
}

/**
 * The plan to write: for each target, the frames the request sent for that platform, else the
 * variant's current frames (re-sourced to the masters' order after a move). A platform the
 * Adapter never cut, and the request doesn't lay out, can't be saved from the Studio yet.
 */
function planOf(
  targets: readonly AdapterTarget[],
  previous: readonly AdapterVariant[] | null,
  requested: readonly CutFramesRequest[] | null,
  masters: readonly Asset[],
  moved: boolean,
): AdapterOutput {
  const variants = targets.map((target): AdapterVariant => {
    const sent = requested?.find((entry) => entry.platform === target.platform);
    const kept = previous?.find((variant) => variant.platform === target.platform);
    let frames = sent?.frames ?? kept?.frames;
    if (!frames) {
      throw conflict(
        `The Adapter hasn't cut the ${PLATFORM_LABEL[target.platform]} version yet; the Studio can edit it once it has`,
      );
    }
    if (moved && !sent) frames = followMasters(frames, masters);
    return {
      platform: target.platform,
      format: target.format,
      frames: [...frames]
        .sort((a, b) => a.position - b.position)
        .map((frame, position) => ({ ...frame, position })),
    };
  });
  return { variants };
}

interface VariantCut extends CutState {
  id: string;
  overlay: Prisma.JsonValue | null;
  history: StoredCutVersion[];
}

/** What each variant of the post shows: its id, design, current frames and recorded versions. */
async function variantCutsOf(tx: DbTransaction, postId: string): Promise<VariantCut[]> {
  const variants = await tx.postVariant.findMany({
    where: { postId },
    orderBy: { id: "asc" },
    select: {
      id: true,
      overlay: true,
      frames: {
        where: CURRENT_FRAME_WHERE,
        orderBy: frameOrder(),
        select: { position: true, params: true },
      },
    },
  });
  return variants.map((variant) => {
    const parsed = PostVariantOverlay.safeParse(variant.overlay ?? {});
    return {
      id: variant.id,
      overlay: variant.overlay,
      spec: parsed.success ? (parsed.data.design?.spec ?? null) : null,
      frames: framesPlanOf(variant.frames),
      history: parsed.success ? parsed.data.history : [],
    };
  });
}

function overlayJson(overlay: object): Prisma.InputJsonObject {
  return JSON.parse(JSON.stringify(overlay)) as Prisma.InputJsonObject;
}

interface VersionWrite {
  id: string;
  at: string;
  by: ServiceUser;
  label: string;
  source: CutVersionSource;
  before: { copy: CopywriterOutput; variants: readonly VariantCut[] };
  after: { copy: CopywriterOutput; variants: readonly VariantCut[] };
}

/**
 * Records the saved cut on every variant: the agents' own cut first when nothing recorded it yet
 * (so it can be restored too), then this one; at most CUT_HISTORY_MAX kept, the oldest dropped.
 */
async function recordVersions(tx: DbTransaction, write: VersionWrite): Promise<void> {
  for (const variant of write.after.variants) {
    const previous = write.before.variants.find((candidate) => candidate.id === variant.id);
    const history = [...variant.history];
    const last = history.at(-1);
    if (previous && (!last || !sameCut({ spec: last.spec, frames: last.frames }, previous))) {
      history.push({
        id: randomUUID(),
        version: (last?.version ?? 0) + 1,
        at: write.at,
        by: null,
        label: "The team's cut",
        source: "agent",
        text: cutTextOf(write.before.copy),
        spec: previous.spec,
        frames: previous.frames,
      });
    }
    history.push({
      id: write.id,
      version: (history.at(-1)?.version ?? 0) + 1,
      at: write.at,
      by: { id: write.by.id, name: write.by.name },
      label: write.label,
      source: write.source,
      text: cutTextOf(write.after.copy),
      spec: variant.spec,
      frames: variant.frames,
    });
    const parsed = PostVariantOverlay.safeParse(variant.overlay ?? {});
    const kept = parsed.success ? parsed.data : {};
    await tx.postVariant.update({
      where: { id: variant.id },
      data: { overlay: overlayJson({ ...kept, history: history.slice(-CUT_HISTORY_MAX) }) },
    });
  }
}

async function loadEditable(deps: Deps, postId: string): Promise<EditablePost> {
  const post = await deps.prisma.post.findUnique({
    where: { id: postId },
    include: { client: true, ...EDIT_STATE_INCLUDE },
  });
  if (!post) throw notFound("Post");
  const blocked = whyNotEditable(post);
  if (blocked) throw conflict(blocked);
  return post;
}

/** The design to store for a reel, its spec checked against the copy; null for a photo post. */
async function designToStore(
  deps: Deps,
  post: EditablePost,
  copy: CopywriterOutput,
  spec: CompositionSpec | null,
): Promise<StoredVariantDesign | null> {
  if (!isVideoPostType(post.type)) return null;
  const designCopy = designCopyOf(copy);
  if (!spec || !designCopy) {
    throw unprocessable("A reel is saved with its design", {
      issues: [{ path: "design", message: "Send the composition spec with a reel's cut." }],
    });
  }
  const issues = validateCompositionSpec(spec, designCopy, wordRules(post.client));
  if (issues.length > 0) issuesError("The design can't be saved.", issues);
  return {
    spec,
    basis: "",
    ...(await storedMusic(deps, spec, post.id)),
    review: null,
    iterations: 1,
    promptVersion: STUDIO_PROMPT_VERSION,
    designedAt: deps.clock.now().toISOString(),
  };
}

async function saveCutWith(
  deps: Deps,
  user: ServiceUser,
  postId: string,
  body: SaveCutRequest,
  options: SaveOptions,
): Promise<PostDto> {
  const post = await loadEditable(deps, postId);
  const copy = withCarriedCaptions(post.copy, body.copy);
  const rejection = editRejection(post, post.client.bannedWords, copy);
  if (rejection) throw rejection;
  const design = await designToStore(deps, post, copy, body.design);
  const matcher = wordRules(post.client);
  const now = deps.clock.now();
  const events = new EventBatch();
  const versionId = randomUUID();

  const created = await deps.prisma.$transaction(
    async (tx) => {
      // Campaign, rounds, then the post: the order every other writer locks them in (locks.ts).
      await shareLockCampaign(tx, post.campaignId);
      await lockReopenableRounds(tx, postId);
      await lockPost(tx, postId);
      const current = await loadEditState(tx, postId);
      if (!current) throw notFound("Post");
      const changed = whyNotEditable(current);
      if (changed) throw conflict(changed);
      const previousCopy = storedCopy({ id: postId, copy: current.copy as Post["copy"] }) ?? copy;

      const moved = body.order !== null;
      if (body.order) await reorderTakes(tx, post, copy, body.order);
      if ((await shotGaps(tx, post, copy)).length > 0) {
        throw conflict(
          "This edit adds or drops a scene or slide; keep the same scenes and slides, or ask the team for a revision",
        );
      }
      const previous = await previousVariantsOf(tx, post);
      const prepared = await prepareAdapt(tx, {
        post,
        client: post.client,
        copy,
        feedback: null,
        previousVariants: previous,
      });
      if (prepared.kind === "noMasters") {
        throw conflict("The post has no rendered take to cut from yet");
      }
      if (prepared.kind === "noTargets") {
        throw conflict("No platform of this post takes its type, so there is nothing to cut");
      }
      const plan = planOf(prepared.input.targets, previous, body.frames, prepared.masters, moved);
      const adapterIssues = validateAdapter(prepared.input, plan, matcher);
      if (adapterIssues.length > 0) issuesError("The layout can't be saved.", adapterIssues);

      const before = { copy: previousCopy, variants: await variantCutsOf(tx, postId) };
      const stored = design ? { ...design, basis: adaptBasisOf(prepared.masters, copy) } : null;
      const updated = await tx.post.update({
        where: { id: postId },
        data: { copy: overlayJson(copy), humanEditCount: { increment: 1 } },
      });
      await refreshVariantText(tx, postId, copy);
      const frames = await writeVariantPlan(
        tx,
        { post: updated, copy, masters: prepared.masters, plan, taskId: null, design: stored },
        events,
      );
      const after = { copy, variants: await variantCutsOf(tx, postId) };
      const label =
        body.note.trim() ||
        options.label ||
        describeCutChange(
          {
            copy: before.copy,
            spec: before.variants[0]?.spec ?? null,
            frames: before.variants[0]?.frames ?? [],
          },
          {
            copy,
            spec: after.variants[0]?.spec ?? null,
            frames: after.variants[0]?.frames ?? [],
          },
        );
      await recordVersions(tx, {
        id: versionId,
        at: now.toISOString(),
        by: user,
        label,
        source: options.source,
        before,
        after,
      });
      if (frames.length > 0) {
        // Nothing approves frames still being cut: the round opens once they have all rendered.
        await holdApprovalForReCut(tx, deps, postId, "copyEdited", events);
      } else {
        // Every frame was kept: the words moved at most, and the round follows the content hash.
        await openReCutApproval(tx, deps, postId, events);
      }
      postUpdated(events, updated);
      return frames;
    },
    { timeout: 30_000 },
  );
  await events.publish(deps);
  await queueFrameRenders(deps, created, null);
  return getPost(deps, user, postId);
}

/** PUT /posts/:id/cut. */
export function saveCut(
  deps: Deps,
  user: ServiceUser,
  postId: string,
  body: SaveCutRequest,
): Promise<PostDto> {
  return saveCutWith(deps, user, postId, body, { source: "human" });
}

/**
 * POST /posts/:id/cut/restore: the version saved again, as a new version, so the log stays a
 * straight line. The words it recorded go back into the copy (the captions, hashtags and the
 * rest stay as they are now); its design and its frames go back as they were. NOT_FOUND when no
 * variant of the post recorded that version.
 */
export async function restoreCut(
  deps: Deps,
  user: ServiceUser,
  postId: string,
  versionId: string,
): Promise<PostDto> {
  const post = await loadEditable(deps, postId);
  const copy = storedCopy(post);
  if (!copy) throw conflict("The post has no copy to restore into");
  const variants = await deps.prisma.postVariant.findMany({
    where: { postId },
    select: { platform: true, overlay: true },
  });
  const recorded = variants.flatMap((variant) => {
    const parsed = PostVariantOverlay.safeParse(variant.overlay ?? {});
    const entry = parsed.success
      ? parsed.data.history.find((candidate) => candidate.id === versionId)
      : undefined;
    return entry ? [{ platform: variant.platform, entry }] : [];
  });
  const [first] = recorded;
  if (!first) throw notFound("Cut version");
  const { text } = first.entry;
  const body: SaveCutRequest = {
    copy: {
      ...copy,
      script: text.script,
      slides: text.slides,
      onScreenText: text.onScreenText,
    },
    design: first.entry.spec,
    frames: recorded.map(({ platform, entry }) => ({ platform, frames: entry.frames })),
    order: null,
    note: "",
  };
  return saveCutWith(deps, user, postId, body, {
    source: "restore",
    label: `Restored version ${first.entry.version}`,
  });
}
