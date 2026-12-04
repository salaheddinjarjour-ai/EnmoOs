import type { DbClient, Prisma } from "@enmo/db";
import {
  AspectRatio,
  breaksModesty,
  CHAT_MESSAGE_PAYLOAD,
  conversationTitle,
  INTENT_QUESTION,
  QUICK_IMAGE_LIMITS,
  DESIGN_ASSET_PROVIDER,
  QUICK_IMAGE_DESIGN_NOTE,
  QUICK_IMAGE_LOGO_NOTE,
  QUICK_IMAGE_NOT_MODEST_NOTE,
  quickImageNegativePrompt,
  quickImageEditPrompt,
  quickImagePrompt,
  VisualStyleTokens,
  type ChatMessageDto,
  type ChooseIntentRequest,
  type ChooseIntentResponse,
  type ConversationDto,
  type CreationIntent,
  type PostMessageRequest,
  type StartConversationRequest,
  type StartConversationResponse,
} from "@enmo/shared";
import type { z } from "zod";
import type { Deps } from "../deps";
import { enqueueImageRender, enqueueManagerAnswer } from "../jobs/queues";
import { AppError, conflict, notFound } from "../lib/errors";
import { parseStored } from "../lib/stored";
import { EventBatch } from "../orchestrator/events";
import {
  CHAT_MESSAGE_SELECT,
  createAgentMessage,
  createMessage,
  messageCreated,
  messageUpdated,
  toChatMessageDto,
} from "../orchestrator/messages";
import {
  failStaleImages,
  IMAGE_CHANGING_LINE,
  IMAGE_IN_FLIGHT,
  IMAGE_MAKING_LINE,
  imagePayloadOf,
} from "../orchestrator/quick-image";
import type { ServiceUser } from "./actor";
import { createCampaignFromMessage, postUserMessage } from "./campaigns";
import { assertClientOpen } from "./client-setup";
import { readMessage, type MessageReading } from "./read-message";

/*
 * A client's conversations. A campaign's chat is created with its campaign and stays with
 * services/campaigns.ts: nothing here changes how a campaign is briefed, planned or steered. A
 * quick conversation (ChatThread.kind QUICK) has no campaign. In it, one picture is made straight
 * away, a question is answered, and a request for a campaign starts a campaign with a conversation
 * of its own, which then goes through its plan like any other. What a message asks for is decided
 * by the person's own choice when they made one, else by what the Manager reads in the words
 * (services/read-message.ts); when they could mean either, one question is asked and nothing is made.
 */

type Tx = Prisma.TransactionClient;
type Db = DbClient | Tx;

const HOUR_MS = 3_600_000;
/** Two identical first messages from one person inside this window are one conversation. */
const DOUBLE_SUBMIT_MS = 15_000;
const LIST_MAX = 200;
const INTENT_OPTIONS: CreationIntent[] = ["image", "campaign", "question"];

const THREAD_INCLUDE = {
  client: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
  campaign: {
    select: {
      id: true,
      name: true,
      status: true,
      client: { select: { id: true, name: true } },
      createdBy: { select: { id: true, name: true } },
    },
  },
  messages: {
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 1,
    select: { createdAt: true },
  },
} as const satisfies Prisma.ChatThreadInclude;

type ThreadRow = Prisma.ChatThreadGetPayload<{ include: typeof THREAD_INCLUDE }>;

