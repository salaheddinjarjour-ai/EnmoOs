import { intlLocale, t, tMessage } from "@/i18n";
import {
  COPY_LIMITS,
  campaignTakesClipPost,
  compileBannedWords,
  scanForBannedWords,
  type BannedWordMatcher,
  type CampaignDto,
  type ClipCandidateDto,
  type ClipPostRef,
  type Platform,
  type PostDto,
  type PostStatus,
} from "@enmo/shared";
import { clipLengthProblem } from "@/i18n/shared";
import { approvalsSearch } from "@/components/approvals/approvals-model";
import { bannedHitsOf, describeHits, ruleIssuesOf } from "@/components/post/copy-editing";
import type { BadgeTone } from "@/components/ui/Badge";
import { ApiError, errorMessage } from "@/lib/api";

/*
 * Pure logic of "Make a post" on a finished clip (Phase 2, unit G): which campaigns and platforms
 * the dialog offers, what its caption starts as and what is wrong with it while it is typed, how
 * the API's refusals land next to the field that caused them, and how a clip's card words where its
 * post stands. Nothing here touches the browser, so it is tested on its own.
 */

/** What the dialog and the card say a post made from a clip will do. */
export const CLIP_POST_PROMISE = t(
  "It goes to Approvals like any other post. Nothing is published until it is approved and scheduled.",
);

/** A clip can be made a post once it is rendered, and not while it already has one. */
export function canMakePost(clip: Pick<ClipCandidateDto, "status" | "post">): boolean {
  return clip.status === "READY" && clip.post === null;
}

/**
 * Whether "Request changes" is how a post is sent back. A post made from a clip has no agents
 * behind it; its caption is edited by hand instead (the API says the same with a 409).
 */
export function agentsCanRevise(post: Pick<PostDto, "source">): boolean {
  return post.source?.kind !== "clip";
}

/* ── what the dialog offers ── */

/** The client's campaigns a clip can go into: in production, newest first. */
export function postCampaigns(campaigns: readonly CampaignDto[], clientId: string): CampaignDto[] {
  return campaigns
    .filter(
      (campaign) => campaign.client?.id === clientId && campaignTakesClipPost(campaign.status),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || (a.id < b.id ? -1 : 1));
}

/** The recording's own campaign when it is among the options, else the only one there is. */
export function defaultCampaignId(
  options: readonly Pick<CampaignDto, "id">[],
  recordingCampaignId: string | null,
): string {
  if (recordingCampaignId && options.some((option) => option.id === recordingCampaignId)) {
    return recordingCampaignId;
  }
  return options.length === 1 ? options[0]!.id : "";
}

/** The caption it starts as: the line the clip opens on. */
export function defaultCaption(clip: Pick<ClipCandidateDto, "hook" | "title">): string {
  return clip.hook.trim() || clip.title.trim();
}

/** Platforms a clip of this length can go to, among the client's: the rest are shown but off. */
export function platformChoices(
  enabled: readonly Platform[],
  durationSec: number | null,
): { platform: Platform; problem: string | null }[] {
  return enabled.map((platform) => ({
    platform,
    problem: durationSec === null ? null : clipLengthProblem([platform], durationSec),
  }));
}

/** Every platform that can take the clip, all ticked to begin with. */
export function defaultPlatforms(
  choices: readonly { platform: Platform; problem: string | null }[],
) {
  return choices.filter((choice) => choice.problem === null).map((choice) => choice.platform);
}

/* ── what is wrong while it is typed ── */

export interface PostFormValues {
  campaignId: string;
  platforms: readonly Platform[];
  caption: string;
}

export interface PostFormProblems {
  campaign: string | null;
  platforms: string | null;
  caption: string | null;
}

/** The client's banned words, compiled once for the typing check. */
export function bannedMatcher(bannedWords: readonly string[]): BannedWordMatcher {
  return compileBannedWords(bannedWords);
}

/** What is wrong with a caption right now, in a sentence; null when nothing is. */
export function captionProblem(caption: string, matcher: BannedWordMatcher): string | null {
  if (caption.trim() === "") return t("Write a caption for the post.");
  if (caption.length > COPY_LIMITS.captionMaxChars) {
    const over = caption.length - COPY_LIMITS.captionMaxChars;
    return t("The caption is {over} characters over the {limit} a post allows.", {
      over: over.toLocaleString(intlLocale("en-US")),
      limit: COPY_LIMITS.captionMaxChars.toLocaleString(intlLocale("en-US")),
    });
  }
  return describeHits(scanForBannedWords({ caption }, matcher));
}

