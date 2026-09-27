import type { Asset, DbClient, DbTransaction, Prisma } from "@enmo/db";
import {
  adapterCopyOf,
  COPY_SHAPE_BY_POST_TYPE,
  CopywriterOutput,
  PostVariantOverlay,
  VariantFrameParams,
  type Platform,
  type PostType,
  type QaVariant,
  type StoredVariantVideo,
} from "@enmo/shared";
import { parseStored } from "../lib/stored";

/*
 * How the Adapter's output is stored (DESIGN §B "PostVariant", "Asset"; §F "Adapter formats"), read
 * by the variants loop (variants.ts), the approval hash, Manager QA, publishing and the post DTO:
 *
 *   - A frame is an Asset with role VARIANT_FRAME, the post's clientId/campaignId/postId, variantId
 *     and position (0-based, reading order), parentAssetId = the master take it is cut from, and
 *     params = VariantFrameParams {sourceAssetId, crop, overlay, taskId}. A variant's current
 *     frames (isCurrent) are what it shows and publishes; a re-adapt makes the next version.
 *   - PostVariant.overlay = PostVariantOverlay {video: StoredVariantVideo | null}: a video
 *     variant's assembled video (REEL, TIKTOK), null for photo variants and until video.assemble ran.
 */

type Db = DbClient | DbTransaction;

/** A variant's current frames, as a `frames` relation filter. */
export const CURRENT_FRAME_WHERE = {
  role: "VARIANT_FRAME",
  isCurrent: true,
} as const satisfies Prisma.AssetWhereInput;

/** Reading order; the id only breaks a tie no well-formed variant has. */
export function frameOrder(): Prisma.AssetOrderByWithRelationInput[] {
  return [{ position: "asc" }, { id: "asc" }];
}

/** The variant's current frames in reading order. */
export function currentFramesOf(db: Db, variantId: string): Promise<Asset[]> {
  return db.asset.findMany({
    where: { variantId, ...CURRENT_FRAME_WHERE },
    orderBy: frameOrder(),
  });
}

/** A frame's plan (Asset.params); a row that doesn't match is a StoredDataError. */
export function frameParams(frame: Pick<Asset, "id" | "params">): VariantFrameParams {
  return parseStored(VariantFrameParams, frame.params, `Asset ${frame.id}.params`);
}

/** The variant's assembled video, or null (a photo variant, or one not assembled yet). */
export function variantVideoOf(variant: {
  id: string;
  overlay: Prisma.JsonValue | null;
}): StoredVariantVideo | null {
  if (variant.overlay === null) return null;
  return parseStored(PostVariantOverlay, variant.overlay, `PostVariant ${variant.id}.overlay`)
    .video;
}

/** The overlay text set on each frame, in frame order; frames without one are left out. */
export function frameOverlaysOf(frames: readonly Pick<Asset, "id" | "params">[]): string[] {
  return frames.flatMap((frame) => {
    const text = frameParams(frame).overlay?.text;
    return text ? [text] : [];
  });
}

/** Post types whose variants are one video joined from the scenes' clips (always 9:16). */
export function isVideoPostType(type: PostType): boolean {
  return COPY_SHAPE_BY_POST_TYPE[type] === "script";
}

/**
 * ManagerQaInput.variants: each variant with its frames' overlay text, in the post's platform
 * order; null while the Adapter hasn't cut a frame for the post (a pipeline without adapt, where
 * only the Publisher's variants exist).
 */
export async function qaVariantsOf(db: Db, postId: string): Promise<QaVariant[] | null> {
  const post = await db.post.findUniqueOrThrow({
    where: { id: postId },
    select: {
      platforms: true,
      variants: {
        select: {
          platform: true,
          format: true,
          caption: true,
          hashtags: true,
          frames: {
            where: CURRENT_FRAME_WHERE,
            orderBy: frameOrder(),
            select: { id: true, params: true },
          },
        },
      },
    },
  });
  if (!post.variants.some((variant) => variant.frames.length > 0)) return null;
  const byPlatform = new Map<Platform, (typeof post.variants)[number]>(
    post.variants.map((variant) => [variant.platform, variant]),
  );
  return post.platforms.flatMap((platform) => {
    const variant = byPlatform.get(platform);
    if (!variant) return [];
    return [
      {
        platform,
        format: variant.format,
        caption: variant.caption,
        hashtags: variant.hashtags,
        frameCount: variant.frames.length,
        overlays: variant.frames.map((frame) => frameParams(frame).overlay?.text ?? null),
      },
    ];
  });
}

/**
 * Whether an edit to `copy` leaves the post's cut frames showing old words: the post has current
 * frames and the copy the Adapter reads (slides, on-screen text, scene overlays) changed.
 */
export async function frameWordsChanged(
  db: Db,
  post: { id: string; copy: unknown },
  copy: CopywriterOutput,
): Promise<boolean> {
  const previous = CopywriterOutput.safeParse(post.copy);
  // adapterCopyOf builds its objects in a fixed key order, so equal words stringify equally.
  if (
    previous.success &&
    JSON.stringify(adapterCopyOf(previous.data)) === JSON.stringify(adapterCopyOf(copy))
  ) {
    return false;
  }
  const frames = await db.asset.count({
    where: { variant: { postId: post.id }, ...CURRENT_FRAME_WHERE },
  });
  return frames > 0;
}
