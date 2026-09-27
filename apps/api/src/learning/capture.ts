import { Prisma } from "@enmo/db";
import {
  MetricsError,
  dryRunExternalId,
  isMetricsError,
  type MetricsRequest,
  type NormalizedMetrics,
} from "@enmo/providers";
import { engagementRate, engagementsOf, scoringAgesFor, type EngagementCounts } from "@enmo/shared";
import type { Deps } from "../deps";
import { HOUR_MS } from "../lib/clock";
import { copyOf } from "../publishing/context";
import { metricsAccount, metricsProviderFor, refusedToken } from "./accounts";

/*
 * One capture checkpoint of one published variant (DESIGN §F "Metrics"): the variant's
 * MetricsProvider (deps.metricsProviders, from its PublishJob's dryRun and account) is asked for
 * the numbers at `ageHours` after publishing, and they are stored as a PerformanceMetric, once:
 * the row is unique per (variantId, ageHours), and a checkpoint already captured is never asked
 * for again. A live read goes through the job's account, and a token the platform refuses takes
 * the account-expiry path (accounts.ts).
 */

/**
 * What became of a checkpoint: stored now, already there, or skipped (the variant isn't out, the
 * checkpoint isn't due yet, its account can't be read through until someone reconnects it, or it
 * went out for real and can't be measured any more: metricsProviderFor).
 */
export type CaptureOutcome = "stored" | "existing" | "skipped";

export interface CaptureResult {
  outcome: CaptureOutcome;
  /** The checkpoint is one the variant is scored from (scoringAgesFor). */
  scoring: boolean;
}

/** PerformanceMetric counts are 32-bit integers; a count past that is stored at the ceiling. */
const INT_MAX = 2_147_483_647;

function stored(value: number | null): number | null {
  return value === null ? null : Math.min(INT_MAX, Math.max(0, Math.round(value)));
}

function storedCounts(metrics: NormalizedMetrics): EngagementCounts {
  return {
    views: stored(metrics.views),
    reach: stored(metrics.reach),
    likes: stored(metrics.likes),
    comments: stored(metrics.comments),
    shares: stored(metrics.shares),
    saves: stored(metrics.saves),
    followers: stored(metrics.followers),
  };
}

/** `raw` as JSON (what a provider received, or a simulation's inputs). */
function rawJson(raw: unknown): Prisma.InputJsonValue | typeof Prisma.JsonNull {
  if (raw === undefined || raw === null) return Prisma.JsonNull;
  return JSON.parse(JSON.stringify(raw)) as Prisma.InputJsonValue;
}

const TARGET_SELECT = {
  id: true,
  platform: true,
  post: {
    select: {
      clientId: true,
      type: true,
      copy: true,
      client: { select: { timezone: true } },
    },
  },
  publishJob: {
    select: {
      status: true,
      publishedAt: true,
      externalId: true,
      dryRun: true,
      socialAccountId: true,
    },
  },
} as const satisfies Prisma.PostVariantSelect;

/**
 * Captures one checkpoint. Throws the provider's MetricsError (after a refused token has taken the
 * account-expiry path: a TikTok token renewed meanwhile makes it a retryable one) or any other
 * failure, having stored nothing.
 */
export async function captureCheckpoint(
  deps: Deps,
  variantId: string,
  ageHours: number,
): Promise<CaptureResult> {
  const variant = await deps.prisma.postVariant.findUnique({
    where: { id: variantId },
    select: TARGET_SELECT,
  });
  const job = variant?.publishJob;
  if (!variant || !job || job.status !== "PUBLISHED" || !job.publishedAt) {
    return { outcome: "skipped", scoring: false };
  }
  const { platform } = variant;
  const scoring = scoringAgesFor(platform, variant.post.type).includes(ageHours);
  const existing = await deps.prisma.performanceMetric.findUnique({
    where: { variantId_ageHours: { variantId, ageHours } },
    select: { id: true },
  });
  if (existing) return { outcome: "existing", scoring };
  const now = deps.clock.now();
  if (job.publishedAt.getTime() + ageHours * HOUR_MS > now.getTime()) {
    return { outcome: "skipped", scoring: false };
  }

  const provider = metricsProviderFor(deps, platform, {
    dryRun: job.dryRun,
    hasAccount: job.socialAccountId !== null,
  });
  if (!provider) return { outcome: "skipped", scoring: false };
  const live = provider.source !== "synthetic";
  const externalId = job.externalId ?? (live ? null : dryRunExternalId(variant.id));
  const account = live ? await metricsAccount(deps, job.socialAccountId, platform) : null;
  if (!externalId || (live && !account)) return { outcome: "skipped", scoring: false };

  const request: MetricsRequest = {
    variantId,
    clientId: variant.post.clientId,
    platform,
    postType: variant.post.type,
    externalId,
    publishedAt: job.publishedAt,
    ageHours,
    timezone: variant.post.client.timezone,
    hookSec: copyOf(variant.post)?.script?.hookTimestampSec ?? null,
  };
  let metrics: NormalizedMetrics;
  try {
    metrics = await provider.fetch(request, account);
  } catch (error) {
    if (account && isMetricsError(error) && error.code === "AUTH") {
      const retry = await refusedToken(deps, account.id, platform);
      if (retry) {
        throw new MetricsError("UNAVAILABLE", `${error.message} (${retry})`, { cause: error });
      }
    }
    throw error;
  }

  const counts = storedCounts(metrics);
  const { count } = await deps.prisma.performanceMetric.createMany({
    data: [
      {
        variantId,
        platform,
        capturedAt: now,
        ageHours,
        views: counts.views,
        reach: counts.reach,
        likes: counts.likes,
        comments: counts.comments,
        shares: counts.shares,
        saves: counts.saves,
        engagements: Math.min(INT_MAX, engagementsOf(counts)),
        engagementRate: engagementRate(counts),
        source: provider.source,
        raw: rawJson(metrics.raw),
      },
    ],
    // A concurrent capture of the same checkpoint stored it first: that one stands.
    skipDuplicates: true,
  });
  return { outcome: count > 0 ? "stored" : "existing", scoring };
}
