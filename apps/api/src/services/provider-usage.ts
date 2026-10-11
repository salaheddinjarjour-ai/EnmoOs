import {
  CLIP_ASSET_PROVIDER,
  costUsdMicros,
  pricingFor,
  type ProviderUsageDto,
  type ProviderUsageLine,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { DAY_MS } from "../lib/clock";

/*
 * Provider usage (Phase 2, unit I): what the system did with each provider over the last `days`,
 * counted from its own rows. Agent runs are priced at list prices (packages/shared pricing);
 * visuals, transcripts and clips have no price table here, so their estimate is null rather than a
 * guess. The mock agents record the model they stood in for, so "simulated" for agents follows
 * how the server runs now (LLM_PROVIDER); for visuals and transcripts the row names its provider.
 */

const MOCK = "mock";

export async function getProviderUsage(
  deps: Pick<Deps, "prisma" | "clock" | "config">,
  days: number,
): Promise<ProviderUsageDto> {
  const to = deps.clock.now();
  const from = new Date(to.getTime() - days * DAY_MS);
  const period = { gte: from, lte: to };

  const [runs, takes, transcripts, clips, published] = await Promise.all([
    deps.prisma.agentRun.groupBy({
      by: ["model"],
      where: { createdAt: period },
      _count: { _all: true },
      _sum: {
        inputTokens: true,
        outputTokens: true,
        cacheReadTokens: true,
        cacheWriteTokens: true,
      },
      orderBy: { model: "asc" },
    }),
    deps.prisma.asset.groupBy({
      by: ["provider", "kind"],
      // Platform frames are cut locally from a master, and a clip post's video is a copy of a clip
      // cut from the client's own recording (counted under clips below): neither was rendered by a
      // provider.
      where: {
        createdAt: period,
        status: "READY",
        role: { not: "VARIANT_FRAME" },
        provider: { not: CLIP_ASSET_PROVIDER },
      },
      _count: { _all: true },
      _sum: { durationSec: true },
      orderBy: [{ provider: "asc" }, { kind: "asc" }],
    }),
    deps.prisma.transcript.findMany({
      where: { updatedAt: period, status: "READY" },
      select: { provider: true, upload: { select: { durationSec: true } } },
    }),
    deps.prisma.clipCandidate.aggregate({
      where: { updatedAt: period, status: "READY" },
      _count: { _all: true },
      _sum: { durationSec: true },
    }),
    deps.prisma.publishJob.groupBy({
      by: ["dryRun"],
      where: { publishedAt: period, status: "PUBLISHED" },
      _count: { _all: true },
      orderBy: { dryRun: "asc" },
    }),
  ]);

  const lines: ProviderUsageLine[] = [];

  for (const row of runs) {
    const tokens = {
      inputTokens: row._sum.inputTokens ?? 0,
      outputTokens: row._sum.outputTokens ?? 0,
      cacheReadTokens: row._sum.cacheReadTokens ?? 0,
      cacheWriteTokens: row._sum.cacheWriteTokens ?? 0,
    };
    lines.push({
      area: "agents",
      provider: row.model,
      simulated: deps.config.LLM_PROVIDER === MOCK,
      counts: [
        { label: "runs", value: row._count._all },
        { label: "input tokens", value: tokens.inputTokens },
        { label: "output tokens", value: tokens.outputTokens },
        { label: "cached tokens read", value: tokens.cacheReadTokens },
      ],
      estimatedUsd: costUsdMicros(tokens, pricingFor(row.model)) / 1_000_000,
    });
  }

  const visuals = new Map<string, { images: number; videos: number; seconds: number }>();
  for (const row of takes) {
    const entry = visuals.get(row.provider) ?? { images: 0, videos: 0, seconds: 0 };
    if (row.kind === "VIDEO") {
      entry.videos += row._count._all;
      entry.seconds += row._sum.durationSec ?? 0;
    } else {
      entry.images += row._count._all;
    }
    visuals.set(row.provider, entry);
  }
  for (const [provider, entry] of visuals) {
    lines.push({
      area: "visuals",
      provider,
      simulated: provider === MOCK,
      counts: [
        { label: "images", value: entry.images },
        { label: "videos", value: entry.videos },
        { label: "seconds of video", value: Math.round(entry.seconds) },
      ],
      estimatedUsd: null,
    });
  }

  const spoken = new Map<string, { count: number; seconds: number }>();
  for (const row of transcripts) {
    const entry = spoken.get(row.provider) ?? { count: 0, seconds: 0 };
    entry.count += 1;
    entry.seconds += row.upload.durationSec ?? 0;
    spoken.set(row.provider, entry);
  }
  for (const [provider, entry] of [...spoken].sort(([a], [b]) => a.localeCompare(b))) {
    lines.push({
      area: "transcripts",
      provider,
      simulated: provider === MOCK,
      counts: [
        { label: "transcripts", value: entry.count },
        { label: "minutes of audio", value: Math.round(entry.seconds / 60) },
      ],
      estimatedUsd: null,
    });
  }

  if (clips._count._all > 0) {
    lines.push({
      area: "clips",
      provider: "this server",
      simulated: false,
      counts: [
        { label: "clips rendered", value: clips._count._all },
        { label: "seconds of video", value: Math.round(clips._sum.durationSec ?? 0) },
      ],
      estimatedUsd: null,
    });
  }

  for (const row of published) {
    lines.push({
      area: "publishing",
      provider: row.dryRun ? "dry run" : "live",
      simulated: row.dryRun,
      counts: [{ label: "posts published", value: row._count._all }],
      estimatedUsd: null,
    });
  }

  return { from: from.toISOString(), to: to.toISOString(), days, lines };
}
