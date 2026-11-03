import type { Prisma } from "@enmo/db";
import { rendersPlaceholders } from "@enmo/providers";
import {
  asksForPeople,
  LOGO_LIMITS,
  LOGO_NO_PEOPLE_NOTE,
  type LogoIdeaState,
  type LogoSetDto,
} from "@enmo/shared";
import type { z } from "zod";
import type { Deps } from "../deps";
import { enqueueLogoMake } from "../jobs/queues";
import { AppError, badRequest } from "../lib/errors";
import type { CreateLogoSetRequest } from "@enmo/shared";
import type { ServiceUser } from "./actor";

/*
 * Logo ideas (orchestrator/logo.ts makes them). Kept for the whole agency: a concept for a business
 * that isn't a client yet has no client to hang off. Every time on these rows comes from
 * deps.clock, which the stale check reads.
 */

/** Longer than a render's own polling limit (about 15 minutes), so a slow render isn't cut off. */
const STALE_AFTER_MS = 30 * 60_000;
const HOUR_MS = 3_600_000;
const STALE_REASON = "This one got lost on the way. Please try again.";

const INCLUDE = {
  ideas: { orderBy: { position: "asc" } },
} satisfies Prisma.LogoSetInclude;

type SetRow = Prisma.LogoSetGetPayload<{ include: typeof INCLUDE }>;

export function toLogoSetDto(row: SetRow): LogoSetDto {
  const ideas = row.ideas.map((idea) => {
    const state: LogoIdeaState =
      idea.status === "READY" ? "ready" : idea.status === "FAILED" ? "failed" : "making";
    return {
      id: idea.id,
      concept: idea.concept,
      state,
      url: state === "ready" ? idea.url : null,
      standIn: rendersPlaceholders(idea.provider),
      error: state === "failed" ? (idea.error ?? STALE_REASON) : null,
    };
  });
  return {
    id: row.id,
    businessName: row.businessName,
    about: row.about,
    style: row.style,
    making: !row.error && (ideas.length === 0 || ideas.some((idea) => idea.state === "making")),
    error: row.error,
    ideas,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Work nothing has moved for STALE_AFTER_MS ends here, in the database: what a person was told
 * stays true, and a late render can't flip to ready (orchestrator/logo.ts only stores from
 * RENDERING).
 */
async function failStale(deps: Pick<Deps, "prisma" | "clock">): Promise<void> {
  const now = deps.clock.now();
  const cutoff = new Date(now.getTime() - STALE_AFTER_MS);
  await deps.prisma.logoIdea.updateMany({
    where: { status: { in: ["QUEUED", "SUBMITTING", "RENDERING"] }, updatedAt: { lt: cutoff } },
    data: { status: "FAILED", error: STALE_REASON, updatedAt: now },
  });
  await deps.prisma.logoSet.updateMany({
    where: { error: null, ideas: { none: {} }, createdAt: { lt: cutoff } },
    data: { error: STALE_REASON },
  });
}

export async function createLogoSet(
  deps: Deps,
  user: ServiceUser,
  body: z.output<typeof CreateLogoSetRequest>,
): Promise<LogoSetDto> {
  if (asksForPeople(body)) throw badRequest(LOGO_NO_PEOPLE_NOTE);
  await failStale(deps);
  const now = deps.clock.now();
  const result = await deps.prisma.$transaction(async (tx) => {
    // Two tabs or a double click can't both pass the checks below.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`logos:${user.id}`}))`;
    const inProgress = await tx.logoSet.findFirst({
      where: {
        createdById: user.id,
        error: null,
        OR: [
          { ideas: { none: {} } },
          { ideas: { some: { status: { in: ["QUEUED", "SUBMITTING", "RENDERING"] } } } },
        ],
      },
      orderBy: { createdAt: "desc" },
      include: INCLUDE,
    });
    if (inProgress) return { row: inProgress, existing: true };
    const recent = await tx.logoSet.count({
      where: {
        createdById: user.id,
        createdAt: { gte: new Date(now.getTime() - HOUR_MS) },
      },
    });
    if (recent >= LOGO_LIMITS.perPersonHourly) {
      throw new AppError(
        "RATE_LIMITED",
        `You've made ${LOGO_LIMITS.perPersonHourly} sets of logo ideas this hour. Please try again in a while.`,
      );
    }
    const row = await tx.logoSet.create({
      data: {
        businessName: body.businessName,
        about: body.about,
        style: body.style,
        createdById: user.id,
        createdAt: now,
      },
      include: INCLUDE,
    });
    return { row, existing: false };
  });
  if (result.existing) {
    return {
      ...toLogoSetDto(result.row),
      notice: "You already have logos being made, so wait for those to finish first.",
    };
  }
  try {
    await enqueueLogoMake(deps.queues, { setId: result.row.id });
  } catch (error) {
    await deps.prisma.logoSet.delete({ where: { id: result.row.id } });
    throw error;
  }
  return toLogoSetDto(result.row);
}

export async function listLogoSets(deps: Deps): Promise<{ items: LogoSetDto[] }> {
  await failStale(deps);
  const rows = await deps.prisma.logoSet.findMany({
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: LOGO_LIMITS.listMax,
    include: INCLUDE,
  });
  return { items: rows.map(toLogoSetDto) };
}
