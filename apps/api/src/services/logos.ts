import type { Prisma } from "@enmo/db";
import { rendersPlaceholders } from "@enmo/providers";
import { LOGO_LIMITS, type LogoIdeaState, type LogoSetDto } from "@enmo/shared";
import type { z } from "zod";
import type { Deps } from "../deps";
import { enqueueLogoMake } from "../jobs/queues";
import type { CreateLogoSetRequest } from "@enmo/shared";
import type { ServiceUser } from "./actor";

/*
 * Logo ideas (orchestrator/logo.ts makes them). Kept for the whole agency: a concept for a business
 * that isn't a client yet has no client to hang off. A worker can die with a render in flight, so
 * an idea nothing has moved for a while reads as failed rather than as forever in progress. Every
 * time on these rows comes from deps.clock, which that comparison reads.
 */

/** Longer than a render's own polling limit (about 15 minutes), so a slow render isn't cut off. */
const STALE_AFTER_MS = 30 * 60_000;
const STALE_REASON = "This one got lost on the way. Please try again.";

const INCLUDE = {
  ideas: { orderBy: { position: "asc" } },
} satisfies Prisma.LogoSetInclude;

type SetRow = Prisma.LogoSetGetPayload<{ include: typeof INCLUDE }>;

export function toLogoSetDto(row: SetRow, now: Date): LogoSetDto {
  const ideas = row.ideas.map((idea) => {
    const settled = idea.status === "READY" || idea.status === "FAILED";
    const stale = !settled && now.getTime() - idea.updatedAt.getTime() > STALE_AFTER_MS;
    const state: LogoIdeaState =
      idea.status === "READY" ? "ready" : idea.status === "FAILED" || stale ? "failed" : "making";
    return {
      id: idea.id,
      concept: idea.concept,
      state,
      url: state === "ready" ? idea.url : null,
      standIn: rendersPlaceholders(idea.provider),
      error: state === "failed" ? (idea.error ?? STALE_REASON) : null,
    };
  });
  const lost =
    row.ideas.length === 0 &&
    !row.error &&
    now.getTime() - row.createdAt.getTime() > STALE_AFTER_MS;
  const error = row.error ?? (lost ? STALE_REASON : null);
  return {
    id: row.id,
    businessName: row.businessName,
    about: row.about,
    style: row.style,
    making: !error && (ideas.length === 0 || ideas.some((idea) => idea.state === "making")),
    error,
    ideas,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function createLogoSet(
  deps: Deps,
  user: ServiceUser,
  body: z.output<typeof CreateLogoSetRequest>,
): Promise<LogoSetDto> {
  const row = await deps.prisma.logoSet.create({
    data: {
      businessName: body.businessName,
      about: body.about,
      style: body.style,
      createdById: user.id,
      createdAt: deps.clock.now(),
    },
    include: INCLUDE,
  });
  try {
    await enqueueLogoMake(deps.queues, { setId: row.id });
  } catch (error) {
    await deps.prisma.logoSet.delete({ where: { id: row.id } });
    throw error;
  }
  return toLogoSetDto(row, deps.clock.now());
}

export async function listLogoSets(deps: Deps): Promise<{ items: LogoSetDto[] }> {
  const rows = await deps.prisma.logoSet.findMany({
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: LOGO_LIMITS.listMax,
    include: INCLUDE,
  });
  const now = deps.clock.now();
  return { items: rows.map((row) => toLogoSetDto(row, now)) };
}
