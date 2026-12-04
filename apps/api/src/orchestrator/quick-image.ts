import type { ImageRequest } from "@enmo/db";
import {
  downloadOutput,
  extensionForMimeType,
  isPermanentVisualError,
  rendersPlaceholders,
  type VisualOutput,
  type VisualSubmitResult,
} from "@enmo/providers";
import {
  AspectRatio,
  CHAT_MESSAGE_PAYLOAD,
  VisualStyleTokens,
  type ChatMessageDto,
  type ImagePayload,
} from "@enmo/shared";
import { UnrecoverableError } from "bullmq";
import type { Deps } from "../deps";
import { enqueueImageRender, renderPollDelayMs, type ImageRenderJob } from "../jobs/queues";
import type { RunAttempt } from "../jobs/types";
import { parseStored } from "../lib/stored";
import { hasBudgetToday } from "../services/budget";
import { EventBatch } from "./events";
import { CHAT_MESSAGE_SELECT, messageUpdated, toChatMessageDto } from "./messages";
import { providerInFlight } from "./provider-load";
import { referenceImagesFor } from "./reference-photos";
import { imageSize, RENDER_POLL_MAX_ATTEMPTS } from "./renders";
import { assetUpdated, lineageRootId, lineageWhere } from "./takes";

/*
 * A picture asked for in a quick conversation (services/conversations.ts writes the request).
 * image.render takes it through the image provider: submit, poll, store. The Asset is created only
 * when the file is stored, so EnmoLab never shows a picture that doesn't exist; a change becomes
 * the next version of the picture it changes, and that picture stays current until then. What a
 * person reads on failure is written here in plain words; the provider's own message goes to the
 * log. Every step acts only from the status it expects, so a repeated job does nothing.
 */

export const IMAGE_IN_FLIGHT = ["QUEUED", "SUBMITTING", "RENDERING"] as const;

/** Longer than a render's own polling limit (about 15 minutes), so a slow render isn't cut off. */
const STALE_AFTER_MS = 30 * 60_000;

const BUDGET_SPENT =
  "The team has used up today's AI allowance, so this picture wasn't made. It resets at midnight UTC.";
const NO_CREDIT =
  "The image service is out of credit, so this picture wasn't made. Someone needs to top it up.";
const REFUSED = "The image service refused to make this one. Try again, or change the wording.";
const COULD_NOT_MAKE = "The image service couldn't make this one. Please try again.";
const TOOK_TOO_LONG = "The image service took too long with this one. Please try again.";
const LOST = "This one got lost on the way. Please try again.";

export const IMAGE_MAKING_LINE = "Making it now.";
export const IMAGE_CHANGING_LINE = "Making the change now, as a new version.";

function plainReason(raw: string): string {
  return /credit|quota|billing|payment/i.test(raw) ? NO_CREDIT : COULD_NOT_MAKE;
}

type RequestRow = Pick<
  ImageRequest,
  | "id"
  | "status"
  | "provider"
  | "aspectRatio"
  | "version"
  | "parentAssetId"
  | "error"
  | "understood"
>;

/** What the conversation shows for a request, as it stands. */
export function imagePayloadOf(
  request: RequestRow,
  asset: { id: string; url: string | null; version: number } | null,
): ImagePayload {
  const state =
    request.status === "READY" ? "ready" : request.status === "FAILED" ? "failed" : "making";
  return {
    requestId: request.id,
    state,
    assetId: state === "ready" ? (asset?.id ?? null) : null,
    version: asset?.version ?? request.version,
    url: state === "ready" ? (asset?.url ?? null) : null,
    aspectRatio: AspectRatio.parse(request.aspectRatio),
    standIn: rendersPlaceholders(request.provider),
    change: request.parentAssetId !== null,
    error: state === "failed" ? (request.error ?? LOST) : null,
    understood: request.understood,
  };
}

/** Rewrites the request's chat message to match the request, and tells the open conversation. */
async function showRequest(deps: Deps, requestId: string): Promise<void> {
  const request = await deps.prisma.imageRequest.findUnique({
    where: { id: requestId },
    include: { asset: { select: { id: true, url: true, version: true } } },
  });
  if (!request?.messageId) return;
  const payload = CHAT_MESSAGE_PAYLOAD.IMAGE.parse(imagePayloadOf(request, request.asset));
  const content =
    payload.state === "ready"
      ? payload.version > 1
        ? `Here is version ${payload.version}.`
        : "Here it is."
      : payload.state === "failed"
        ? (payload.error ?? LOST)
        : payload.change
          ? IMAGE_CHANGING_LINE
          : IMAGE_MAKING_LINE;
  let message: ChatMessageDto;
  try {
    const row = await deps.prisma.chatMessage.update({
      where: { id: request.messageId },
      data: { content, payload },
      select: CHAT_MESSAGE_SELECT,
    });
    message = toChatMessageDto(row);
  } catch (error) {
    // The conversation was removed while the picture was being made.
    deps.logger.warn({ err: error, requestId }, "could not update a picture's chat message");
    return;
  }
  await messageUpdated(new EventBatch(), message).publish(deps);
}

