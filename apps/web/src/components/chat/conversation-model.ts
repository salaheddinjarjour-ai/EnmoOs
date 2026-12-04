import { t } from "@/i18n";
import {
  ASPECT_RATIO_SIZE,
  LOGO_REQUEST,
  resolveIntent,
  type AnswerBasis,
  type AspectRatio,
  type AssetDto,
  type ChatMessageDto,
  type ConversationDto,
  type CreationIntent,
  type ImagePayload,
  type PostMessageRequest,
  type StartConversationRequest,
} from "@enmo/shared";
import { ANSWER_BASIS_LABEL } from "@/i18n/shared";
import { withClient } from "@/lib/client-param";
import { CAMPAIGN_STATUS_LABEL } from "./CampaignStatusBadge";
import { commaList } from "./plan-model";

/*
 * The Brief's view model for a client's conversations: where each one opens, what the list calls
 * it, which conversation an address is on, what the composer sends, and which picture of a quick
 * conversation a change can still be asked of. Pure, so it is unit-tested.
 */

/* ── Addresses ───────────────────────────────────────────────────────────────────────────────── */

type Listed = Pick<ConversationDto, "threadId" | "campaign">;

export function campaignHref(campaignId: string): string {
  return `/brief/${encodeURIComponent(campaignId)}`;
}

export function quickConversationHref(threadId: string): string {
  return `/brief/c/${encodeURIComponent(threadId)}`;
}

/**
 * A quick conversation's heading. Its stored title is the first line cut short ("…by the w…"):
 * when the first message is there, the whole of that line is the heading instead.
 */
export function conversationHeading(title: string, firstMessage: string | null): string {
  if (!title.endsWith("…") || !firstMessage) return title;
  const line = (firstMessage.trim().split(/\r?\n/, 1)[0] ?? "").replace(/\s+/g, " ").trim();
  const stem = title.slice(0, -1).trimEnd();
  return stem && line.startsWith(stem) ? line : title;
}

/** A campaign's conversation is the campaign's own page; a quick one has a page by its thread. */
export function conversationHref(conversation: Listed): string {
  return conversation.campaign
    ? campaignHref(conversation.campaign.id)
    : quickConversationHref(conversation.threadId);
}

/** "New conversation" for a client; `start` keeps a starter chosen (Home's "Start a campaign"). */
export function newConversationHref(
  clientId: string | null | undefined,
  start?: string | null,
): string {
  return withClient(start ? `/brief?start=${encodeURIComponent(start)}` : "/brief", clientId);
}

export type OpenConversation =
  { kind: "campaign"; campaignId: string } | { kind: "quick"; threadId: string };

