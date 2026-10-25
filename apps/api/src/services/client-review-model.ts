import { createHash } from "node:crypto";
import {
  variantTextOf,
  type ClientDecision,
  type Platform,
  type PostClientAnswer,
  type PostClientReview,
  type PostDto,
  type PostStatus,
  type PublicReviewPlatform,
  type PublicReviewStage,
  type PublicReviewVisual,
} from "@enmo/shared";

/*
 * Approval by link, the parts that need no database (Phase 2, unit A): what a client is shown of a
 * post, which version of it that is, and what their answer means now. A post is reviewed in the
 * form it goes out in, per platform: each platform's caption and its pictures. The version is a
 * hash of exactly that, so an answer stays valid while the client would still see the same thing
 * and goes out of date the moment they wouldn't: a caption edit, a retake, a new frame. It
 * deliberately ignores how the post is stored (the Publisher turns a platform's caption into a
 * variant row when it schedules, with the same words), so scheduling never makes an answer stale.
 */

/** Posts a client is asked about: waiting for the team's approval, approved, or already planned. */
export const REVIEWABLE_STATUSES = [
  "PENDING_APPROVAL",
  "APPROVED",
  "SCHEDULED",
] as const satisfies readonly PostStatus[];

const STAGE: Partial<Record<PostStatus, PublicReviewStage>> = {
  PENDING_APPROVAL: "REVIEW",
  APPROVED: "APPROVED",
  SCHEDULED: "SCHEDULED",
};

/** The client-facing stage of a reviewable post; null for a post the client isn't shown. */
export function reviewStage(status: PostStatus): PublicReviewStage | null {
  return STAGE[status] ?? null;
}

/** The parts of a post's DTO a client's view is made from. */
export type ReviewSource = Pick<
  PostDto,
  "type" | "platforms" | "copy" | "currentAssets" | "variants"
>;

/**
 * What the platform's post shows: the assembled video if there is one, else the Adapter's frames,
 * else the post's current takes. Only finished pictures with an address, in reading order.
 */
function visualsOf(post: ReviewSource, platform: Platform): PublicReviewVisual[] {
  const variant = post.variants.find((candidate) => candidate.platform === platform);
  const video = variant?.video;
  if (video?.url) {
    return [
      {
        id: `video:${video.url}`,
        kind: "VIDEO",
        url: video.url,
        posterUrl: video.posterUrl,
        width: null,
        height: null,
      },
    ];
  }
  const frames = (variant?.frames ?? []).flatMap((frame) =>
    frame.status === "READY" && frame.url
      ? [
          {
            id: frame.assetId,
            kind: frame.mimeType?.startsWith("video/") ? ("VIDEO" as const) : ("IMAGE" as const),
            url: frame.url,
            posterUrl: null,
            width: frame.width,
            height: frame.height,
          },
        ]
      : [],
  );
  if (frames.length > 0) return frames;
  return post.currentAssets.flatMap((take) =>
    take.status === "READY" && take.url
      ? [
          {
            id: take.id,
            kind: take.kind,
            url: take.url,
            posterUrl: take.posterUrl,
            width: take.width,
            height: take.height,
          },
        ]
      : [],
  );
}

/** The post as it goes out on each of its platforms, in the post's platform order. */
export function reviewPlatforms(post: ReviewSource): PublicReviewPlatform[] {
  return post.platforms.map((platform) => {
    const variant = post.variants.find((candidate) => candidate.platform === platform);
    const text = variant
      ? { caption: variant.caption, hashtags: variant.hashtags }
      : post.copy
        ? variantTextOf(post.copy, platform)
        : { caption: "", hashtags: [] };
    return {
      platform,
      caption: text.caption,
      hashtags: [...text.hashtags],
      visuals: visualsOf(post, platform),
    };
  });
}

/** Names the version of the post a client is looking at; changes whenever what they'd see changes. */
export function reviewVersion(post: ReviewSource): string {
  const platforms = reviewPlatforms(post)
    .map(({ platform, caption, hashtags, visuals }) => [
      platform,
      caption,
      hashtags,
      visuals.map((visual) => visual.id),
    ])
    .sort((a, b) => (a[0]! < b[0]! ? -1 : a[0]! > b[0]! ? 1 : 0));
  return createHash("sha256")
    .update(JSON.stringify([post.type, platforms]))
    .digest("hex");
}

/** A stored answer, as far as its meaning goes. */
export interface StoredAnswer {
  id: string;
  decision: ClientDecision;
  comment: string | null;
  reviewerName: string;
  contentHash: string;
  handledAt: Date | null;
  createdAt: Date;
}

/** Whether the client's newest answer approves the version of the post as it is now. */
export function approvesVersion(latest: StoredAnswer | null, version: string): boolean {
  return latest?.decision === "APPROVED" && latest.contentHash === version;
}

export function postClientAnswer(answer: StoredAnswer, version: string): PostClientAnswer {
  return {
    id: answer.id,
    decision: answer.decision,
    comment: answer.comment,
    reviewerName: answer.reviewerName,
    answeredAt: answer.createdAt.toISOString(),
    outOfDate: answer.contentHash !== version,
    handledAt: answer.handledAt?.toISOString() ?? null,
  };
}

/**
 * PostDto.clientReview. Left out (undefined) for a post nobody has asked the client about:
 * approval isn't required and the client never answered. `waiting`: required, approved by the team
 * and held for the client's approval of this version.
 */
export function postClientReviewOf(input: {
  required: boolean;
  status: PostStatus;
  version: string;
  latest: StoredAnswer | null;
}): PostClientReview | undefined {
  const { required, status, version, latest } = input;
  if (!required && !latest) return undefined;
  return {
    required,
    waiting: required && status === "APPROVED" && !approvesVersion(latest, version),
    answer: latest ? postClientAnswer(latest, version) : null,
  };
}
