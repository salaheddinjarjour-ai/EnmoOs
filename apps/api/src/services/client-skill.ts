import type { DbClient, DbTransaction } from "@enmo/db";
import {
  AUDIT_ACTIONS,
  SKILL_HISTORY_MAX,
  SKILL_MAX_CHARS,
  type ClientSkillDto,
  type ClientSkillResponse,
  type ClientSkillVersionDto,
  type SaveClientSkillRequest,
  type SkillSource,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { conflict, notFound } from "../lib/errors";
import { AUDIT_ENTITY, recordAudit } from "./audit";
import { mergeAnalystWeek, type AnalystWeek } from "./client-skill-model";
import { isPrismaError, requireEditableClient, type Actor } from "./clients";

/*
 * A client's skill file (Phase 2, unit D): Markdown the team and the Analyst keep up to date and
 * every agent reads about the client. It is kept as numbered versions that are never changed or
 * deleted: a save, a restore, an applied brand kit and the Analyst's weekly additions each make
 * the next version, so the history says who wrote what and nothing is lost. Saving text identical
 * to the current version makes no new version, and a save made from an out-of-date copy is refused
 * instead of overwriting whoever saved in between.
 */

type Db = DbClient | DbTransaction;

const AUTHOR = { select: { id: true, name: true } } as const;

interface SkillRow {
  id: string;
  clientId: string;
  version: number;
  content: string;
  source: SkillSource;
  note: string;
  createdAt: Date;
  createdBy: { id: string; name: string } | null;
}

function toVersionDto(row: Omit<SkillRow, "content">): ClientSkillVersionDto {
  return {
    id: row.id,
    clientId: row.clientId,
    version: row.version,
    source: row.source,
    note: row.note,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toSkillDto(row: SkillRow): ClientSkillDto {
  return { ...toVersionDto(row), content: row.content };
}

async function requireClient(db: Db, id: string): Promise<void> {
  const row = await db.client.findUnique({ where: { id }, select: { id: true } });
  if (!row) throw notFound("Client");
}

/** The current version (null before the first) and the history, newest first. */
export async function getClientSkill(db: Db, clientId: string): Promise<ClientSkillResponse> {
  await requireClient(db, clientId);
  const [current, history] = await Promise.all([
    db.clientSkill.findFirst({
      where: { clientId },
      orderBy: { version: "desc" },
      include: { createdBy: AUTHOR },
    }),
    db.clientSkill.findMany({
      where: { clientId },
      orderBy: { version: "desc" },
      take: SKILL_HISTORY_MAX,
      select: {
        id: true,
        clientId: true,
        version: true,
        source: true,
        note: true,
        createdAt: true,
        createdBy: AUTHOR,
      },
    }),
  ]);
  return { current: current ? toSkillDto(current) : null, history: history.map(toVersionDto) };
}

export async function getClientSkillVersion(
  db: Db,
  clientId: string,
  version: number,
): Promise<ClientSkillDto> {
  const row = await db.clientSkill.findUnique({
    where: { clientId_version: { clientId, version } },
    include: { createdBy: AUTHOR },
  });
  if (!row) throw notFound("Skill file version");
  return toSkillDto(row);
}

/** The text every agent is given about this client; null when there is no file or it is blank. */
export async function currentSkillContent(db: Db, clientId: string): Promise<string | null> {
  const row = await db.clientSkill.findFirst({
    where: { clientId },
    orderBy: { version: "desc" },
    select: { content: true },
  });
  return row && row.content.trim() ? row.content : null;
}

export interface NewSkillVersion {
  clientId: string;
  content: string;
  source: SkillSource;
  note: string;
  /** Null for the Analyst. */
  actor: Actor | null;
  /** The version the writer started from (0 for none yet); a different current version is refused. */
  baseVersion?: number | null;
}

const staleSkill = () =>
  conflict("The skill file was changed by someone else since you opened it. Reload to see it.", {
    field: "baseVersion",
  });

/**
 * Makes the next version inside the caller's transaction and audits it; `created` is false when
 * `content` is what the current version already says. A concurrent writer who takes the same
 * version number makes the insert fail with P2002, which callers turn into the same refusal.
 */
export async function createSkillVersion(
  tx: DbTransaction,
  input: NewSkillVersion,
): Promise<{ skill: ClientSkillDto; created: boolean }> {
  const latest = await tx.clientSkill.findFirst({
    where: { clientId: input.clientId },
    orderBy: { version: "desc" },
    include: { createdBy: AUTHOR },
  });
  if (input.baseVersion != null && input.baseVersion !== (latest?.version ?? 0)) {
    throw staleSkill();
  }
  if (latest && latest.content === input.content) {
    return { skill: toSkillDto(latest), created: false };
  }
  const row = await tx.clientSkill.create({
    data: {
      clientId: input.clientId,
      version: (latest?.version ?? 0) + 1,
      content: input.content,
      source: input.source,
      note: input.note,
      createdById: input.actor?.id ?? null,
    },
    include: { createdBy: AUTHOR },
  });
  await recordAudit(tx, {
    actorId: input.actor?.id ?? null,
    ip: input.actor?.ip ?? null,
    action: AUDIT_ACTIONS.clientSkillWrite,
    entityType: AUDIT_ENTITY.clientSkill,
    entityId: row.id,
    data: {
      clientId: input.clientId,
      version: row.version,
      source: input.source,
      characters: input.content.length,
    },
  });
  return { skill: toSkillDto(row), created: true };
}

/** A transaction that turns a lost race for a version number into the stale-copy refusal. */
async function inTransaction<T>(db: DbClient, work: (tx: DbTransaction) => Promise<T>): Promise<T> {
  try {
    return await db.$transaction(work);
  } catch (error) {
    if (isPrismaError(error, "P2002")) throw staleSkill();
    throw error;
  }
}

export async function saveClientSkill(
  db: DbClient,
  clientId: string,
  body: SaveClientSkillRequest,
  actor: Actor,
): Promise<ClientSkillDto> {
  return inTransaction(db, async (tx) => {
    await requireEditableClient(tx, clientId);
    const { skill } = await createSkillVersion(tx, {
      clientId,
      content: body.content,
      source: "MANUAL",
      note: body.note,
      actor,
      baseVersion: body.baseVersion,
    });
    return skill;
  });
}

/** Makes an older version the current text again, as a new version; the old one stays in the history. */
export async function restoreClientSkill(
  db: DbClient,
  clientId: string,
  version: number,
  actor: Actor,
): Promise<ClientSkillDto> {
  return inTransaction(db, async (tx) => {
    await requireEditableClient(tx, clientId);
    const old = await tx.clientSkill.findUnique({
      where: { clientId_version: { clientId, version } },
      select: { content: true },
    });
    if (!old) throw notFound("Skill file version");
    const { skill } = await createSkillVersion(tx, {
      clientId,
      content: old.content,
      source: "MANUAL",
      note: `Restored version ${version}`,
      actor,
    });
    return skill;
  });
}

/**
 * After a weekly analysis: adds what the scores backed to the Analyst's section of the skill file,
 * as a new version. Never throws; a failure is logged and the analysis stands. Returns the new
 * version number, or null when nothing was added.
 */
export async function appendAnalystLearnings(
  deps: Pick<Deps, "prisma" | "logger">,
  clientId: string,
  week: AnalystWeek,
): Promise<number | null> {
  try {
    return await inTransaction(deps.prisma, async (tx) => {
      const latest = await tx.clientSkill.findFirst({
        where: { clientId },
        orderBy: { version: "desc" },
        select: { content: true, version: true },
      });
      const content = mergeAnalystWeek(latest?.content ?? "", week, SKILL_MAX_CHARS);
      if (content === null) return null;
      const { skill, created } = await createSkillVersion(tx, {
        clientId,
        content,
        source: "ANALYST",
        note: `Learnings from the week of ${week.weekOf}`,
        actor: null,
        baseVersion: latest?.version ?? 0,
      });
      return created ? skill.version : null;
    });
  } catch (error) {
    deps.logger.warn(
      { err: error, clientId },
      "could not add the Analyst's learnings to the skill file",
    );
    return null;
  }
}

/**
 * Gives an agent's input the client's skill file: `input.brand.skillFile`, when the input has a
 * brand and the client has a file. Anything else comes back untouched, so a prompt for a client
 * without a file is exactly what it was.
 */
export async function withClientSkill<I>(db: Db, input: I): Promise<I> {
  if (typeof input !== "object" || input === null || !("brand" in input)) return input;
  const brand: unknown = input.brand;
  if (typeof brand !== "object" || brand === null) return input;
  const clientId = (brand as { clientId?: unknown }).clientId;
  if (typeof clientId !== "string" || (brand as { skillFile?: unknown }).skillFile !== undefined) {
    return input;
  }
  const skillFile = await currentSkillContent(db, clientId);
  return skillFile === null ? input : { ...input, brand: { ...brand, skillFile } };
}
