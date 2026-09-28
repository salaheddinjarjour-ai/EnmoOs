import { isMetricsError } from "@enmo/providers";
import { METRICS_SCOPES, PLATFORM_LABEL, type Platform } from "@enmo/shared";
import type { Deps } from "../deps";
import { asSentence } from "../orchestrator/escalation";
import { EventBatch } from "../orchestrator/events";
import { variantLabel } from "../publishing/context";

/*
 * Metrics reads that fail for good (DESIGN §F "Metrics", §G "AlertsPanel"). A variant whose numbers
 * can't be read is never scored, so its post never becomes SCORED; rather than leave that to the
 * logs, the failure is kept on the variant (PostVariant.metricsError, metricsErrorAt) with an
 * `alert` the first time, and GET /dashboard/alerts lists it until a capture is stored (which clears
 * it, with an `alert.resolved` so no open page keeps showing it) or the variant is scored. A token
 * the platform refused takes the account-expiry path instead (accounts.ts), whose own alert says to
 * reconnect it.
 */

/** Provider messages can be long; the reason is one line in the alerts panel. */
const DETAIL_MAX_CHARS = 200;

function detail(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const line = message
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.\s]+$/u, "");
  return line.length > DETAIL_MAX_CHARS ? `${line.slice(0, DETAIL_MAX_CHARS - 1)}…` : line;
}

/**
 * Why the read failed, for people, or null when it isn't one to keep: a refused token (its account
 * has its own alert), or a failure a later attempt may still get past (`final` is false).
 */
export function metricsFailureReason(
  error: unknown,
  platform: Platform,
  final: boolean,
): string | null {
  const label = PLATFORM_LABEL[platform];
  if (!isMetricsError(error)) {
    return final ? `the read kept failing (${detail(error)}); ENMO tries again` : null;
  }
  switch (error.code) {
    case "AUTH":
      return null;
    case "PERMISSION":
      return `${label} refused the read: the account's token lacks ${METRICS_SCOPES[platform].join(", ")}; reconnect the account and grant it`;
    case "NOT_FOUND":
      return `${label} no longer has the post; it may have been deleted there`;
    case "REJECTED":
    case "NOT_CONFIGURED":
      return `${label} refused the read (${detail(error)})`;
    case "RATE_LIMITED":
    case "UNAVAILABLE":
      return final ? `${label} kept failing (${detail(error)}); ENMO tries again` : null;
  }
}

/** The alert's words, as the realtime event and GET /dashboard/alerts both say them. */
export function metricsAlertMessage(ref: string, platform: Platform, reason: string): string {
  return asSentence(
    `Metrics for ${variantLabel(ref, PLATFORM_LABEL[platform])} can't be read, so the post can't be scored: ${reason}`,
  );
}

/**
 * Keeps why the variant's metrics can't be read, when the failure is one to keep
 * (metricsFailureReason), and raises the alert the first time. Never throws: the read's own
 * failure is what the caller reports.
 */
export async function noteMetricsFailure(
  deps: Deps,
  variantId: string,
  error: unknown,
  final: boolean,
): Promise<void> {
  try {
    const variant = await deps.prisma.postVariant.findUnique({
      where: { id: variantId },
      select: {
        platform: true,
        post: { select: { ref: true, clientId: true, campaignId: true } },
      },
    });
    const reason = variant && metricsFailureReason(error, variant.platform, final);
    if (!variant || !reason) return;
    const { count } = await deps.prisma.postVariant.updateMany({
      where: { id: variantId, metricsError: null },
      data: { metricsError: reason, metricsErrorAt: deps.clock.now() },
    });
    if (count === 0) {
      // Already open: it keeps its first time, with the latest reason.
      await deps.prisma.postVariant.updateMany({
        where: { id: variantId },
        data: { metricsError: reason },
      });
      return;
    }
    const events = new EventBatch();
    events.alert({
      kind: "failed",
      entityType: "PostVariant",
      entityId: variantId,
      message: metricsAlertMessage(variant.post.ref, variant.platform, reason),
      clientId: variant.post.clientId,
      campaignId: variant.post.campaignId,
    });
    await events.publish(deps);
  } catch (recordError) {
    deps.logger.error({ err: recordError, variantId }, "could not record a failed metrics read");
  }
}

/** A capture was stored: the variant's metrics can be read again, and its alert is resolved. */
export async function clearMetricsFailure(deps: Deps, variantId: string): Promise<void> {
  const { count } = await deps.prisma.postVariant.updateMany({
    where: { id: variantId, metricsError: { not: null } },
    data: { metricsError: null, metricsErrorAt: null },
  });
  if (count === 0) return;
  const variant = await deps.prisma.postVariant.findUnique({
    where: { id: variantId },
    select: { post: { select: { clientId: true } } },
  });
  await new EventBatch()
    .global("alert.resolved", {
      entityType: "PostVariant",
      entityId: variantId,
      clientId: variant?.post.clientId ?? null,
    })
    .publish(deps);
}