function decoded(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** The conversation an address is on: `/brief/c/<thread>`, `/brief/<campaign>`, or none. */
export function openConversation(pathname: string): OpenConversation | null {
  const quick = /^\/brief\/c\/([^/]+)/.exec(pathname);
  if (quick) return { kind: "quick", threadId: decoded(quick[1]!) };
  const campaign = /^\/brief\/([^/]+)/.exec(pathname);
  return campaign ? { kind: "campaign", campaignId: decoded(campaign[1]!) } : null;
}

/** Whether a listed conversation is the one the address is on. */
export function isOpenConversation(conversation: Listed, open: OpenConversation | null): boolean {
  if (!open) return false;
  return open.kind === "quick"
    ? conversation.threadId === open.threadId
    : conversation.campaign?.id === open.campaignId;
}

/* ── The list ────────────────────────────────────────────────────────────────────────────────── */

/** What the list says a quick conversation is; a campaign says its status instead. */
export const QUICK_TAG = t("Quick");

export function conversationTag(conversation: Pick<ConversationDto, "campaign">): string {
  return conversation.campaign ? CAMPAIGN_STATUS_LABEL[conversation.campaign.status] : QUICK_TAG;
}

/**
 * The client the Brief works for: the one the address names when it is an active client, else the
 * only client when there is just one, else none. `clients` is undefined while the list loads, when
 * the address is taken at its word.
 */
export function chosenClientId(
  named: string | null | undefined,
  clients: readonly { id: string }[] | undefined,
): string | null {
  if (!clients) return named ?? null;
  if (named && clients.some((client) => client.id === named)) return named;
  return clients.length === 1 ? clients[0]!.id : null;
}

/* ── Starting one ────────────────────────────────────────────────────────────────────────────── */

export interface Starter {
  intent: CreationIntent;
  label: string;
  /** What choosing it means, in one line. */
  note: string;
}

/** The three things a conversation can start with. Choosing one decides; choosing none lets the words. */
export const STARTERS: readonly Starter[] = [
  { intent: "image", label: t("Make an image"), note: t("Starts right away") },
  {
    intent: "campaign",
    label: t("Plan a campaign"),
    note: t("A plan comes first, and you approve every post"),
  },
  {
    intent: "question",
    label: t("Ask about this client"),
    note: t("Answers say where they come from"),
  },
];

/** What Home's "Start a campaign" opens the composer with (`/brief?start=campaign`). */
export const START_TEXT: Readonly<Partial<Record<CreationIntent, string>>> = {
  campaign: t("Plan a campaign about "),
};

/** The starter a `?start=` address chooses; anything else chooses none. */
export function intentFromStart(start: string | null | undefined): CreationIntent | null {
  return STARTERS.find((starter) => starter.intent === start)?.intent ?? null;
}

/** What the next message will do, said under the starters. */
export function starterLine(intent: CreationIntent | null): string {
  switch (intent) {
    case "image":
      return t(
        "Your next message makes one image right away. Press the button again to let your words decide.",
      );
    case "campaign":
      return t(
        "Your next message starts a campaign: a plan comes first, and no post goes out before you approve it. Press the button again to let your words decide.",
      );
    case "question":
      return t(
        "Your next message is answered as a question: nothing is made. Press the button again to let your words decide.",
      );
    case null:
      return t(
        "Or just type: your words decide. If they could mean either an image or a campaign, you are asked one question first.",
      );
  }
}

export function composerPlaceholder(intent: CreationIntent | null, clientName: string): string {
  switch (intent) {
    case "image":
      return t("Describe the picture. For example: a latte on a marble table, warm morning light.");
    case "campaign":
      return t(
        "Say what the campaign for {clientName} is about. For example: four Instagram posts about the new menu, next week.",
        { clientName },
      );
    case "question":
      return t("Ask anything about {clientName}. For example: what is their tone of voice?", {
        clientName,
      });
    case null:
      return t(
        "What should we do for {clientName}? For example: make a picture of our iced coffee, or plan a campaign about the new menu.",
        { clientName },
      );
  }
}

/**
 * A logo isn't a picture or a post: asked for in plain words it goes to Logo ideas. The person's
 * own choice of a starter wins over the words, as it does in the API.
 */
export function isLogoRequest(text: string, intent: CreationIntent | null): boolean {
  return intent === null && LOGO_REQUEST.test(text);
}

/** POST /conversations: the message as typed, with the starter when one was chosen. */
export function startBody(
  clientId: string,
  text: string,
  intent: CreationIntent | null,
): StartConversationRequest {
  return { clientId, message: text, ...(intent ? { intent } : {}) };
}

/* ── Inside a quick conversation ─────────────────────────────────────────────────────────────── */

/** The picture the next message changes ("Request a change"). */
export interface ChangeTarget {
  assetId: string;
  version: number;
}

/** POST /threads/:id/messages: the message as typed; naming a picture makes it a change to it. */
export function quickMessageBody(text: string, target: ChangeTarget | null): PostMessageRequest {
  return { content: text, ...(target ? { assetId: target.assetId } : {}) };
}

/**
 * The pictures a change can be asked of: the finished, newest version of each picture in the
 * conversation (GET /assets?role=STANDALONE&threadId= lists exactly those). The API refuses a
 * change to an older version, so the button is offered on these only.
 */
export function newestVersions(
  pictures: readonly Pick<AssetDto, "id" | "status" | "isCurrent">[],
): ReadonlySet<string> {
  return new Set(
    pictures
      .filter((picture) => picture.isCurrent && picture.status === "READY")
      .map((picture) => picture.id),
  );
}

export function canRequestChange(
  picture: Pick<ImagePayload, "state" | "assetId">,
  newest: ReadonlySet<string>,
): boolean {
  return picture.state === "ready" && picture.assetId !== null && newest.has(picture.assetId);
}

/** The chosen picture while it is still the newest version; a newer one lets go of it. */
export function activeTarget(
  target: ChangeTarget | null,
  newest: ReadonlySet<string>,
): ChangeTarget | null {
  return target && newest.has(target.assetId) ? target : null;
}

export function pictureAlt(version: number): string {
  return t("Picture, version {version}", { version });
}

/** The name a picture is saved under (the extension follows its file type). */
export function pictureFileName(version: number): string {
  return `picture-v${version}`;
}

/** CSS `aspect-ratio` for a picture's shape, so its place is held before the file arrives. */
export function pictureAspect(aspectRatio: AspectRatio): string {
  const { width, height } = ASPECT_RATIO_SIZE[aspectRatio];
  return `${width} / ${height}`;
}

/** The id of EnmoLab's "From your conversations" section, and of one picture's tile in it. */
export const CONVERSATION_PICTURES_ID = "from-conversations";
export const PICTURE_ANCHOR_PREFIX = "picture-";

export function pictureAnchor(assetId: string): string {
  return `${PICTURE_ANCHOR_PREFIX}${assetId}`;
}

/** EnmoLab for the client, at the conversation pictures: on this picture when it is known. */
export function labPicturesHref(
  clientId: string | null | undefined,
  assetId?: string | null,
): string {
  const anchor = assetId ? pictureAnchor(assetId) : CONVERSATION_PICTURES_ID;
  return withClient(`/lab#${anchor}`, clientId);
}

/** Where an answer comes from, as the quiet line under it. */
export function answerSource(basis: readonly AnswerBasis[]): string {
  if (basis.length === 0) return t("Not from this client's profile");
  return t("From: {basis}", { basis: commaList(basis.map((part) => ANSWER_BASIS_LABEL[part])) });
}

/** An answer this late is probably not coming; the conversation says so instead of waiting on. */
export const REPLY_WINDOW_MS = 2 * 60_000;

/**
 * Since when the person's last message has been waiting for the Manager's answer, or null when no
 * answer is coming or it has come. Only a question is answered: a thank-you or an "OK" is stored
 * and gets no reply at all, a request for a picture gets the picture, and words that could mean
 * either get the one question. So a wait begins only when the message was sent as a question by
 * choice (`firstSentAsQuestion`: the first message, sent with "Ask about this client" or "Just
 * answer me"), when the one question about it was answered "Just answer me", or when the API read
 * it as a question (`readAs`; a message from before that was stored goes by the word rules).
 */
export function awaitedSince(
  messages: readonly ChatMessageDto[],
  firstSentAsQuestion = false,
): number | null {
  const index = messages.findLastIndex((message) => message.role === "USER");
  const mine = messages[index];
  if (!mine) return null;
  const replies = messages.slice(index + 1).filter((message) => message.role === "AGENT");
  // The one question about this message, answered "Just answer me": the wait starts there.
  const [first, ...rest] = replies;
  if (first?.kind === "INTENT" && first.payload.messageId === mine.id) {
    return first.payload.chosen === "question" && rest.length === 0
      ? new Date(first.updatedAt).getTime()
      : null;
  }
  // Anything else the Manager wrote after it is its reply: an answer, a note, a picture.
  if (replies.length > 0) return null;
  if (mine.kind === "TEXT" && mine.payload) {
    return mine.payload.readAs === "question" ? new Date(mine.createdAt).getTime() : null;
  }
  const isFirst = messages.findIndex((message) => message.role === "USER") === index;
  const hasImage = messages
    .slice(0, index)
    .some((message) => message.kind === "IMAGE" && message.payload.state === "ready");
  const asked =
    (firstSentAsQuestion && isFirst) || resolveIntent(mine.content, { hasImage }) === "question";
  return asked ? new Date(mine.createdAt).getTime() : null;
}

/** When the wait for an answer turns late; null when nothing is waited for. */
export function replyDeadline(
  messages: readonly ChatMessageDto[],
  firstSentAsQuestion = false,
): number | null {
  const since = awaitedSince(messages, firstSentAsQuestion);
  return since === null ? null : since + REPLY_WINDOW_MS;
}

/**
 * "waiting" while the answer to the person's last message can be expected, "late" once it is
 * overdue, null when no answer is coming (or it has come).
 */
export function replyState(
  messages: readonly ChatMessageDto[],
  firstSentAsQuestion = false,
  now: number = Date.now(),
): "waiting" | "late" | null {
  const deadline = replyDeadline(messages, firstSentAsQuestion);
  if (deadline === null) return null;
  return now < deadline ? "waiting" : "late";
}
