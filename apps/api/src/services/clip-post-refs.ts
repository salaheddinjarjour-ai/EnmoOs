import type { DbClient, DbTransaction } from "@enmo/db";
import {
  CLIP_ASSET_PROVIDER,
  ClipAssetSource,
  type ClipPostRef,
  type PostSource,
} from "@enmo/shared";

/*
 * Which post a clip became. A clip post's video is an Asset of the post (provider "clip") whose
 * params say which clip it was copied from (ClipAssetSource, under `fromClip`), so there is no
 * column on the clip: the post that is "live" for a clip is the newest such asset whose post still
 * exists and whose campaign isn't archived. A post that was deleted has no asset row pointing at
 * it any more, and an archived campaign's posts are out of play, so either lets the clip become a
 * post again.
 */

type Db = DbClient | DbTransaction;

const POST_REF_SELECT = { id: true, ref: true, status: true, campaignId: true } as const;

function sourceClipOf(params: unknown): string | null {
  const parsed = ClipAssetSource.safeParse((params as { fromClip?: unknown } | null)?.fromClip);
  return parsed.success ? parsed.data.clipId : null;
}

/** Where a post came from, when its video is a copy of a clip (PostDto.source). */
export function clipSourceOf(assets: readonly { params: unknown }[]): PostSource | null {
  for (const asset of assets) {
    const clipId = sourceClipOf(asset.params);
    if (clipId) return { kind: "clip", clipId };
  }
  return null;
}

/** The live post of each clip (clip id → post), for the clips that have one. */
export async function clipPostsOf(
  db: Db,
  clips: readonly { id: string; clientId: string }[],
): Promise<Map<string, ClipPostRef>> {
  const found = new Map<string, ClipPostRef>();
  if (clips.length === 0) return found;
  const rows = await db.asset.findMany({
    where: {
      provider: CLIP_ASSET_PROVIDER,
      role: "SHOT",
      clientId: { in: [...new Set(clips.map((clip) => clip.clientId))] },
      post: { is: { campaign: { status: { not: "ARCHIVED" } } } },
      OR: clips.map((clip) => ({ params: { path: ["fromClip", "clipId"], equals: clip.id } })),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { params: true, post: { select: POST_REF_SELECT } },
  });
  for (const row of rows) {
    const clipId = sourceClipOf(row.params);
    if (clipId && row.post && !found.has(clipId)) found.set(clipId, row.post);
  }
  return found;
}

/** The clip's live post, or null. */
export async function liveClipPost(db: Db, clip: { id: string; clientId: string }) {
  return (await clipPostsOf(db, [clip])).get(clip.id) ?? null;
}