async function failRequest(deps: Deps, requestId: string, error: string): Promise<void> {
  const failed = await deps.prisma.imageRequest.updateMany({
    where: { id: requestId, status: { in: [...IMAGE_IN_FLIGHT] } },
    data: { status: "FAILED", error, updatedAt: deps.clock.now() },
  });
  if (failed.count > 0) await showRequest(deps, requestId);
}

/**
 * Requests nothing has moved for STALE_AFTER_MS end here, in the database: what a person was told
 * stays true, and a late render can't flip to ready (store only writes from RENDERING).
 */
export async function failStaleImages(deps: Deps, threadId?: string): Promise<void> {
  const cutoff = new Date(deps.clock.now().getTime() - STALE_AFTER_MS);
  const stale = await deps.prisma.imageRequest.findMany({
    where: { threadId, status: { in: [...IMAGE_IN_FLIGHT] }, updatedAt: { lt: cutoff } },
    select: { id: true },
    take: 20,
  });
  for (const request of stale) await failRequest(deps, request.id, LOST);
}

export async function runImageRender(
  deps: Deps,
  job: ImageRenderJob,
  attempt: RunAttempt,
): Promise<void> {
  try {
    await step(deps, job);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    if (isPermanentVisualError(error)) {
      deps.logger.warn({ err: error, requestId: job.requestId }, "the provider refused a picture");
      await failRequest(deps, job.requestId, plainReason(reason));
      throw new UnrecoverableError(reason);
    }
    if (attempt.isLast) {
      deps.logger.warn({ err: error, requestId: job.requestId }, "a picture failed every retry");
      await failRequest(deps, job.requestId, plainReason(reason));
    }
    throw error;
  }
}

/**
 * Looks again after a delay. Waiting for a free slot at the provider and polling a render share
 * the job's attempt number (it names the job), so the waits are counted apart: a picture that
 * queued for a long time still gets its full polling time once it is paid for.
 */
function again(deps: Deps, job: ImageRenderJob, waiting = false): Promise<string> {
  return enqueueImageRender(
    deps.queues,
    {
      requestId: job.requestId,
      attempt: job.attempt + 1,
      waited: job.waited + (waiting ? 1 : 0),
    },
    { delayMs: renderPollDelayMs(deps.config, job.attempt) },
  );
}

/** The provider's limit counts every render it holds: takes, logos and pictures alike. */
export async function providerIsFull(deps: Deps): Promise<boolean> {
  const limit = deps.visual.maxInFlight;
  return limit !== undefined && (await providerInFlight(deps)) >= limit;
}

