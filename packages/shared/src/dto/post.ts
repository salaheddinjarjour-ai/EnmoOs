import { z } from "zod";
import { ApprovalStatus, Platform, PostStatus, PostType, PublishStatus } from "../enums";
import { KanbanColumn, StatusPill } from "../status";
import {
  COPY_LIMITS,
  CopywriterOutput,
  PlatformCaption,
  Scene,
  Script,
  Slide,
} from "../contracts/copywriter";
import { ADAPTER_LIMITS, AdapterFrame } from "../contracts/adapter";
import { CompositionSpec } from "../contracts/designer";
import { Issue } from "../contracts/issues";
import { AssetThumbDto } from "./asset";
import { PostClientReview } from "./client-review";
import { Id, IsoDate, IsoDateTime, listResponse } from "./common";
import { PostVariantDto } from "./variant";

/** The post's open (or latest) approval round, enough for a card's buttons. */
export const ApprovalSummary = z.object({
  id: Id,
  round: z.int().positive(),
  status: ApprovalStatus,
  currentStep: z.int().nonnegative(),
  stepCount: z.int().positive(),
  /** Name of the current step ("Manager review"). */
  stepName: z.string().nullable(),
  /** Whether the viewer may decide the current step now. */
  canDecide: z.boolean(),
});
export type ApprovalSummary = z.infer<typeof ApprovalSummary>;

/**
 * Where the post stands on one of its platforms: its variant and that variant's publish job, when
 * they exist. `status` null means nothing is scheduled there yet. `suggestedFor` is a time the
 * Publisher (or a teammate) suggested that waits for a manager's approval in the publishing plan
 * (milestone 7): suggested, not scheduled.
 */
export const PostPlatformPublishDto = z.object({
  platform: Platform,
  variantId: Id.nullable(),
  jobId: Id.nullable(),
  status: PublishStatus.nullable(),
  scheduledFor: IsoDateTime.nullable(),
  publishedAt: IsoDateTime.nullable(),
  /** The live post (a https://dryrun.enmo.marketing/… URL for a dry run). */
  liveUrl: z.string().nullable(),
  dryRun: z.boolean().nullable(),
  lastError: z.string().nullable(),
  suggestedFor: IsoDateTime.nullable(),
});
export type PostPlatformPublishDto = z.infer<typeof PostPlatformPublishDto>;

/**
 * Where a post came from when no plan made it. A clip post (POST /v1/clips/:id/post) has no
 * agents behind it: nobody can ask them for changes, so its caption is edited by hand.
 */
export const PostSource = z.object({ kind: z.literal("clip"), clipId: Id });
export type PostSource = z.infer<typeof PostSource>;

