import type { Asset } from "@enmo/db";
import { assetStorageKey, renderVariantFrame, VariantFrameSourceError } from "@enmo/providers";
import { FORMAT_PIXELS, VisualStyleTokens } from "@enmo/shared";
import type { Deps } from "../deps";
import type { AdaptRenderJob } from "../jobs/queues";
import type { RunAttempt } from "../jobs/types";
import { parseStored, StoredDataError } from "../lib/stored";
import { afterCommit } from "./after-commit";
import { EventBatch } from "./events";
import { assetUpdated, takeParams } from "./takes";
import { failFrame, onFrameRendered } from "./variant-completion";
import { frameParams } from "./variant-frames";

/*
 * adapt.render (DESIGN §D media queue, §F "Adapter formats"): one frame of a variant rendered with
 * sharp from its master (imaging/adapt in @enmo/providers): cut around the Adapter's focus point
 * and zoom, resized to the variant's FORMAT_PIXELS, the overlay set in the client's fonts and
 * palette, a JPEG at ADAPT_JPEG_QUALITY. It is stored under assetStorageKey and the frame goes
 * READY. A job for a frame that is no longer current (a re-adapt cut the next version) does
 * nothing, and one for a frame already READY only re-runs what follows it.
 */

/** Why a frame can't be rendered however often it is retried. */
class UnrenderableFrame extends Error {
  override readonly name = "UnrenderableFrame";
}

const JPEG = "image/jpeg";

/** The frame the job names: its variant's frame at `position` of version `version`. */
function loadFrame(deps: Deps, job: AdaptRenderJob) {
  return deps.prisma.asset.findFirst({
    where: {
      variantId: job.variantId,
      position: job.position,
      version: job.version,
      role: "VARIANT_FRAME",
    },
    include: {
      variant: { select: { format: true } },
      client: { select: { visualStyle: true } },
      campaign: { select: { status: true } },
    },
    orderBy: { createdAt: "desc" },
  });
}

/**
 * The still a frame is cut from: the master's own file for an image, a clip's poster frame
 * (TakeParams.posterStorageKey; MockProvider's "video" is its poster PNG).
 */
function stillKeyOf(master: Asset): string | null {
  return (
    takeParams(master).posterStorageKey ??
    (master.mimeType?.startsWith("image/") ? master.storageKey : null)
  );
}

async function masterStill(deps: Deps, masterId: string | null): Promise<Buffer> {
  const master = masterId ? await deps.prisma.asset.findUnique({ where: { id: masterId } }) : null;
  if (!master) throw new UnrenderableFrame("its master take no longer exists");
  const key = stillKeyOf(master);
  if (!key) throw new UnrenderableFrame(`its master ${master.id} has no still to cut from`);
  // Storage may be briefly out of reach: that throws, and BullMQ retries.
  const file = await deps.storage.get(key);
  if (!file) throw new UnrenderableFrame(`its master's file ${key} is missing from storage`);
  return file.body;
}

export async function renderAdaptFrame(
  deps: Deps,
  job: AdaptRenderJob,
  attempt: RunAttempt,
): Promise<void> {
  const frame = await loadFrame(deps, job);
  if (!frame || !frame.isCurrent || !frame.variant) return;
  if (frame.status === "READY") {
    // A retry after the frame was stored: what follows it is idempotent.
    await onFrameRendered(deps, frame.id);
    return;
  }
  if (frame.status !== "QUEUED" && frame.status !== "RENDERING") return;
  if (frame.campaign?.status === "ARCHIVED") return;

  let jpeg: Buffer;
  try {
    const params = frameParams(frame);
    const style = parseStored(
      VisualStyleTokens,
      frame.client.visualStyle,
      `Client ${frame.clientId}.visualStyle`,
    );
    jpeg = await renderVariantFrame({
      master: await masterStill(deps, frame.parentAssetId ?? params.sourceAssetId),
      crop: params.crop,
      overlay: params.overlay,
      target: FORMAT_PIXELS[frame.variant.format],
      fonts: style.typography,
      palette: style.palette,
      quality: deps.config.ADAPT_JPEG_QUALITY,
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    if (
      error instanceof UnrenderableFrame ||
      error instanceof VariantFrameSourceError ||
      error instanceof StoredDataError
    ) {
      await failFrame(deps, frame.id, reason);
      return;
    }
    if (attempt.isLast) {
      await failFrame(deps, frame.id, `rendering it failed after every retry: ${reason}`);
    }
    throw error;
  }

  const key = assetStorageKey({ clientId: frame.clientId, assetId: frame.id, mimeType: JPEG });
  let url: string;
  try {
    ({ url } = await deps.storage.put(key, jpeg, JPEG));
  } catch (error) {
    if (attempt.isLast) {
      const reason = error instanceof Error ? error.message : String(error);
      await failFrame(deps, frame.id, `storing it failed after every retry: ${reason}`);
    }
    throw error;
  }
  const { width, height } = FORMAT_PIXELS[frame.variant.format];
  const [ready] = await deps.prisma.asset.updateManyAndReturn({
    where: { id: frame.id, isCurrent: true, status: { in: ["QUEUED", "RENDERING"] } },
    data: {
      status: "READY",
      storageKey: key,
      url,
      mimeType: JPEG,
      width,
      height,
      bytes: jpeg.length,
    },
  });
  if (!ready) {
    // Cut again meanwhile: nothing will show this file.
    await deps.storage.delete(key).catch(() => undefined);
    return;
  }
  await afterCommit(deps, "announcing a rendered frame", () =>
    assetUpdated(new EventBatch(), ready).publish(deps),
  );
  // A failure here fails the job: its retry finds the frame READY and runs this again.
  await onFrameRendered(deps, ready.id);
}
