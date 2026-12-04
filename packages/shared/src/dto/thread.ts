import { z } from "zod";
import { AnswerBasis } from "../contracts/answer";
import { MessageIntent } from "../contracts/read";
import { CreationIntent } from "../creation-intent";
import { AgentName, MessageRole } from "../enums";
import { AspectRatio } from "../platform-rules";
import { Brief, BriefDraft } from "../contracts/common";
import { Issue } from "../contracts/issues";
import { IntakeClarify } from "../contracts/manager";
import { ProgressAggregate } from "../progress";
import { Id, IsoDateTime, NamedRef, listResponse } from "./common";

/* ChatMessage.payload by kind. The worker writes them with these schemas, the web renders them. */

/**
 * The one consolidated question (ClarifyCard). The draft is read as BriefDraft (nulls allowed),
 * so questions stored before the Manager wrote [] for unknown lists still parse.
 */
export const ClarifyPayload = IntakeClarify.omit({ kind: true, draft: true }).extend({
  draft: BriefDraft,
});
export type ClarifyPayload = z.infer<typeof ClarifyPayload>;

/** The resolved brief, read back to the user. */
export const BriefPayload = z.object({
  brief: Brief,
  confirmation: z.string(),
});
export type BriefPayload = z.infer<typeof BriefPayload>;

/** A proposed plan (PlanCard); the card loads GET /task-graphs/:graphId. */
export const PlanPayload = z.object({
  graphId: Id,
  version: z.int().positive(),
});
export type PlanPayload = z.infer<typeof PlanPayload>;

/** The single live progress line per graph (upserted, so it arrives as message.updated). */
export const ProgressPayload = z.object({
  graphId: Id,
  aggregate: ProgressAggregate,
  line: z.string(),
});
export type ProgressPayload = z.infer<typeof ProgressPayload>;

/** Posts that just landed in approval (PostCards + ApproveAllBar). */
export const PostCardPayload = z.object({
  postIds: z.array(Id).min(1),
});
export type PostCardPayload = z.infer<typeof PostCardPayload>;

/** A task the Arsenal gave up on (the Manager signs it). */
export const EscalationPayload = z.object({
  taskId: Id,
  agent: AgentName,
  action: z.string(),
  postId: Id.nullable(),
  postRef: z.string().nullable(),
  /** AgentEscalation.reason, e.g. INVALID_OUTPUT or REFUSED. */
  reason: z.string(),
  issues: z.array(Issue),
});
export type EscalationPayload = z.infer<typeof EscalationPayload>;

export const ImageState = z.enum(["making", "ready", "failed"]);
export type ImageState = z.infer<typeof ImageState>;

/**
 * One picture in a quick conversation, written when it is asked for and updated as it is made
 * (message.updated). `url` and `assetId` are set only once the file is stored.
 */
export const ImagePayload = z.object({
  requestId: Id,
  state: ImageState,
  /** The asset it became (EnmoLab opens it); null until ready. */
  assetId: Id.nullable(),
  version: z.int().positive(),
  url: z.string().nullable(),
  aspectRatio: AspectRatio,
  /** A stand-in the test server drew, never to be presented as the picture. */
  standIn: z.boolean(),
  /** A change to an earlier picture of this conversation, not a new one. */
  change: z.boolean(),
  /** Why it failed, in plain words. */
  error: z.string().nullable(),
  /**
   * What the Manager understood, in the language the person wrote in; null when their words went to
   * the image model as they were, and on pictures from before it was kept.
   */
  understood: z.string().nullable().default(null),
});
export type ImagePayload = z.infer<typeof ImagePayload>;

/** The one question asked when the words could mean one image or a campaign. */
export const IntentPayload = z.object({
  /** The person's message the question is about. */
  messageId: Id,
  options: z.array(CreationIntent).min(2),
  /** What they chose; null until they do. */
  chosen: CreationIntent.nullable(),
});
export type IntentPayload = z.infer<typeof IntentPayload>;

/** A campaign was started from this quick conversation; it has a conversation of its own. */
export const MovedPayload = z.object({
  threadId: Id,
  campaignId: Id,
  name: z.string(),
});
export type MovedPayload = z.infer<typeof MovedPayload>;