export function toConversationDto(row: ThreadRow): ConversationDto {
  const { campaign } = row;
  return {
    threadId: row.id,
    kind: row.kind,
    title: campaign?.name ?? row.title ?? "New conversation",
    client: campaign ? campaign.client : row.client,
    campaign: campaign ? { id: campaign.id, name: campaign.name, status: campaign.status } : null,
    createdBy: campaign ? campaign.createdBy : row.createdBy,
    lastMessageAt: (row.messages[0]?.createdAt ?? row.createdAt).toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * GET /conversations?clientId=. The client's quick conversations and the chats of its campaigns
 * that aren't archived, the one written in last first. NOT_FOUND for an unknown client.
 */
export async function listConversations(deps: Deps, clientId: string): Promise<ConversationDto[]> {
  const client = await deps.prisma.client.findUnique({
    where: { id: clientId },
    select: { id: true },
  });
  if (!client) throw notFound("Client");
  const rows = await deps.prisma.chatThread.findMany({
    where: {
      OR: [
        { kind: "QUICK", clientId },
        { kind: "CAMPAIGN", campaign: { clientId, status: { not: "ARCHIVED" } } },
      ],
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: LIST_MAX,
    include: THREAD_INCLUDE,
  });
  return rows
    .map(toConversationDto)
    .sort((a, b) =>
      a.lastMessageAt < b.lastMessageAt ? 1 : a.lastMessageAt > b.lastMessageAt ? -1 : 0,
    );
}

/** GET /conversations/:id. NOT_FOUND when missing. */
export async function getConversation(deps: Deps, threadId: string): Promise<ConversationDto> {
  const row = await deps.prisma.chatThread.findUnique({
    where: { id: threadId },
    include: THREAD_INCLUDE,
  });
  if (!row) throw notFound("Conversation");
  return toConversationDto(row);
}

/* ─── a quick conversation's turn ────────────────────────────────────── */

interface QuickThread {
  id: string;
  clientId: string;
}

interface Choice {
  intent?: CreationIntent | undefined;
  assetId?: string | undefined;
}

/** The picture a change applies to. */
interface ParentPicture {
  assetId: string;
  /** Its lineage's v1, locked while a change to it is written. */
  rootId: string;
  version: number;
  subject: string;
  aspectRatio: AspectRatio;
  /** Brought in from Design: the image model can't change it, only redraw it from words. */
  fromDesign: boolean;
  /** Its file in our Storage. */
  storageKey: string | null;
}

type Route =
  | { kind: "image"; parent: ParentPicture | null }
  | { kind: "question" }
  | { kind: "campaign" }
  | { kind: "ask" }
  | { kind: "note"; content: string }
  /** A thank-you or an OK: stored, and nothing else happens. */
  | { kind: "silent" };

const PICTURE_SELECT = {
  id: true,
  rootAssetId: true,
  provider: true,
  version: true,
  isCurrent: true,
  prompt: true,
  storageKey: true,
  imageRequest: { select: { subject: true, aspectRatio: true } },
} as const satisfies Prisma.AssetSelect;

type PictureRow = Prisma.AssetGetPayload<{ select: typeof PICTURE_SELECT }>;

function toParent(row: PictureRow): ParentPicture {
  return {
    assetId: row.id,
    rootId: row.rootAssetId ?? row.id,
    fromDesign: row.provider === DESIGN_ASSET_PROVIDER,
    version: row.version,
    subject: row.imageRequest?.subject ?? row.prompt,
    aspectRatio: AspectRatio.catch("1:1").parse(row.imageRequest?.aspectRatio),
    storageKey: row.storageKey,
  };
}

/** The conversation's newest picture, if it has one. */
async function latestPicture(db: Db, threadId: string): Promise<ParentPicture | null> {
  const row = await db.asset.findFirst({
    where: { threadId, role: "STANDALONE", status: "READY", isCurrent: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: PICTURE_SELECT,
  });
  return row ? toParent(row) : null;
}

/**
 * The picture a message names. NOT_FOUND unless it is a finished picture of this conversation;
 * CONFLICT when a newer version of it exists, so a change never forks a picture.
 */
async function namedPicture(db: Db, threadId: string, assetId: string): Promise<ParentPicture> {
  const row = await db.asset.findFirst({
    where: { id: assetId, threadId, role: "STANDALONE", status: "READY" },
    select: PICTURE_SELECT,
  });
  if (!row) throw notFound("Picture");
  if (!row.isCurrent) {
    throw conflict("That picture has a newer version. Ask for the change on the newest one.");
  }
  return toParent(row);
}

/**
 * Reads a message before its turn is written: the model takes about a second, which is no time to
 * hold a transaction open for. The picture it may be about is looked up again when the turn is.
 */
async function readingOf(
  deps: Deps,
  clientId: string,
  threadId: string | null,
  content: string,
  choice: Choice,
): Promise<MessageReading> {
  const client = await deps.prisma.client.findUniqueOrThrow({ where: { id: clientId } });
  const named = choice.assetId !== undefined && threadId !== null;
  const picture = !threadId
    ? null
    : choice.assetId
      ? await namedPicture(deps.prisma, threadId, choice.assetId)
      : await latestPicture(deps.prisma, threadId);
  return readMessage(deps, {
    client,
    threadId,
    message: content,
    chosen: named ? null : (choice.intent ?? null),
    changing: named,
    picture: picture && {
      description: picture.subject,
      aspectRatio: picture.aspectRatio,
      storageKey: picture.storageKey,
    },
  });
}

/**
 * What a message in a quick conversation leads to. `threadId` is null for the first message of a
 * conversation that doesn't exist yet. The person's own choice wins over the words; a choice of
 * "image" is always a new picture, and only a named picture or plain words change an existing one.
 */
async function routeOf(
  db: Db,
  threadId: string | null,
  content: string,
  choice: Choice,
  reading: MessageReading,
): Promise<Route> {
  const immodest = breaksModesty(content) || !reading.modest;
  if (choice.assetId && threadId) {
    if (immodest) return { kind: "note", content: QUICK_IMAGE_NOT_MODEST_NOTE };
    const named = await namedPicture(db, threadId, choice.assetId);
    if (named.fromDesign) return { kind: "note", content: QUICK_IMAGE_DESIGN_NOTE };
    return { kind: "image", parent: named };
  }
  const intent = choice.intent ?? reading.intent;
  if (intent === "logo") return { kind: "note", content: QUICK_IMAGE_LOGO_NOTE };
  if (intent === "unclear") return { kind: "ask" };
  // Nothing was asked for. A conversation that doesn't exist yet has nothing to stay quiet in.
  if (intent === "none") return threadId ? { kind: "silent" } : { kind: "ask" };
  if (intent !== "image") return { kind: intent };
  if (immodest) return { kind: "note", content: QUICK_IMAGE_NOT_MODEST_NOTE };
  const latest = threadId ? await latestPicture(db, threadId) : null;
  const change = !choice.intent && latest !== null && !reading.newPicture;
  if (change && latest.fromDesign) return { kind: "note", content: QUICK_IMAGE_DESIGN_NOTE };
  return { kind: "image", parent: change ? latest : null };
}

/**
 * Writes the request for one picture and the chat message that shows it. Runs inside the caller's
 * transaction under a lock on the person, so two tabs or a double click can't both pass the checks.
 * CONFLICT while the conversation's last picture is still being made, while the person already has
 * QUICK_IMAGE_LIMITS.perPersonInFlight in the making, and when the picture has had its versions;
 * RATE_LIMITED past the hourly cap.
 */
async function requestImage(
  tx: Tx,
  deps: Deps,
  user: ServiceUser,
  thread: QuickThread,
  said: string,
  parent: ParentPicture | null,
  reading: MessageReading,
): Promise<{ requestId: string; message: ChatMessageDto }> {
  const now = deps.clock.now();
  // The conversation first, then the person, always in that order: two teammates in one
  // conversation can't both pass the one-picture-at-a-time check either.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`quick-thread:${thread.id}`}))`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`quick-image:${user.id}`}))`;
  const inFlight = await tx.imageRequest.findMany({
    where: {
      status: { in: [...IMAGE_IN_FLIGHT] },
      OR: [{ createdById: user.id }, { threadId: thread.id }],
    },
    select: { threadId: true, createdById: true },
  });
  if (inFlight.some((request) => request.threadId === thread.id)) {
    throw conflict("The last picture here is still being made. Wait for it to finish.");
  }
  const mine = inFlight.filter((request) => request.createdById === user.id).length;
  if (mine >= QUICK_IMAGE_LIMITS.perPersonInFlight) {
    throw conflict(
      `You already have ${QUICK_IMAGE_LIMITS.perPersonInFlight} pictures being made. Wait for one to finish.`,
    );
  }
  const recent = await tx.imageRequest.count({
    where: { createdById: user.id, createdAt: { gte: new Date(now.getTime() - HOUR_MS) } },
  });
  if (recent >= QUICK_IMAGE_LIMITS.perPersonHourly) {
    throw new AppError(
      "RATE_LIMITED",
      `You've asked for ${QUICK_IMAGE_LIMITS.perPersonHourly} pictures this hour. Please try again in a while.`,
    );
  }
  if (parent) {
    // A design applied to this picture locks its v1 too (services/design-artifacts.ts): whichever
    // writes second sees the other's version, so a change never forks the picture.
    await tx.$queryRaw`SELECT "id" FROM "Asset" WHERE "id" = ${parent.rootId} FOR UPDATE`;
    const still = await tx.asset.findUnique({
      where: { id: parent.assetId },
      select: { isCurrent: true },
    });
    if (!still?.isCurrent) {
      throw conflict("That picture has a newer version. Ask for the change on the newest one.");
    }
  }
  const version = parent ? parent.version + 1 : 1;
  if (version > QUICK_IMAGE_LIMITS.versionsMax) {
    throw conflict(
      `This picture has had ${QUICK_IMAGE_LIMITS.versionsMax} versions. Ask for a new picture instead.`,
    );
  }
  const subject = reading.picture.trim();
  if (subject.length > QUICK_IMAGE_LIMITS.subjectMaxChars) {
    throw conflict(
      parent
        ? "This picture's description has grown too long to change again. Ask for a new picture instead."
        : `Describe the picture in under ${QUICK_IMAGE_LIMITS.subjectMaxChars.toLocaleString("en-US")} characters.`,
    );
  }
  const client = await tx.client.findUniqueOrThrow({
    where: { id: thread.clientId },
    select: { id: true, visualStyle: true },
  });
  const style = parseStored(
    VisualStyleTokens,
    client.visualStyle,
    `Client ${client.id}.visualStyle`,
  );
  const request = await tx.imageRequest.create({
    data: {
      threadId: thread.id,
      clientId: thread.clientId,
      request: said,
      subject,
      prompt:
        parent && deps.visual.editsPictures
          ? quickImageEditPrompt(reading.change || said, reading.referenceIds.length > 0)
          : quickImagePrompt(subject, style),
      negativePrompt: quickImageNegativePrompt(style),
      understood: reading.understood || null,
      referenceIds: reading.referenceIds,
      aspectRatio:
        reading.aspectRatio === "keep" ? (parent?.aspectRatio ?? "1:1") : reading.aspectRatio,
      provider: deps.visual.name,
      parentAssetId: parent?.assetId ?? null,
      version,
      createdById: user.id,
      createdAt: now,
      updatedAt: now,
    },
  });
  const message = await createAgentMessage(tx, {
    threadId: thread.id,
    agent: "MANAGER",
    kind: "IMAGE",
    content: parent ? IMAGE_CHANGING_LINE : IMAGE_MAKING_LINE,
    payload: imagePayloadOf(request, null),
  });
  await tx.imageRequest.update({ where: { id: request.id }, data: { messageId: message.id } });
  return { requestId: request.id, message };
}

/** What a turn stored, and what is still to do once its transaction has committed. */
interface Turn {
  /** Everything written for this turn, in order; the person's own message first when it is new. */
  messages: ChatMessageDto[];
  after:
    | { kind: "none" }
    | { kind: "image"; requestId: string }
    | { kind: "answer"; questionId: string }
    | { kind: "campaign"; message: string };
}

/**
 * The database half of a turn, inside `tx`: the person's message (unless it is already stored, as
 * when they answer the one question about an earlier message) and whatever can be said at once.
 */
async function writeTurn(
  tx: Tx,
  deps: Deps,
  user: ServiceUser,
  thread: QuickThread,
  said: string,
  route: Route,
  reading: MessageReading,
  stored: ChatMessageDto | null,
): Promise<Turn> {
  const question =
    stored ??
    (await createMessage(tx, {
      threadId: thread.id,
      role: "USER",
      kind: "TEXT",
      userId: user.id,
      content: said,
      payload: { readAs: route.kind === "question" ? "question" : reading.intent },
    }));
  const messages = stored ? [] : [question];
  switch (route.kind) {
    case "image": {
      const { requestId, message } = await requestImage(
        tx,
        deps,
        user,
        thread,
        said,
        route.parent,
        reading,
      );
      return { messages: [...messages, message], after: { kind: "image", requestId } };
    }
    case "note":
      messages.push(
        await createAgentMessage(tx, {
          threadId: thread.id,
          agent: "MANAGER",
          kind: "TEXT",
          content: route.content,
          payload: null,
        }),
      );
      return { messages, after: { kind: "none" } };
    case "ask":
      messages.push(
        await createAgentMessage(tx, {
          threadId: thread.id,
          agent: "MANAGER",
          kind: "INTENT",
          content: INTENT_QUESTION,
          payload: { messageId: question.id, options: INTENT_OPTIONS, chosen: null },
        }),
      );
      return { messages, after: { kind: "none" } };
    case "silent":
      return { messages, after: { kind: "none" } };
    case "question":
      return { messages, after: { kind: "answer", questionId: question.id } };
    case "campaign":
      return { messages, after: { kind: "campaign", message: said } };
  }
}

/**
 * The half of a turn that can't be rolled back with the transaction: queueing the job, or starting
 * the campaign. When it fails, `undo` removes what the turn stored, so a retry by the person leaves
 * no duplicate behind. Returns the conversation to show next when the turn started a campaign.
 */
async function finishTurn(
  deps: Deps,
  user: ServiceUser,
  thread: QuickThread,
  turn: Turn,
  undo: () => Promise<unknown>,
): Promise<string | null> {
  const events = new EventBatch();
  let movedTo: string | null = null;
  let moved: { threadId: string; campaignId: string; name: string } | null = null;
  try {
    switch (turn.after.kind) {
      case "none":
        break;
      case "image":
        await enqueueImageRender(deps.queues, {
          requestId: turn.after.requestId,
          attempt: 1,
          waited: 0,
        });
        break;
      case "answer":
        await enqueueManagerAnswer(deps.queues, {
          threadId: thread.id,
          messageId: turn.after.questionId,
        });
        break;
      case "campaign": {
        // The campaign service stores the message as the campaign's first turn and queues its
        // intake, exactly as a brief does: the plan gate starts there.
        // A double click starts one campaign: the second finds the first.
        const again = await recentCampaignThread(deps, user, thread.clientId, turn.after.message);
        const campaign = again
          ? await campaignOfThread(deps, again)
          : await createCampaignFromMessage(deps, user, {
              clientId: thread.clientId,
              message: turn.after.message,
            });
        movedTo = campaign.threadId;
        moved = { threadId: campaign.threadId, campaignId: campaign.id, name: campaign.name };
        break;
      }
    }
  } catch (error) {
    await undo();
    throw error;
  }
  if (moved) {
    // The campaign exists by now, whatever happens to this note: it is never undone for it.
    try {
      turn.messages.push(
        await createAgentMessage(deps.prisma, {
          threadId: thread.id,
          agent: "MANAGER",
          kind: "MOVED",
          content:
            "A campaign gets planned before anything is made, so it has its own conversation.",
          payload: moved,
        }),
      );
    } catch (error) {
      deps.logger.warn({ err: error, threadId: thread.id }, "could not note a started campaign");
    }
  }
  for (const message of turn.messages) messageCreated(events, message);
  await events.publish(deps);
  return movedTo;
}

async function deleteMessages(deps: Deps, turn: Turn): Promise<void> {
  if (turn.after.kind === "image") {
    await deps.prisma.imageRequest.deleteMany({ where: { id: turn.after.requestId } });
  }
  await deps.prisma.chatMessage.deleteMany({
    where: { id: { in: turn.messages.map((message) => message.id) } },
  });
}

/** The client a quick conversation works for: NOT_FOUND when gone, CONFLICT when archived. */
async function workingClient(deps: Deps, clientId: string): Promise<void> {
  const client = await deps.prisma.client.findUnique({
    where: { id: clientId },
    select: { archivedAt: true },
  });
  if (!client) throw notFound("Client");
  if (client.archivedAt) throw conflict("The client is archived");
}

/* ─── the routes ─────────────────────────────────────────────────────── */

/**
 * POST /conversations. Starts a conversation for a client from its first message. A campaign goes
 * to the campaign service unchanged (so the conversation that comes back is the campaign's own);
 * a picture or a question starts a quick conversation; words that could mean either create nothing
 * and come back as the one question to ask. NOT_FOUND for an unknown or archived client; CONFLICT
 * while the client is in setup, and for the picture limits (requestImage).
 */
export async function startConversation(
  deps: Deps,
  user: ServiceUser,
  body: z.output<typeof StartConversationRequest>,
): Promise<StartConversationResponse> {
  const client = await deps.prisma.client.findUnique({
    where: { id: body.clientId },
    select: { archivedAt: true },
  });
  if (!client || client.archivedAt) throw notFound("Client");
  await assertClientOpen(deps.prisma, body.clientId);
  await failStaleImages(deps);

  const said = body.message.trim();
  const choice = { intent: body.intent };
  const reading = await readingOf(deps, body.clientId, null, said, choice);
  const route = await routeOf(deps.prisma, null, said, choice, reading);
  if (route.kind === "ask") {
    return { conversation: null, ask: { question: INTENT_QUESTION, options: INTENT_OPTIONS } };
  }
  if (route.kind === "campaign") {
    const again = await recentCampaignThread(deps, user, body.clientId, said);
    if (again) return { conversation: await getConversation(deps, again), ask: null };
    const campaign = await createCampaignFromMessage(deps, user, {
      clientId: body.clientId,
      message: said,
    });
    return { conversation: await getConversation(deps, campaign.threadId), ask: null };
  }

  const now = deps.clock.now();
  const started = await deps.prisma.$transaction(async (tx) => {
    // Two tabs or a double click start one conversation, not two.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`conversations:${user.id}`}))`;
    const again = await tx.chatThread.findFirst({
      where: {
        kind: "QUICK",
        clientId: body.clientId,
        createdById: user.id,
        createdAt: { gte: new Date(now.getTime() - DOUBLE_SUBMIT_MS) },
        messages: { some: { role: "USER", content: said } },
      },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    if (again) return { threadId: again.id, turn: null };
    const thread = await tx.chatThread.create({
      data: {
        kind: "QUICK",
        clientId: body.clientId,
        title: conversationTitle(said),
        createdById: user.id,
        createdAt: now,
      },
      select: { id: true },
    });
    const quick = { id: thread.id, clientId: body.clientId };
    const turn = await writeTurn(tx, deps, user, quick, said, route, reading, null);
    return { threadId: thread.id, turn };
  });
  if (started.turn) {
    await finishTurn(
      deps,
      user,
      { id: started.threadId, clientId: body.clientId },
      started.turn,
      () => deps.prisma.chatThread.deleteMany({ where: { id: started.threadId } }),
    );
  }
  return { conversation: await getConversation(deps, started.threadId), ask: null };
}

/** The campaign a chat belongs to, as the turn needs it. */
async function campaignOfThread(
  deps: Deps,
  threadId: string,
): Promise<{ id: string; name: string; threadId: string }> {
  const campaign = await deps.prisma.campaign.findFirst({
    where: { thread: { id: threadId } },
    select: { id: true, name: true },
  });
  if (!campaign) throw notFound("Campaign");
  return { ...campaign, threadId };
}

/** A campaign this person started for this client a moment ago from the same words. */
async function recentCampaignThread(
  deps: Deps,
  user: ServiceUser,
  clientId: string,
  message: string,
): Promise<string | null> {
  const again = await deps.prisma.chatThread.findFirst({
    where: {
      kind: "CAMPAIGN",
      campaign: {
        clientId,
        createdById: user.id,
        createdAt: { gte: new Date(deps.clock.now().getTime() - DOUBLE_SUBMIT_MS) },
      },
      messages: { some: { role: "USER", content: message } },
    },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  return again?.id ?? null;
}

/**
 * POST /threads/:id/messages. A campaign's chat goes to the campaign service, whatever the words
 * are. In a quick conversation the message is stored trimmed and acted on at once: a picture (or a
 * change to one) is queued, a question is queued for the Manager, a campaign is started with its
 * own conversation, and unclear words get the one question. Returns the stored message. NOT_FOUND
 * for an unknown thread; CONFLICT for an archived client and for the picture limits.
 */
export async function postMessage(
  deps: Deps,
  user: ServiceUser,
  threadId: string,
  body: z.output<typeof PostMessageRequest>,
): Promise<ChatMessageDto> {
  const thread = await deps.prisma.chatThread.findUnique({
    where: { id: threadId },
    select: { id: true, kind: true, clientId: true },
  });
  if (!thread) throw notFound("Thread");
  if (thread.kind !== "QUICK" || !thread.clientId) {
    return postUserMessage(deps, user, threadId, body.content);
  }
  const quick = { id: thread.id, clientId: thread.clientId };
  await workingClient(deps, quick.clientId);
  await failStaleImages(deps);

  const said = body.content.trim();
  const choice = { intent: body.intent, assetId: body.assetId };
  const reading = await readingOf(deps, quick.clientId, quick.id, said, choice);
  const turn = await deps.prisma.$transaction(async (tx) => {
    const route = await routeOf(tx, quick.id, said, choice, reading);
    return writeTurn(tx, deps, user, quick, said, route, reading, null);
  });
  await finishTurn(deps, user, quick, turn, () => deleteMessages(deps, turn));
  const [message] = turn.messages;
  if (!message) throw new Error(`Thread ${threadId}: the turn stored no message`);
  return message;
}

/** The one question and the message it is about; NOT_FOUND for either, CONFLICT once answered. */
async function questionOf(db: Db, threadId: string, messageId: string) {
  const asked = await db.chatMessage.findFirst({
    where: { id: messageId, threadId, kind: "INTENT" },
    select: CHAT_MESSAGE_SELECT,
  });
  if (!asked) throw notFound("Question");
  const payload = CHAT_MESSAGE_PAYLOAD.INTENT.parse(asked.payload);
  if (payload.chosen !== null) throw conflict("You already answered this.");
  const about = await db.chatMessage.findFirst({
    where: { id: payload.messageId, threadId, role: "USER" },
    select: CHAT_MESSAGE_SELECT,
  });
  if (!about) throw notFound("Message");
  return { asked, payload, about: toChatMessageDto(about) };
}

/**
 * POST /threads/:id/intent. The person's answer to the Manager's one question, which is then acted
 * on for the message it was about: that message is not stored again. Answered once: CONFLICT when
 * it already was. NOT_FOUND for an unknown thread or question; CONFLICT in a campaign's chat.
 * Returns the conversation to show next: the campaign's own when a campaign was chosen.
 */
export async function chooseIntent(
  deps: Deps,
  user: ServiceUser,
  threadId: string,
  body: z.output<typeof ChooseIntentRequest>,
): Promise<ChooseIntentResponse> {
  const thread = await deps.prisma.chatThread.findUnique({
    where: { id: threadId },
    select: { id: true, kind: true, clientId: true },
  });
  if (!thread) throw notFound("Thread");
  if (thread.kind !== "QUICK" || !thread.clientId) {
    throw conflict("This conversation belongs to a campaign");
  }
  const quick = { id: thread.id, clientId: thread.clientId };
  await workingClient(deps, quick.clientId);
  await failStaleImages(deps);

  const choice = { intent: body.intent };
  // Read before the transaction, as any message is; the checks are made again under the lock.
  const before = await questionOf(deps.prisma, quick.id, body.messageId);
  const reading = await readingOf(deps, quick.clientId, quick.id, before.about.content, choice);

  const answered = await deps.prisma.$transaction(async (tx) => {
    // The question's row is locked, so two clicks can't both answer it.
    await tx.$queryRaw`SELECT "id" FROM "ChatMessage" WHERE "id" = ${body.messageId} FOR UPDATE`;
    const { asked, payload, about: original } = await questionOf(tx, quick.id, body.messageId);
    const route = await routeOf(tx, quick.id, original.content, choice, reading);
    const turn = await writeTurn(tx, deps, user, quick, original.content, route, reading, original);
    const question = await tx.chatMessage.update({
      where: { id: asked.id },
      data: { payload: { ...payload, chosen: body.intent } },
      select: CHAT_MESSAGE_SELECT,
    });
    return { turn, question: toChatMessageDto(question), payload };
  });

  const movedTo = await finishTurn(deps, user, quick, answered.turn, async () => {
    await deleteMessages(deps, answered.turn);
    // The question is open again, so the person can answer it once more.
    await deps.prisma.chatMessage.update({
      where: { id: answered.question.id },
      data: { payload: answered.payload },
    });
  });
  await messageUpdated(new EventBatch(), answered.question).publish(deps);
  return { threadId: movedTo ?? quick.id };
}
