import { z } from "zod";
import { AssetKind, ClientDecision, FeedbackTarget, Platform, PostType } from "../enums";
import { Id, IsoDate, IsoDateTime, NamedRef, VerbatimText, listResponse } from "./common";
import { PublicLinkHeader } from "./share-link";

/*
 * What a client said through a review link, team side and public side (Phase 2, unit A). The
 * client opens /review/<token> with no account, sees the campaign's posts that are ready for them
 * and answers each one: approved, or changes wanted with their own words. The latest answer per
 * post wins. An answer belongs to the version of the post the client saw (ClientReview.contentHash),
 * so an edit afterwards shows it as out of date instead of silently carrying it over.
 */

export const REVIEWER_NAME_MAX = 80;

/* ─── the public side ────────────────────────────────────────────────────────────────────────── */

/** One picture or video the client is looking at. */
export const PublicReviewVisual = z.object({
  id: z.string(),
  kind: AssetKind,
  url: z.string(),
  posterUrl: z.string().nullable(),
  width: z.int().positive().nullable(),
  height: z.int().positive().nullable(),
});
export type PublicReviewVisual = z.infer<typeof PublicReviewVisual>;

/** The post as it goes out on one platform. */
export const PublicReviewPlatform = z.object({
  platform: Platform,
  caption: z.string(),
  hashtags: z.array(z.string()),
  visuals: z.array(PublicReviewVisual),
});
export type PublicReviewPlatform = z.infer<typeof PublicReviewPlatform>;

/** The client's own latest answer about a post. */
export const PublicReviewAnswer = z.object({
  decision: ClientDecision,
  comment: z.string().nullable(),
  reviewerName: z.string(),
  answeredAt: IsoDateTime,
  /** The post changed after this answer: the client is asked again. */
  outOfDate: z.boolean(),
});
export type PublicReviewAnswer = z.infer<typeof PublicReviewAnswer>;

/** Where a post stands, in the client's words: still to be answered, approved by the team, planned. */
export const PublicReviewStage = z.enum(["REVIEW", "APPROVED", "SCHEDULED"]);
export type PublicReviewStage = z.infer<typeof PublicReviewStage>;

export const PublicReviewPost = z.object({
  id: Id,
  /** "p1", "p2": how the team and the client both point at a post. */
  ref: z.string(),
  type: PostType,
  stage: PublicReviewStage,
  targetDate: IsoDate.nullable(),
  platforms: z.array(PublicReviewPlatform),
  /** Names what the client is looking at; sent back with an answer so it lands on this version. */
  version: z.string().min(1).max(64),
  answer: PublicReviewAnswer.nullable(),
});
export type PublicReviewPost = z.infer<typeof PublicReviewPost>;

/** GET /v1/public/review/:token: nothing about the team, other clients or how the posts were made. */
export const PublicReviewResponse = z.object({
  header: PublicLinkHeader,
  campaignName: z.string(),
  posts: z.array(PublicReviewPost),
});
export type PublicReviewResponse = z.infer<typeof PublicReviewResponse>;

/**
 * The link's token as it arrives in the path. Any string: a malformed token gets the same 404 as an
 * unknown one, so nothing tells a guesser how close they are.
 */
export const PublicReviewParams = z.object({ token: z.string().min(1).max(256) });
export type PublicReviewParams = z.infer<typeof PublicReviewParams>;

export const PublicReviewPostParams = PublicReviewParams.extend({ postId: Id });
export type PublicReviewPostParams = z.infer<typeof PublicReviewPostParams>;

/**
 * POST /v1/public/review/:token/posts/:postId: the comment is kept word for word. `version` is the
 * one the page showed and is required: when the post changed since, the answer is refused (409)
 * rather than landing on a version the client never saw. An answer that doesn't say which version it
 * is about would be taken for one about whatever the post is now, and the scheduling gate trusts it.
 */
export const SubmitClientReviewRequest = z
  .object({
    decision: ClientDecision,
    comment: VerbatimText.optional(),
    reviewerName: z.string().trim().min(1).max(REVIEWER_NAME_MAX),
    version: z.string().min(1).max(64),
  })
  .refine((body) => body.decision !== "CHANGES_REQUESTED" || body.comment !== undefined, {
    message: "Say what you would like changed",
    path: ["comment"],
  });
export type SubmitClientReviewRequest = z.infer<typeof SubmitClientReviewRequest>;
export type SubmitClientReviewInput = z.input<typeof SubmitClientReviewRequest>;

/** The post again, with the answer just stored. */
export const SubmitClientReviewResponse = PublicReviewPost;
export type SubmitClientReviewResponse = z.infer<typeof SubmitClientReviewResponse>;

/* ─── the team's side ────────────────────────────────────────────────────────────────────────── */

/** What the team sees of the client's latest answer on a post (PostDto.clientReview.answer). */
export const PostClientAnswer = z.object({
  id: Id,
  decision: ClientDecision,
  comment: z.string().nullable(),
  reviewerName: z.string(),
  answeredAt: IsoDateTime,
  outOfDate: z.boolean(),
  /** A teammate dealt with a change request (sent it on, or set it aside). */
  handledAt: IsoDateTime.nullable(),
});
export type PostClientAnswer = z.infer<typeof PostClientAnswer>;

/**
 * On a post of a client with a review link or the approval switch on. `required`: the client's
 * approval gates scheduling (Client.requireClientApproval). `waiting`: the team approved it and it
 * is held until the client approves this version.
 */
export const PostClientReview = z.object({
  required: z.boolean(),
  waiting: z.boolean(),
  answer: PostClientAnswer.nullable(),
});
export type PostClientReview = z.infer<typeof PostClientReview>;

export const ClientReviewDto = z.object({
  id: Id,
  client: NamedRef,
  campaign: NamedRef,
  post: z.object({ id: Id, ref: z.string() }),
  decision: ClientDecision,
  comment: z.string().nullable(),
  reviewerName: z.string(),
  /** Who the link was made for, as the team labelled it. */
  linkLabel: z.string(),
  /** The post changed since the client answered. */
  outOfDate: z.boolean(),
  /** The newest answer about its post, whichever link it came through. */
  latest: z.boolean(),
  handledAt: IsoDateTime.nullable(),
  handledBy: NamedRef.nullable(),
  createdAt: IsoDateTime,
});
export type ClientReviewDto = z.infer<typeof ClientReviewDto>;

/** GET /v1/client-reviews: newest first. `unhandled`: the latest change requests nobody has dealt with. */
export const ClientReviewListQuery = z.object({
  clientId: Id.optional(),
  campaignId: Id.optional(),
  postId: Id.optional(),
  unhandled: z.stringbool().default(false),
});
export type ClientReviewListQuery = z.infer<typeof ClientReviewListQuery>;

export const ClientReviewListResponse = listResponse(ClientReviewDto);
export type ClientReviewListResponse = z.infer<typeof ClientReviewListResponse>;

/**
 * POST /v1/client-reviews/:id/handle. SET_ASIDE closes a change request without acting on it.
 * REQUEST_CHANGES passes it on as the handling teammate's own "Request changes" on the post's open
 * approval round, with the client's words as the feedback.
 */
export const HandleClientReviewRequest = z.object({
  action: z.enum(["SET_ASIDE", "REQUEST_CHANGES"]),
  target: FeedbackTarget.default("BOTH"),
});
export type HandleClientReviewRequest = z.infer<typeof HandleClientReviewRequest>;
export type HandleClientReviewInput = z.input<typeof HandleClientReviewRequest>;