export const PostDto = z.object({
  id: Id,
  campaignId: Id,
  clientId: Id,
  ref: z.string(),
  type: PostType,
  platforms: z.array(Platform),
  status: PostStatus,
  /** From postPlacement(status): where the card sits and which pill it shows. */
  column: KanbanColumn,
  pill: StatusPill,
  /** Past human approval: the card gets the green border. */
  approved: z.boolean(),
  failed: z.boolean(),
  targetDate: IsoDate.nullable(),
  pillar: z.string().nullable(),
  angle: z.string().nullable(),
  hook: z.string().nullable(),
  copy: CopywriterOutput.nullable(),
  /**
   * The current take of each of the post's shots (role SHOT, isCurrent), in shot order: scene or
   * slide order, else shot id. Empty until the Visual Director has planned its shots.
   */
  currentAssets: z.array(AssetThumbDto),
  /** A current shot is the mock provider's stand-in: its prompt on a coloured card, not a render. */
  placeholderVisuals: z.boolean(),
  humanEditCount: z.int().nonnegative(),
  /**
   * Whether PATCH /posts/:id/copy would take an edit now: the post has copy in a
   * COPY_EDITABLE_STATUSES status, no agent work is pending on it and its campaign isn't archived.
   * The API answers 409 otherwise.
   */
  editable: z.boolean(),
  revision: z.int().nonnegative(),
  needsAttention: z.boolean(),
  attentionReason: z.string().nullable(),
  qaNotes: z.string().nullable(),
  approvedAt: IsoDateTime.nullable(),
  liveAt: IsoDateTime.nullable(),
  /** One entry per platform of the post, in `platforms` order. */
  publishing: z.array(PostPlatformPublishDto),
  /**
   * The post's platform variants in `platforms` order (a platform that can't take the post type
   * has none): the Adapter's native frames once it has run, or the variants the Publisher made to
   * schedule a post without them. Empty before either.
   */
  variants: z.array(PostVariantDto),
  currentApproval: ApprovalSummary.nullable(),
  /**
   * What the client said through a review link, and whether the post waits for it. Left out for a
   * client with no review link, no answer and the approval switch off.
   */
  clientReview: PostClientReview.optional(),
  /** Left out for a post the agents made from a plan. */
  source: PostSource.optional(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type PostDto = z.infer<typeof PostDto>;

/** GET /v1/posts */
export const PostListQuery = z.object({
  clientId: Id.optional(),
  campaignId: Id.optional(),
  status: PostStatus.optional(),
  platform: Platform.optional(),
});
export type PostListQuery = z.infer<typeof PostListQuery>;

export const PostListResponse = listResponse(PostDto);
export type PostListResponse = z.infer<typeof PostListResponse>;

/**
 * Hard bounds on a human copy edit, on top of the CopywriterOutput shape. The caption and hashtag
 * limits are the Copywriter contract's own; the rest keep any one field, and the whole body, small
 * enough to check cheaply. The contract rules that depend on the post (its type and platforms)
 * are checked by the API and answered with a 422.
 */
export const EDITED_COPY_BOUNDS = {
  /** Any other text field: no longer than a caption. */
  textMaxChars: COPY_LIMITS.captionMaxChars,
  hashtagMaxChars: 100,
  platformCaptionsMax: 10,
  /** The Copywriter contract's own: every scene gets a shot, and a post plans at most so many. */
  scenesMax: COPY_LIMITS.scenesMax,
  /** PATCH /posts/:id/copy body limit, in bytes. */
  bodyMaxBytes: 128 * 1024,
} as const;

const EditedText = z.string().max(EDITED_COPY_BOUNDS.textMaxChars);
const EditedCaption = z.string().max(COPY_LIMITS.captionMaxChars);

/** CopywriterOutput as a human may send it (PATCH /posts/:id/copy). */
export const EditedCopy = CopywriterOutput.extend({
  caption: EditedCaption,
  hashtags: z
    .array(z.string().max(EDITED_COPY_BOUNDS.hashtagMaxChars))
    .max(COPY_LIMITS.hashtagsMax),
  cta: EditedText,
  altText: EditedText,
  platformCaptions: z
    .array(PlatformCaption.extend({ caption: EditedCaption }))
    .max(EDITED_COPY_BOUNDS.platformCaptionsMax),
  script: Script.extend({
    hookText: EditedText,
    scenes: z
      .array(
        Scene.extend({ voiceover: EditedText, overlayText: EditedText, visualNote: EditedText }),
      )
      .min(1)
      .max(EDITED_COPY_BOUNDS.scenesMax),
  }).nullable(),
  slides: z
    .array(Slide.extend({ headline: EditedText, body: EditedText }))
    .max(COPY_LIMITS.slidesMax)
    .nullable(),
  onScreenText: EditedText.nullable(),
});
export type EditedCopy = z.infer<typeof EditedCopy>;

/**
 * PATCH /v1/posts/:id/copy → PostDto. Replaces Post.copy with the edited copy; increments
 * humanEditCount; after approval it reopens approval. Banned words → 422 with
 * BannedWordsErrorDetails as `error.details`; copy that breaks the Copywriter contract for this
 * post (DESIGN §C: its shape, script timing, slides, one caption per platform, hashtags) → 422
 * with CopyRuleErrorDetails. A post that isn't PostDto.editable → 409.
 */
export const UpdatePostCopyRequest = z.object({
  copy: EditedCopy,
});
export type UpdatePostCopyRequest = z.infer<typeof UpdatePostCopyRequest>;

/** One platform's frames as the Studio's editor laid them out (AdapterFrame: source, crop, words). */
export const CutFramesRequest = z.object({
  platform: Platform,
  frames: z.array(AdapterFrame).min(1).max(ADAPTER_LIMITS.framesMax),
});
export type CutFramesRequest = z.infer<typeof CutFramesRequest>;

/** The most a person may say about a version in the Versions panel. */
export const CUT_NOTE_MAX_CHARS = 200;

/**
 * PUT /v1/posts/:id/cut → PostDto: the deliverable as the Studio's editor saved it, with no agent
 * call. The copy (scene words and timing, slides, text) is held to the Copywriter contract and the
 * banned words as PATCH /posts/:id/copy holds an edit; a reel's design to the composition rules
 * (@enmo/shared design-rules) against that copy; a photo post's frames to the Adapter contract.
 * 422 with CopyRuleErrorDetails (`issues`, each at its field's path) and nothing stored when any
 * rule breaks; 409 when the post can't be edited now (PostDto.editable). What changed is cut
 * again in place (the frames, a video's render), the post waits on approval while it renders, and
 * a new round opens once the new cut is ready; a version is recorded for the Versions panel.
 */
export const SaveCutRequest = z.object({
  copy: EditedCopy,
  /** The composition of a reel; null for a photo post. */
  design: CompositionSpec.nullable(),
  /**
   * The frames per platform; null keeps each variant's current frames (they are cut again when
   * the design or the words changed).
   */
  frames: z.array(CutFramesRequest).max(ADAPTER_LIMITS.targetsMax).nullable(),
  /**
   * At each position, the index the scene (or slide) had before the save, when the order changed;
   * null when it didn't. The takes follow their scenes.
   */
  order: z.array(z.int().nonnegative()).max(EDITED_COPY_BOUNDS.scenesMax).nullable(),
  /** What to call this version; "" lets the API describe the change. */
  note: z.string().max(CUT_NOTE_MAX_CHARS),
});
export type SaveCutRequest = z.infer<typeof SaveCutRequest>;

/** POST /v1/posts/:id/cut/restore → PostDto: an earlier version saved again, as a new version. */
export const RestoreCutRequest = z.object({ versionId: Id });
export type RestoreCutRequest = z.infer<typeof RestoreCutRequest>;

/** The broken Copywriter contract rules, each at the JSON path of its field ("" for the copy). */
export const CopyRuleErrorDetails = z.object({
  issues: z.array(Issue).min(1),
});
export type CopyRuleErrorDetails = z.infer<typeof CopyRuleErrorDetails>;

/** A banned-word hit as returned in 422 error details (see banned-words.ts BannedWordHit). */
export const BannedWordHitDto = z.object({
  path: z.string(),
  term: z.string(),
  index: z.int().nonnegative(),
  length: z.int().nonnegative(),
  match: z.string(),
});
export type BannedWordHitDto = z.infer<typeof BannedWordHitDto>;

export const BannedWordsErrorDetails = z.object({
  bannedWords: z.array(BannedWordHitDto).min(1),
});
export type BannedWordsErrorDetails = z.infer<typeof BannedWordsErrorDetails>;