/** An answer about the client: the parts of the profile it rests on ([] when it holds none). */
export const AnswerPayload = z.object({
  basis: z.array(AnswerBasis),
  /** The person's message it answers. */
  questionId: Id,
});
export type AnswerPayload = z.infer<typeof AnswerPayload>;

/**
 * What a person's message in a quick conversation was read as, so the page knows whether an answer
 * is on its way. Null on every other text: a campaign's chat, an agent's note, an older message.
 */
export const TextPayload = z.object({ readAs: MessageIntent }).nullable();
export type TextPayload = z.infer<typeof TextPayload>;

const ChatMessageBase = z.object({
  id: Id,
  threadId: Id,
  role: MessageRole,
  /** The signing agent (role AGENT). */
  agent: AgentName.nullable(),
  /** The teammate who wrote it (role USER). */
  author: NamedRef.nullable(),
  content: z.string(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});

export const ChatMessageDto = z.discriminatedUnion("kind", [
  ChatMessageBase.extend({ kind: z.literal("TEXT"), payload: TextPayload }),
  ChatMessageBase.extend({ kind: z.literal("CLARIFY"), payload: ClarifyPayload }),
  ChatMessageBase.extend({ kind: z.literal("BRIEF"), payload: BriefPayload }),
  ChatMessageBase.extend({ kind: z.literal("PLAN"), payload: PlanPayload }),
  ChatMessageBase.extend({ kind: z.literal("PROGRESS"), payload: ProgressPayload }),
  ChatMessageBase.extend({ kind: z.literal("POST_CARD"), payload: PostCardPayload }),
  ChatMessageBase.extend({ kind: z.literal("ESCALATION"), payload: EscalationPayload }),
  ChatMessageBase.extend({ kind: z.literal("IMAGE"), payload: ImagePayload }),
  ChatMessageBase.extend({ kind: z.literal("INTENT"), payload: IntentPayload }),
  ChatMessageBase.extend({ kind: z.literal("MOVED"), payload: MovedPayload }),
  ChatMessageBase.extend({ kind: z.literal("ANSWER"), payload: AnswerPayload }),
]);
export type ChatMessageDto = z.infer<typeof ChatMessageDto>;

/** The payload schema per MessageKind, for writers that build a message before storing it. */
export const CHAT_MESSAGE_PAYLOAD = {
  TEXT: TextPayload,
  CLARIFY: ClarifyPayload,
  BRIEF: BriefPayload,
  PLAN: PlanPayload,
  PROGRESS: ProgressPayload,
  POST_CARD: PostCardPayload,
  ESCALATION: EscalationPayload,
  IMAGE: ImagePayload,
  INTENT: IntentPayload,
  MOVED: MovedPayload,
  ANSWER: AnswerPayload,
} as const;
export type ChatMessagePayload<K extends ChatMessageDto["kind"]> = z.infer<
  (typeof CHAT_MESSAGE_PAYLOAD)[K]
>;

/** GET /v1/threads/:id/messages — oldest first; `after` is a message id (exclusive cursor). */
export const ThreadMessagesQuery = z.object({
  after: Id.optional(),
});
export type ThreadMessagesQuery = z.infer<typeof ThreadMessagesQuery>;

export const ThreadMessagesResponse = listResponse(ChatMessageDto);
export type ThreadMessagesResponse = z.infer<typeof ThreadMessagesResponse>;

export const CHAT_MESSAGE_MAX_LENGTH = 8000;

/**
 * POST /v1/threads/:id/messages → ChatMessageDto (the stored user message). Taken as sent: the API
 * trims a brief turn, but a message that re-plans after a failed planning attempt is the plan's
 * change request, which reaches the Manager byte-for-byte (VerbatimText, so at most
 * VERBATIM_TEXT_MAX_LENGTH characters).
 *
 * In a quick conversation two more fields are read (a campaign's conversation ignores both):
 * `intent` when the person chose what they want, and `assetId` when the message is about one
 * picture of the conversation, which makes it a change to exactly that picture.
 */
export const PostMessageRequest = z.object({
  content: z
    .string()
    .max(CHAT_MESSAGE_MAX_LENGTH)
    .refine((text) => text.trim().length > 0, "Can't be blank"),
  intent: CreationIntent.optional(),
  assetId: Id.optional(),
});
export type PostMessageRequest = z.infer<typeof PostMessageRequest>;
