import { t, tPlural } from "@/i18n";
import type {
  CampaignDto,
  PostClientReview,
  PublicReviewAnswer,
  PublicReviewPlatform,
  PublicReviewPost,
  PublicReviewStage,
} from "@enmo/shared";

/*
 * Approval by link, the words and grouping around it (Phase 2, unit A). Pure, so it is unit-tested:
 * what the client's page says about each post, how a post's platforms are grouped when they carry
 * the same words and pictures, and how the team's screens put the client's answer into a line.
 */

/* ─── the client's page ──────────────────────────────────────────────────────────────────────── */

/** The id of the page's "Your name" field, so a card can send the client back to it. */
export const REVIEWER_NAME_FIELD = "reviewer-name";

export const STAGE_LABEL: Readonly<Record<PublicReviewStage, string>> = {
  REVIEW: t("Waiting for your answer"),
  APPROVED: t("Approved by the team"),
  SCHEDULED: t("Planned to go out"),
};

/** A post the client still has to answer: never answered, or answered about an earlier version. */
export function needsAnswer(post: Pick<PublicReviewPost, "answer">): boolean {
  return !post.answer || post.answer.outOfDate;
}

/** The heading line of the page: how many posts wait for the client, in plain words. */
export function pageSummary(posts: readonly Pick<PublicReviewPost, "answer">[]): string {
  if (posts.length === 0)
    return t("Nothing is ready for you to review yet. Please check back soon.");
  const waiting = posts.filter(needsAnswer).length;
  if (waiting === 0) return t("Thank you. You have answered every post.");
  return tPlural(waiting, {
    one: "{count} post is waiting for your answer. Read it, then approve it or ask for changes.",
    other:
      "{count} posts are waiting for your answer. Read each one, then approve it or ask for changes.",
  });
}

/** What the client said about a post, in their own voice: "You approved this." */
export function ownAnswerLine(answer: PublicReviewAnswer): string {
  if (answer.outOfDate) {
    return answer.decision === "APPROVED"
      ? t("You approved an earlier version. It changed since, so please look again.")
      : t("You asked for changes to an earlier version. It changed since, so please look again.");
  }
  return answer.decision === "APPROVED" ? t("You approved this.") : t("You asked for changes.");
}

export interface PlatformGroup {
  /** The platforms that carry exactly this caption, hashtags and pictures. */
  platforms: PublicReviewPlatform["platform"][];
  caption: string;
  hashtags: string[];
  visuals: PublicReviewPlatform["visuals"];
}

/** Platforms with the same words and pictures shown once, in the post's platform order. */
export function groupPlatforms(platforms: readonly PublicReviewPlatform[]): PlatformGroup[] {
  const groups = new Map<string, PlatformGroup>();
  for (const platform of platforms) {
    const key = JSON.stringify([
      platform.caption,
      platform.hashtags,
      platform.visuals.map((visual) => visual.id),
    ]);
    const group = groups.get(key);
    if (group) group.platforms.push(platform.platform);
    else {
      groups.set(key, {
        platforms: [platform.platform],
        caption: platform.caption,
        hashtags: platform.hashtags,
        visuals: platform.visuals,
      });
    }
  }
  return [...groups.values()];
}

/** A hashtag as it is written, whether or not the copy stored its "#". */
export function hashtagText(tag: string): string {
  return tag.startsWith("#") ? tag : `#${tag}`;
}

/* ─── the team's screens ─────────────────────────────────────────────────────────────────────── */

const CLIP = 140;

function clipped(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= CLIP ? flat : `${flat.slice(0, CLIP - 1).trimEnd()}…`;
}

/** What the two buttons on a change request do, said before anyone presses one. */
export const WAITING_ANSWER_HELP = t(
  "A client asked for changes. Request changes passes their words to the team's agents as your own request, and the post is reworked. Set aside closes the answer and leaves the post as it is.",
);

/** The toast after a change request is dealt with: what happened to the post. */
export function handledNotice(action: "SET_ASIDE" | "REQUEST_CHANGES", postRef: string): string {
  return action === "REQUEST_CHANGES"
    ? t("Sent on: {postRef} will be reworked with the client's words", { postRef })
    : t("Set aside: {postRef} is left as it is", { postRef });
}

/** A campaign can be sent to its client for review once posts are being made (and until it is archived). */
const REVIEWABLE_STATUSES: ReadonlySet<CampaignDto["status"]> = new Set([
  "PRODUCING",
  "ACTIVE",
  "COMPLETED",
]);

export function canReviewByLink(status: CampaignDto["status"]): boolean {
  return REVIEWABLE_STATUSES.has(status);
}

/**
 * One line for a post's tile: what the client said, or what it is waiting for. Null when the
 * client has no part in this post.
 */
export function clientReviewLine(review: PostClientReview | undefined): string | null {
  if (!review) return null;
  const { answer } = review;
  if (!answer) {
    return review.required ? t("Needs the client's approval before it is scheduled") : null;
  }
  const said = answerLine(answer);
  return review.waiting ? t("{answer}. Scheduling waits for the client", { answer: said }) : said;
}

function answerLine(answer: NonNullable<PostClientReview["answer"]>): string {
  const who = answer.reviewerName || t("The client");
  if (answer.decision === "APPROVED") {
    return answer.outOfDate
      ? t("{who} approved it (an earlier version)", { who })
      : t("{who} approved it", { who });
  }
  if (!answer.comment) {
    return answer.outOfDate
      ? t("{who} asked for changes (an earlier version)", { who })
      : t("{who} asked for changes", { who });
  }
  const words = clipped(answer.comment);
  return answer.outOfDate
    ? t("{who} asked for changes (an earlier version): “{words}”", { who, words })
    : t("{who} asked for changes: “{words}”", { who, words });
}

/** How the tile's client line is toned: green when it clears the way, amber when it holds it up. */
export function clientReviewTone(
  review: PostClientReview | undefined,
): "positive" | "warning" | "muted" {
  if (!review) return "muted";
  if (review.waiting) return "warning";
  const { answer } = review;
  if (!answer) return "muted";
  if (answer.outOfDate) return "muted";
  return answer.decision === "APPROVED" ? "positive" : "warning";
}