async function step(deps: Deps, job: ImageRenderJob): Promise<void> {
  const request = await deps.prisma.imageRequest.findUnique({
    where: { id: job.requestId },
    include: {
      client: { select: { id: true, name: true, visualStyle: true, archivedAt: true } },
      parentAsset: { select: { url: true } },
    },
  });
  if (!request) return;

  if (request.status === "QUEUED") {
    if (request.client.archivedAt) {
      await failRequest(deps, request.id, "The client was archived, so this picture wasn't made.");
      return;
    }
    if (await providerIsFull(deps)) {
      if (job.waited >= RENDER_POLL_MAX_ATTEMPTS)
        await failRequest(deps, request.id, TOOK_TOO_LONG);
      else await again(deps, job, true);
      return;
    }
    // A picture starts from one message, with no plan to approve, so it stops when the day's
    // allowance has run out.
    if (!(await hasBudgetToday(deps))) {
      await failRequest(deps, request.id, BUDGET_SPENT);
      return;
    }
    // A submit is paid for, and its answer can be lost. Claimed first, a retry can't pay again: a
    // request left here with no job id reads as failed once it goes stale.
    const claimed = await deps.prisma.imageRequest.updateMany({
      where: { id: request.id, status: "QUEUED" },
      data: { status: "SUBMITTING", updatedAt: deps.clock.now() },
    });
    if (claimed.count === 0) return;
    let submitted: VisualSubmitResult;
    try {
      submitted = await deps.visual.submit({
        kind: "IMAGE",
        prompt: request.prompt,
        negativePrompt: request.negativePrompt,
        aspectRatio: AspectRatio.parse(request.aspectRatio),
        durationSec: null,
        seed: null,
        referenceImageUrl: request.parentAsset?.url ?? null,
        referenceImages: await referenceImagesFor(deps, request.clientId, request.referenceIds),
        brand: {
          name: request.client.name,
          tokens: parseStored(
            VisualStyleTokens,
            request.client.visualStyle,
            `Client ${request.client.id}.visualStyle`,
          ),
        },
        meta: { shotId: "picture", sceneText: null, version: request.version },
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      deps.logger.warn({ err: error, requestId: request.id }, "submitting a picture failed");
      await failRequest(deps, request.id, plainReason(reason));
      return;
    }
    const recorded = await deps.prisma.imageRequest.updateMany({
      where: { id: request.id, status: "SUBMITTING" },
      data: {
        status: "RENDERING",
        provider: deps.visual.name,
        providerJobId: submitted.jobId,
        providerModel: submitted.model,
        updatedAt: deps.clock.now(),
      },
    });
    if (recorded.count === 0) {
      await deps.visual.cancel?.(submitted.jobId).catch(() => undefined);
      return;
    }
    await again(deps, job);
    return;
  }

  if (request.status !== "RENDERING" || !request.providerJobId) return;
  const status = await deps.visual.status(request.providerJobId);
  switch (status.state) {
    case "queued":
    case "running":
      if (job.attempt - job.waited >= RENDER_POLL_MAX_ATTEMPTS)
        await failRequest(deps, request.id, TOOK_TOO_LONG);
      else await again(deps, job);
      return;
    case "failed":
      deps.logger.warn(
        { requestId: request.id, reason: status.error },
        "a picture's render failed",
      );
      await failRequest(deps, request.id, plainReason(status.error ?? ""));
      return;
    case "rejected":
      deps.logger.warn({ requestId: request.id, reason: status.error }, "a picture was refused");
      await failRequest(deps, request.id, REFUSED);
      return;
    case "succeeded":
      await store(deps, request, status.outputs ?? []);
      return;
  }
}

async function store(
  deps: Deps,
  request: ImageRequest,
  outputs: readonly VisualOutput[],
): Promise<void> {
  const [main] = outputs;
  if (!main) {
    await failRequest(deps, request.id, COULD_NOT_MAKE);
    return;
  }
  const file = await downloadOutput(main, deps.fetch);
  // Decodes every pixel: a truncated download fails here and the job's retry fetches it again.
  const size = await imageSize(file.bytes);
  const key = `quick/${request.clientId}/${request.id}.${extensionForMimeType(file.mimeType)}`;
  const { url } = await deps.storage.put(key, file.bytes, file.mimeType);
  const now = deps.clock.now();

  const asset = await deps.prisma.$transaction(async (tx) => {
    const claimed = await tx.imageRequest.updateMany({
      where: { id: request.id, status: "RENDERING" },
      data: { status: "READY", updatedAt: now },
    });
    // Marked failed while this was downloading: the person was told so, and it stays that way.
    if (claimed.count === 0) return null;

    // The picture it changes, when that still exists. Its row is locked, so two versions of one
    // picture can't both take the same number.
    const parent = request.parentAssetId
      ? await tx.asset.findUnique({
          where: { id: request.parentAssetId },
          select: { id: true, rootAssetId: true },
        })
      : null;
    const rootId = parent ? lineageRootId(parent) : null;
    let version = 1;
    if (rootId) {
      await tx.$queryRaw`SELECT "id" FROM "Asset" WHERE "id" = ${rootId} FOR UPDATE`;
      const newest = await tx.asset.findFirst({
        where: lineageWhere(rootId),
        orderBy: { version: "desc" },
        select: { version: true },
      });
      version = (newest?.version ?? 0) + 1;
      await tx.asset.updateMany({
        where: { AND: [lineageWhere(rootId), { isCurrent: true }] },
        data: { isCurrent: false },
      });
    }
    const created = await tx.asset.create({
      data: {
        clientId: request.clientId,
        threadId: request.threadId,
        role: "STANDALONE",
        kind: "IMAGE",
        status: "READY",
        parentAssetId: parent?.id ?? null,
        rootAssetId: rootId,
        version,
        isCurrent: true,
        provider: request.provider,
        providerModel: request.providerModel,
        providerJobId: request.providerJobId,
        prompt: request.prompt,
        negativePrompt: request.negativePrompt,
        // The words the person typed for this version, as typed.
        params: { origin: "conversation", instruction: request.request },
        storageKey: key,
        url,
        mimeType: file.mimeType,
        width: size?.width ?? null,
        height: size?.height ?? null,
        bytes: file.bytes.length,
        createdById: request.createdById,
        createdAt: now,
      },
    });
    // v1 names itself as the root, the way the visual loop writes it.
    const stored = rootId
      ? created
      : await tx.asset.update({ where: { id: created.id }, data: { rootAssetId: created.id } });
    await tx.imageRequest.update({
      where: { id: request.id },
      data: { assetId: stored.id, version, updatedAt: now },
    });
    return stored;
  });

  if (!asset) {
    // Another run of this job may have stored the same picture under the same key a moment ago:
    // the file goes only when no picture came of the request.
    const now_ = await deps.prisma.imageRequest.findUnique({
      where: { id: request.id },
      select: { status: true },
    });
    if (now_?.status !== "READY") await deps.storage.delete(key);
    return;
  }
  await assetUpdated(new EventBatch(), asset).publish(deps);
  await showRequest(deps, request.id);
}
