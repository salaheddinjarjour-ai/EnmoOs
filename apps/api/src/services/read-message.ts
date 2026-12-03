import { AgentEscalation, BudgetExceeded } from "@enmo/agents";
import type { Client } from "@enmo/db";
import { toReviewImage, type ReviewImage } from "@enmo/providers";
import {
  LOGO_REQUEST,
  READ_LIMITS,
  readByRules,
  type AspectRatio,
  type CreationIntent,
  type ImproveOutput,
  type ImproveRequest,
  type ReadOutput,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { AppError, notFound } from "../lib/errors";
import { runAgentFor } from "../orchestrator/agent-run";
import { brandContextOf } from "../orchestrator/context";
import { clientReferencePhotos, namedPhotos } from "../orchestrator/reference-photos";
import type { ServiceUser } from "./actor";

/*
 * Reading what somebody typed before anything is done with it (@enmo/shared contracts/read.ts):
 * MANAGER.read says what a message asks for in whatever dialect it is in and describes the picture
 * for the image model, and MANAGER.improve makes a rough note clear. Both run on READER_MODEL while
 * the person waits, so a reading that can't be had in time is the word rules' instead: a message is
 * never refused because the reader was busy.
 */

/** Usually about a second; past this the person is better served by the word rules. */
const READ_TIMEOUT_MS = 9_000;
const IMPROVE_TIMEOUT_MS = 25_000;

/** What the app makes of a message. */
export interface MessageReading extends Omit<ReadOutput, "photoIds"> {
  /** The client's own photos a picture is made from, by upload id. */
  referenceIds: string[];
}

export interface MessageToRead {
  client: Client;
  threadId: string | null;
  message: string;
  /** What the person chose instead of leaving it to the words. */
  chosen: CreationIntent | null;
  /** The person named the picture to change. */
  changing: boolean;
  /** The picture the message may be about, and its file. */
  picture: { description: string; aspectRatio: AspectRatio; storageKey: string | null } | null;
}

/** Large enough to tell what is in it; small enough that looking costs nothing to speak of. */
const PICTURE_MAX_EDGE = 768;

class TookTooLong extends Error {}

/** The call goes on in the background and is still recorded; only its answer comes too late. */
async function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new TookTooLong(`No answer within ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** A model now and then closes its last sentence with a stray tag or brace. */
function tidy(text: string): string {
  return text
    .replace(/<\/?\w*\s*\/?>/g, "")
    .replace(/[\s{}[\]']+$/u, "")
    .trim();
}

/**
 * The picture itself, for the reader to look at: the image model adds things nobody described, and
 * "take the plant away" means the plant that is there. Without the file the description has to do.
 */
async function seen(deps: Deps, picture: MessageToRead["picture"]): Promise<ReviewImage[]> {
  if (!picture?.storageKey) return [];
  try {
    const file = await deps.storage.get(picture.storageKey);
    return file ? [await toReviewImage(file.body, PICTURE_MAX_EDGE)] : [];
  } catch (error) {
    deps.logger.warn({ err: error }, "a message is read without seeing the picture it is about");
    return [];
  }
}

/**
 * Reads one message of a client's conversation. A choice of "campaign" or "question" leaves nothing
 * to read, and neither do words that plainly ask for a logo; everything else goes to the reader,
 * and to the word rules when it can't answer (no allowance left, no answer in time, an answer that
 * breaks its contract).
 */
export async function readMessage(deps: Deps, asked: MessageToRead): Promise<MessageReading> {
  const { message, chosen, changing, picture } = asked;
  const rules = (): MessageReading => {
    const { photoIds: _none, ...reading } = readByRules({ message, chosen, changing, picture });
    return { ...reading, referenceIds: [] };
  };
  if (!changing && (chosen === "campaign" || chosen === "question")) return rules();
  if (!changing && chosen === null && LOGO_REQUEST.test(message)) return rules();

  try {
    const [offered, images, thread] = await Promise.all([
      clientReferencePhotos(deps.prisma, asked.client.id),
      seen(deps, picture),
      asked.threadId
        ? deps.prisma.chatMessage.findMany({
            where: { threadId: asked.threadId },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: READ_LIMITS.threadMaxMessages,
            select: { role: true, kind: true, agent: true, content: true },
          })
        : [],
    ]);
    const photos = namedPhotos(offered);
    const { output } = await within(
      runAgentFor(
        deps,
        "MANAGER.read",
        {
          message,
          brand: brandContextOf(asked.client),
          picture: picture && {
            description: picture.description,
            aspectRatio: picture.aspectRatio,
          },
          chosen,
          changing,
          photos: photos.named,
          thread: thread.reverse(),
        },
        { taskId: null, campaignId: null, clientId: asked.client.id },
        { model: deps.config.READER_MODEL, maxRetries: 1, images },
      ),
      READ_TIMEOUT_MS,
    );
    const { photoIds, ...reading } = output;
    return {
      ...reading,
      understood: tidy(reading.understood),
      referenceIds: photos.idsOf(photoIds),
    };
  } catch (error) {
    deps.logger.warn(
      { err: error, clientId: asked.client.id },
      "a message couldn't be read by the model; the word rules decided",
    );
    return rules();
  }
}

const IMPROVE_FAILED = "The request couldn't be improved just now. Send it as it is, or try again.";
const IMPROVE_BUDGET =
  "The team has used up today's AI allowance, so the request can't be improved now. Send it as it is.";

/**
 * POST /conversations/improve. The person's rough note as a clear request, and what is still missing
 * from it. Nothing is stored or sent: they read it and change it first. NOT_FOUND for an unknown or
 * archived client; CONFLICT, in a plain sentence, when the model can't do it now.
 */
export async function improveRequest(
  deps: Deps,
  user: ServiceUser,
  body: ImproveRequest,
): Promise<ImproveOutput> {
  const client = await deps.prisma.client.findUnique({ where: { id: body.clientId } });
  if (!client || client.archivedAt) throw notFound("Client");
  try {
    const { output } = await within(
      runAgentFor(
        deps,
        "MANAGER.improve",
        { text: body.text.trim(), brand: brandContextOf(client), chosen: body.intent ?? null },
        { taskId: null, campaignId: null, clientId: client.id },
        { model: deps.config.READER_MODEL, maxRetries: 1, readerId: user.id },
      ),
      IMPROVE_TIMEOUT_MS,
    );
    return {
      text: tidy(output.text),
      missing: output.missing.map(tidy).filter((question) => question.length > 0),
    };
  } catch (error) {
    if (error instanceof BudgetExceeded) throw new AppError("CONFLICT", IMPROVE_BUDGET);
    if (error instanceof AgentEscalation || error instanceof TookTooLong) {
      deps.logger.warn({ err: error, clientId: client.id }, "a request couldn't be improved");
      throw new AppError("CONFLICT", IMPROVE_FAILED);
    }
    throw error;
  }
}
