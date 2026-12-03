import { z } from "zod";
import { CreationIntent } from "../creation-intent";
import { ImproveOutput } from "../contracts/read";
import { CampaignStatus, ThreadKind } from "../enums";
import { Id, IsoDateTime, NamedRef, listResponse } from "./common";
import { CHAT_MESSAGE_MAX_LENGTH } from "./thread";

/*
 * A client's conversations: every campaign's chat and every quick conversation (one picture, a
 * question), in one list. A campaign's conversation is the thread the campaign was created with;
 * a quick one has no campaign and never gains one. When a quick conversation is asked for a
 * campaign, the campaign gets a conversation of its own and the quick one links to it.
 */

export const ConversationDto = z.object({
  threadId: Id,
  kind: ThreadKind,
  /** The campaign's name, or the first line of a quick conversation. */
  title: z.string(),
  /** Null only on a campaign whose brief hasn't named its client yet. */
  client: NamedRef.nullable(),
  campaign: z.object({ id: Id, name: z.string(), status: CampaignStatus }).nullable(),
  createdBy: NamedRef.nullable(),
  /** When the last message was written; the list is ordered by it, newest first. */
  lastMessageAt: IsoDateTime,
  createdAt: IsoDateTime,
});
export type ConversationDto = z.infer<typeof ConversationDto>;

/** GET /v1/conversations?clientId= */
export const ConversationListQuery = z.object({ clientId: Id });
export type ConversationListQuery = z.infer<typeof ConversationListQuery>;

export const ConversationListResponse = listResponse(ConversationDto);
export type ConversationListResponse = z.infer<typeof ConversationListResponse>;

/**
 * POST /v1/conversations. The first message of a new conversation for a client, as typed. `intent`
 * is set when the person chose what they want (a starter, or the answer to the one question);
 * without it the words decide, and when they can't, nothing is created and the question comes back.
 */
export const StartConversationRequest = z.strictObject({
  clientId: Id,
  message: z
    .string()
    .max(CHAT_MESSAGE_MAX_LENGTH)
    .refine((text) => text.trim().length > 0, "Can't be blank"),
  intent: CreationIntent.optional(),
});
export type StartConversationRequest = z.infer<typeof StartConversationRequest>;

/**
 * POST /v1/conversations/improve. What someone has typed so far, made clear: their request in plain
 * words, for them to read and change before sending, and what is still missing. Nothing is stored.
 */
export const ImproveRequest = z.strictObject({
  clientId: Id,
  text: z
    .string()
    .max(CHAT_MESSAGE_MAX_LENGTH)
    .refine((text) => text.trim().length > 0, "Can't be blank"),
  /** The kind of work they chose, when they did. */
  intent: CreationIntent.optional(),
});
export type ImproveRequest = z.infer<typeof ImproveRequest>;

export const ImproveResponse = ImproveOutput;
export type ImproveResponse = z.infer<typeof ImproveResponse>;

export const IntentQuestion = z.object({
  question: z.string(),
  options: z.array(CreationIntent).min(2),
});
export type IntentQuestion = z.infer<typeof IntentQuestion>;

/** Exactly one of the two is set: the conversation that was started, or the question to answer. */
export const StartConversationResponse = z.object({
  conversation: ConversationDto.nullable(),
  ask: IntentQuestion.nullable(),
});
export type StartConversationResponse = z.infer<typeof StartConversationResponse>;

/**
 * POST /v1/threads/:id/intent. The answer to the Manager's "one image, or a campaign?" in a quick
 * conversation: `messageId` is that question. Returns the conversation to show next, which is a
 * new one when the answer was a campaign.
 */
export const ChooseIntentRequest = z.strictObject({
  messageId: Id,
  intent: CreationIntent,
});
export type ChooseIntentRequest = z.infer<typeof ChooseIntentRequest>;

export const ChooseIntentResponse = z.object({ threadId: Id });
export type ChooseIntentResponse = z.infer<typeof ChooseIntentResponse>;