export function formProblems(
  values: PostFormValues,
  matcher: BannedWordMatcher,
  haveCampaigns: boolean,
): PostFormProblems {
  return {
    campaign: !haveCampaigns
      ? null
      : values.campaignId === ""
        ? t("Choose the campaign this post belongs to.")
        : null,
    platforms: values.platforms.length === 0 ? t("Choose at least one platform.") : null,
    caption: captionProblem(values.caption, matcher),
  };
}

/** The form can be sent: a campaign, a platform, and a caption with nothing wrong. */
export function canSubmit(problems: PostFormProblems, haveCampaigns: boolean): boolean {
  return (
    haveCampaigns &&
    problems.campaign === null &&
    problems.platforms === null &&
    problems.caption === null
  );
}

/* ── what the API said ── */

export interface PostFieldErrors {
  campaign: string | null;
  platforms: string | null;
  caption: string | null;
  /** Anything that belongs to no field. */
  general: string | null;
}

const NO_ERRORS: PostFieldErrors = {
  campaign: null,
  platforms: null,
  caption: null,
  general: null,
};

function fieldOf(details: unknown): string | null {
  const field = (details as { field?: unknown } | null | undefined)?.field;
  return typeof field === "string" ? field : null;
}

/** The API's refusal of "make a post", set next to what caused it. */
export function postFieldErrors(error: unknown): PostFieldErrors {
  if (!(error instanceof ApiError)) return { ...NO_ERRORS, general: errorMessage(error) };
  const hits = bannedHitsOf(error);
  if (hits.length > 0) return { ...NO_ERRORS, caption: describeHits(hits) };
  const rule = ruleIssuesOf(error).get("caption");
  if (rule) return { ...NO_ERRORS, caption: tMessage(rule) };
  const field = fieldOf(error.details);
  if (field === "platforms") return { ...NO_ERRORS, platforms: tMessage(error.message) };
  if (field === "campaignId") return { ...NO_ERRORS, campaign: tMessage(error.message) };
  if (error.status === 404 && /campaign/i.test(error.message)) {
    return { ...NO_ERRORS, campaign: t("That campaign isn't available any more. Choose another.") };
  }
  if (error.code === "CONFLICT" && (error.details as { postId?: unknown } | undefined)?.postId) {
    return { ...NO_ERRORS, general: t("This clip already has a post.") };
  }
  return { ...NO_ERRORS, general: errorMessage(error) };
}

/* ── where the post stands ── */

/** How a clip's card words its post: "waiting for approval", "scheduled", "published". */
export function postStanding(status: PostStatus): { label: string; tone: BadgeTone } {
  switch (status) {
    case "PENDING_APPROVAL":
      return { label: t("waiting for approval"), tone: "warning" };
    case "CHANGES_REQUESTED":
      return { label: t("changes requested"), tone: "warning" };
    case "APPROVED":
      return { label: t("approved, not scheduled yet"), tone: "neutral" };
    case "SCHEDULED":
      return { label: t("scheduled"), tone: "neutral" };
    case "PUBLISHING":
      return { label: t("publishing now"), tone: "warning" };
    case "LIVE":
    case "SCORED":
      return { label: t("published"), tone: "positive" };
    case "FAILED":
      return { label: t("failed to publish"), tone: "negative" };
    case "IDEA":
    case "DRAFTING":
    case "VISUALIZING":
    case "ADAPTING":
    case "QA":
      return { label: t("in progress"), tone: "muted" };
  }
}

/** "Post: waiting for approval". */
export function postStandingLine(status: PostStatus): string {
  return t("Post: {standing}", { standing: postStanding(status).label });
}

/**
 * Where a post's link goes: Approvals (filtered to its campaign) while it waits for a decision,
 * else its campaign, where every post of it is shown.
 */
export function postHref(
  post: Pick<ClipPostRef, "status" | "campaignId">,
  clientId: string,
): string {
  return post.status === "PENDING_APPROVAL"
    ? `/approvals${approvalsSearch({ clientId, platform: null, campaignId: post.campaignId })}`
    : `/brief/${encodeURIComponent(post.campaignId)}`;
}

export function postLinkLabel(post: Pick<ClipPostRef, "status" | "ref">): string {
  return post.status === "PENDING_APPROVAL"
    ? t("Open {ref} in Approvals", { ref: post.ref })
    : t("Open {ref}", { ref: post.ref });
}
