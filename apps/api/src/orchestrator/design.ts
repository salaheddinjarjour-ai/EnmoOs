import { getAgentDefinition } from "@enmo/agents";
import type { Asset, Client, DbClient, DbTransaction, Post } from "@enmo/db";
import {
  designedSheetFrames,
  toDesignedProps,
  type DesignedSheetFrame,
  type ReelClipInput,
} from "@enmo/motion/props";
import {
  assertStorageKey,
  composeContactSheet,
  ensureMusicBedStored,
  renderDesignSheetPlaceholder,
  toReviewImage,
  type ContactSheet,
  type ReviewImage,
  type SheetTile,
  type VideoAssembleRequest,
  type VideoClip,
} from "@enmo/providers";
import {
  PostVariantOverlay,
  hasArabic,
  startsRightToLeft,
  type BrandContext,
  type CompositionSpec,
  type CopywriterOutput,
  type DesignCopy,
  type DesignInput,
  type DesignReviewInput,
  type DesignReviewRecord,
  type DesignSheet,
  type DesignTake,
  type Feedback,
  type StoredVariantDesign,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { runAgentFor, type RunContext } from "./agent-run";
import { brandContextOf } from "./context";
import type { HandOff } from "./escalation";
import { sceneClipsOf } from "./scene-clips";
import { takeReview } from "./takes";
import { isVideoPostType } from "./variant-frames";
import { masterImages } from "./master-images";

/*
 * The Designer step (ADR-0005): once a reel's takes are accepted and before the Adapter cuts, the
 * Visual Director composes the reel's motion (VISUAL_DIRECTOR.design) and then judges its own
 * composition from a contact sheet (VISUAL_DIRECTOR.designReview): the frames where each caption
 * card has landed and the end card, rendered by the video engine when it can render stills
 * (RemotionAssembler), else drawn from the spec (a placeholder the review is told about). A
 * "revise" verdict composes again with the review's notes, at most MAX_DESIGN_ITERATIONS times;
 * then the task is handed to people, as a weak take is. The accepted spec is stored on every video
 * variant's overlay (variant-plan.ts writes it with the Adapter's plan) and video.assemble renders
 * it (variant-video.ts).
 */

/** How much of a take's prompt the Designer is told: what the frame shows, not the whole brief. */
const TAKE_PROMPT_MAX = 200;

export interface DesignSubject {
  post: Pick<Post, "id" | "ref" | "type" | "platforms" | "clientId">;
  client: Client;
  copy: CopywriterOutput;
  /** The post's current, rendered takes, in reading order (adapterMastersOf). */
  masters: readonly Asset[];
  /** The adapt task's feedback, verbatim; null outside a revision. */
  feedback: Feedback | null;
  /** The design the post's video variants carry now, if any (previousDesignOf). */
  previousDesign: StoredVariantDesign | null;
  /** adaptBasisOf(masters, copy): what the spec is designed for. */
  basis: string;
  context: RunContext;
}

export type DesignOutcome =
  /** Not a video post, or nothing to design from. */
  | { kind: "skipped" }
  | { kind: "designed"; design: StoredVariantDesign }
  /** Still "revise" on the last iteration: the last spec, and why people have to look. */
  | { kind: "weak"; design: StoredVariantDesign; handOff: HandOff };

/** The design the post's video variants carry, when one of them has one (the first found). */
export async function previousDesignOf(
  db: DbClient | DbTransaction,
  postId: string,
): Promise<StoredVariantDesign | null> {
  const variants = await db.postVariant.findMany({
    where: { postId },
    select: { overlay: true },
    orderBy: { id: "asc" },
  });
  for (const variant of variants) {
    const parsed = PostVariantOverlay.safeParse(variant.overlay ?? {});
    if (parsed.success && parsed.data.design) return parsed.data.design;
  }
  return null;
}

function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).trimEnd()}…`;
}

function designTakeOf(master: Asset): DesignTake {
  return {
    assetId: master.id,
    shotId: master.shotId,
    sceneIndex: master.sceneIndex,
    kind: master.kind,
    durationSec: master.kind === "VIDEO" && master.durationSec ? master.durationSec : null,
    prompt: clip(master.prompt, TAKE_PROMPT_MAX),
    reviewScore: takeReview(master)?.score ?? null,
  };
}

function designCopyOf(copy: CopywriterOutput): DesignCopy | null {
  if (!copy.script) return null;
  return { script: copy.script, cta: copy.cta, caption: copy.caption };
}

/** The words the reel carries, for the language the Designer is told. */
function languageOf(copy: DesignCopy): DesignInput["language"] {
  const sceneWords = copy.script.scenes.map((scene) => `${scene.voiceover} ${scene.overlayText}`);
  const words = [...sceneWords, copy.cta, copy.caption].join(" ");
  return {
    arabic: hasArabic(words),
    rtl: startsRightToLeft(sceneWords.find((text) => text.trim()) ?? words),
  };
}

/**
 * Runs the Designer and its review for the post, iterating on a "revise" verdict, and returns the
 * accepted design (music bed stored), or the last one with the hand-off when the iterations ran
 * out. Agent failures (AgentEscalation, BudgetExceeded, InvalidAgentInput) propagate to the caller,
 * which handles them as it does the Adapter's.
 */
export async function designForPost(deps: Deps, subject: DesignSubject): Promise<DesignOutcome> {
  const { post, client, copy, masters, context } = subject;
  const designCopy = designCopyOf(copy);
  if (!isVideoPostType(post.type) || !designCopy || masters.length === 0) {
    return { kind: "skipped" };
  }
  const brand = brandContextOf(client);
  const takes = masters.map(designTakeOf);
  const language = languageOf(designCopy);
  const maxAttempts = 1 + deps.config.MAX_DESIGN_ITERATIONS;
  const promptVersion = getAgentDefinition("VISUAL_DIRECTOR.design").promptVersion;

  let previousSpec = subject.previousDesign?.spec ?? null;
  let reviewNotes: string | null = null;
  // Each scene's picture (a clip's first frame), so the cards go where the picture is calm.
  const scenePictures = await masterImages(deps, masters);
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const input: DesignInput = {
      brand,
      post: { ref: post.ref, type: post.type, platforms: post.platforms },
      copy: designCopy,
      takes,
      language,
      feedback: subject.feedback,
      previousSpec,
      reviewNotes,
      attempt,
      maxAttempts,
    };
    const { output: spec } = await runAgentFor(deps, "VISUAL_DIRECTOR.design", input, context, {
      ...(scenePictures ? { images: scenePictures } : {}),
    });

    const sheet = await contactSheetFor(deps, subject, spec, brand, attempt);
    const reviewInput: DesignReviewInput = {
      spec,
      sheet: sheet.sheet,
      copy: designCopy,
      attempt,
      maxAttempts,
      brand,
    };
    const { output: review } = await runAgentFor(
      deps,
      "VISUAL_DIRECTOR.designReview",
      reviewInput,
      context,
      { images: [sheet.image] },
    );
    const record: DesignReviewRecord = {
      ...review,
      attempt,
      sheetKey: sheet.key,
      placeholder: sheet.sheet.placeholder,
      reviewedAt: deps.clock.now().toISOString(),
    };
    const design: StoredVariantDesign = {
      spec,
      basis: subject.basis,
      musicKey: null,
      musicUrl: null,
      review: record,
      iterations: attempt,
      promptVersion,
      designedAt: deps.clock.now().toISOString(),
    };
    if (review.verdict === "accept") {
      return { kind: "designed", design: { ...design, ...(await storedMusic(deps, spec, post)) } };
    }
    if (attempt >= maxAttempts) {
      return { kind: "weak", design, handOff: weakDesignHandOff(post, record) };
    }
    previousSpec = spec;
    reviewNotes = review.notes;
  }
  // The loop always returns; maxAttempts is at least 1.
  throw new Error(`The design loop for ${post.ref} ended without a verdict`);
}

/** The bed's copy in Storage, for the web Player; without it the preview plays silent. */
async function storedMusic(
  deps: Deps,
  spec: CompositionSpec,
  post: Pick<Post, "id">,
): Promise<Pick<StoredVariantDesign, "musicKey" | "musicUrl">> {
  try {
    const stored = await ensureMusicBedStored(deps.storage, spec.music.bed);
    return { musicKey: stored.key, musicUrl: stored.url };
  } catch (error) {
    deps.logger.warn(
      { err: error, postId: post.id, bed: spec.music.bed },
      "the music bed could not be copied into storage; the web preview plays silent",
    );
    return { musicKey: null, musicUrl: null };
  }
}

function weakDesignHandOff(post: Pick<Post, "ref">, review: DesignReviewRecord): HandOff {
  const iterations = review.attempt - 1;
  const why = review.issues[0] ? `: ${review.issues[0].replace(/[.\s]+$/u, "")}` : "";
  return {
    reason: "WEAK_DESIGN",
    // The Visual Director's own verdict, so it signs the hand-off (the Manager signs the rest).
    signedBy: "VISUAL_DIRECTOR",
    issues: review.issues.map((message) => ({ path: "design", message })),
    message: `says the design of ${post.ref} is still weak after ${iterations} iteration${iterations === 1 ? "" : "s"} (${review.score}/10${why})`,
  };
}

/* ─── The contact sheet ─────────────────────────────────────────────────────────────────────── */

interface ReviewSheet {
  image: ReviewImage;
  sheet: DesignSheet;
  /** Where the PNG was kept; null when Storage refused it. */
  key: string | null;
}

/** Where a design's contact sheet is kept, per attempt (the review's evidence). */
export function designSheetKey(
  post: Pick<Post, "id" | "clientId">,
  basis: string,
  attempt: number,
): string {
  return assertStorageKey(
    `clients/${post.clientId}/designs/${post.id}-${basis.slice(0, 8)}-a${attempt}.png`,
  );
}

/** The clip's URL the browser (or the placeholder) would load it from. */
function clipSrc(deps: Deps, clip: VideoClip): string {
  return clip.url ?? (clip.storageKey ? deps.storage.publicUrl(clip.storageKey) : "/missing");
}

/**
 * The reel's scenes as the designed composition's clips: the master of each spec scene, held for
 * its script scene. A scene without a master (takes out of step with the copy, which QA's gate
 * sends back before approval) gets a stand-in, so the sheet's timing still reads; `complete` says
 * whether every scene has its real clip (only then does the engine render the sheet).
 */
function sheetClips(
  deps: Deps,
  subject: DesignSubject,
  spec: CompositionSpec,
): { inputs: ReelClipInput[]; clips: VideoClip[]; complete: boolean } {
  const { copy, masters } = subject;
  const clips = sceneClipsOf(copy, masters);
  const byScene = new Map(clips.map((clip) => [clip.sceneIndex, clip]));
  const scenes = copy.script?.scenes ?? [];
  let complete = true;
  const inputs = spec.scenes.map((scene): ReelClipInput => {
    const clip = byScene.get(scene.sceneIndex);
    if (clip) {
      return {
        sceneIndex: clip.sceneIndex,
        kind: clip.kind,
        mimeType: clip.mimeType,
        src: clipSrc(deps, clip),
        durationSec: clip.durationSec,
        renderedSec: clip.renderedSec,
      };
    }
    complete = false;
    const scripted = scenes.find((candidate) => candidate.index === scene.sceneIndex);
    return {
      sceneIndex: scene.sceneIndex,
      kind: "IMAGE",
      src: "/missing",
      durationSec: scripted?.durationSec ?? 1,
    };
  });
  return { inputs, clips, complete: complete && clips.length === spec.scenes.length };
}

/**
 * The sheet for `spec`: the engine's stills of the designed reel when the assembler renders them,
 * else tiles drawn from the spec (placeholder: true), composed, kept in Storage and downscaled for
 * the review. An engine that fails on the stills falls back to the placeholder with a warning:
 * the review still runs.
 */
async function contactSheetFor(
  deps: Deps,
  subject: DesignSubject,
  spec: CompositionSpec,
  brand: BrandContext,
  attempt: number,
): Promise<ReviewSheet> {
  const { post, client } = subject;
  const style = brand.visualStyle;
  const { inputs, clips, complete } = sheetClips(deps, subject, spec);
  const props = toDesignedProps({
    clips: inputs,
    spec,
    fonts: style.typography,
    palette: style.palette,
    brandName: client.name,
    musicSrc: null,
    logoSrc: client.logoUrl,
  });
  const frames = designedSheetFrames(props);

  let composed: ContactSheet | null = null;
  let placeholder = true;
  const renderStills = deps.videoAssembler.renderStills?.bind(deps.videoAssembler);
  if (renderStills && complete) {
    const request: VideoAssembleRequest = {
      clips,
      overlays: [],
      outKey: assertStorageKey(`clients/${post.clientId}/designs/${post.id}-sheet.mp4`),
      fonts: style.typography,
      palette: style.palette,
      brandName: client.name,
      brandLogoUrl: client.logoUrl,
      composition: { kind: "designed", spec, musicUrl: null },
    };
    try {
      const stills = await renderStills(
        request,
        frames.map((frame) => frame.frame),
      );
      const tiles: SheetTile[] = stills.map((image, index) => ({
        image,
        label: frames[index]?.label ?? `frame ${index + 1}`,
      }));
      composed = await composeContactSheet(tiles);
      placeholder = false;
    } catch (error) {
      deps.logger.warn(
        { err: error, postId: post.id },
        "the video engine could not render the design's frames; the review sees a placeholder sheet",
      );
    }
  }
  composed ??= await renderDesignSheetPlaceholder({
    spec,
    frames,
    palette: style.palette,
    fonts: style.typography,
    brandName: client.name,
  });

  const key = designSheetKey(post, subject.basis, attempt);
  let kept: string | null = key;
  try {
    await deps.storage.put(key, composed.png, "image/png");
  } catch (error) {
    kept = null;
    deps.logger.warn({ err: error, postId: post.id, key }, "the contact sheet could not be kept");
  }
  const image = await toReviewImage(composed.png);
  return {
    image,
    key: kept,
    sheet: {
      tiles: frames.map((frame, index) => sheetTile(frame, index)),
      columns: composed.columns,
      rows: composed.rows,
      width: composed.width,
      height: composed.height,
      placeholder,
    },
  };
}

function sheetTile(frame: DesignedSheetFrame, index: number): DesignSheet["tiles"][number] {
  return {
    index,
    frame: frame.frame,
    sec: frame.sec,
    sceneIndex: frame.sceneIndex,
    label: frame.label,
  };
}
