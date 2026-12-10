import { Prisma, type Client, type DbClient, type DbTransaction } from "@enmo/db";
import {
  ApprovalChain,
  AUDIT_ACTIONS,
  chainShortfalls,
  ClientDiscovery,
  CLIENT_SLUG_MAX_LENGTH,
  describeShortfall,
  type ClientDto,
  type UpdateClientResponse,
  slugify,
  VisualStyleTokens,
  type ClientListItem,
  type ClientListQuery,
  type CreateClientRequest,
  type KnownAuditAction,
  type UpdateApprovalChainRequest,
  type UpdateClientRequest,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { badRequest, conflict, notFound, unprocessable } from "../lib/errors";
import { parseStored } from "../lib/stored";
import { lockReopenableRounds } from "../orchestrator/approval-round";
import { EventBatch } from "../orchestrator/events";
import { lockPost } from "../orchestrator/locks";
import { jsonOrDbNull } from "../orchestrator/messages";
import { cancelScheduledWhere, NOT_YET_OUT } from "../orchestrator/publishing";
import { holdForClientIn } from "../publishing/client-hold";
import { recordAudit } from "./audit";
import { clientGateOf } from "./client-gate";
import { ANYONE, withinScope, type Viewer } from "./client-access";

/*
 * Clients (DESIGN §B "Clients", §E routes). Request bodies arrive already validated by the shared
 * schemas; this module adds what needs the database (unique slugs, an approval chain the current
 * team can complete, archive state) and writes an AuditLog row in the same transaction as each
 * change.
 */

/** Who is making a change, for AuditLog rows. */
export interface Actor {
  id: string;
  ip: string | null;
}

type Db = DbClient | DbTransaction;

/** AuditLog.entityType values, named after the Prisma models like services/audit.ts does. */
export const AUDITED_ENTITY = { client: "Client", socialAccount: "SocialAccount" } as const;
type AuditedEntity = (typeof AUDITED_ENTITY)[keyof typeof AUDITED_ENTITY];

export function auditChange(
  db: Db,
  actor: Actor,
  action: KnownAuditAction,
  entity: { type: AuditedEntity; id: string },
  data?: Prisma.InputJsonObject,
) {
  return recordAudit(db, {
    actorId: actor.id,
    ip: actor.ip,
    action,
    entityType: entity.type,
    entityId: entity.id,
    data,
  });
}

export function isPrismaError(error: unknown, code: "P2002" | "P2025"): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;
}

// ── DTOs ────────────────────────────────────────────────────────────────────

export function toClientDto(row: Client): ClientDto {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    timezone: row.timezone,
    brandVoice: row.brandVoice,
    visualStyle: parseStored(VisualStyleTokens, row.visualStyle, `Client ${row.id}.visualStyle`),
    bannedWords: row.bannedWords,
    approvalChain: parseStored(ApprovalChain, row.approvalChain, `Client ${row.id}.approvalChain`),
    enabledPlatforms: row.enabledPlatforms,
    discovery: storedDiscovery(row),
    website: row.website,
    logoUrl: row.logoUrl,
    requireClientApproval: row.requireClientApproval,
    scheduleApproval: row.scheduleApproval,
    createdById: row.createdById,
    inSetup: row.inSetup,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** The client's discovery answers, or null before any were imported. */
export function storedDiscovery(row: Pick<Client, "id" | "discovery">): ClientDiscovery | null {
  return row.discovery === null
    ? null
    : parseStored(ClientDiscovery, row.discovery, `Client ${row.id}.discovery`);
}

// ── Pure helpers ────────────────────────────────────────────────────────────

/**
 * Canonical banned-word list: NFKC (so full-width and ligature spellings match what the
 * banned-word matcher sees), trimmed, inner whitespace collapsed, empties dropped, and
 * de-duplicated case-insensitively keeping the first spelling.
 */
export function normalizeBannedWords(words: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of words) {
    const word = raw.normalize("NFKC").replace(/\s+/gu, " ").trim();
    const key = word.toLocaleLowerCase();
    if (word === "" || seen.has(key)) continue;
    seen.add(key);
    result.push(word);
  }
  return result;
}

/** Suffixes up to "-99999" keep every candidate within the prefix firstFreeSlug() queries. */
const MAX_SLUG_SUFFIX_LENGTH = 6;
const MAX_SLUG_ATTEMPTS = 5;

/** `base` for n = 1, otherwise `base-n`, truncated so the result stays a valid Slug. */
export function slugCandidate(base: string, n: number): string {
  if (n <= 1) return base;
  const suffix = `-${n}`;
  const stem = base.slice(0, CLIENT_SLUG_MAX_LENGTH - suffix.length).replace(/-+$/, "");
  return `${stem}${suffix}`;
}

// ── Queries ─────────────────────────────────────────────────────────────────

export async function listClients(
  db: DbClient,
  query: ClientListQuery,
  viewer: Viewer = ANYONE,
): Promise<ClientListItem[]> {
  const rows = await db.client.findMany({
    where: withinScope(viewer, query.includeArchived ? {} : { archivedAt: null }, "id"),
    orderBy: [{ archivedAt: { sort: "asc", nulls: "first" } }, { name: "asc" }, { id: "asc" }],
    include: {
      _count: {
        select: {
          socialAccounts: true,
          campaigns: true,
          posts: true,
          // What the Lab lists by default (services/assets listAssets, services/uploads listUploads).
          assets: { where: { role: "SHOT", isCurrent: true } },
          uploads: { where: { archivedAt: null } },
        },
      },
    },
  });
  return rows.map(({ _count: { assets, ...counts }, ...row }) => ({
    ...toClientDto(row),
    counts: { ...counts, takes: assets },
  }));
}

export async function getClient(db: DbClient, id: string): Promise<ClientDto> {
  const row = await db.client.findUnique({ where: { id } });
  if (!row) throw notFound("Client");
  return toClientDto(row);
}

/** 404 for an unknown client, 409 for an archived one (archived clients are read-only). */
export async function requireEditableClient(db: Db, id: string): Promise<void> {
  const row = await db.client.findUnique({ where: { id }, select: { archivedAt: true } });
  if (!row) throw notFound("Client");
  if (row.archivedAt) throw clientArchived();
}

// ── Mutations ───────────────────────────────────────────────────────────────

export async function createClient(
  db: DbClient,
  input: CreateClientRequest,
  actor: Actor,
): Promise<ClientDto> {
  await assertChainCompletable(db, input.approvalChain);
  const { slug: requestedSlug, bannedWords, discovery, guidedSetup, ...fields } = input;

  // A concurrent create can take the slug between the lookup and the insert; look again.
  for (let attempt = 1; ; attempt++) {
    const slug = requestedSlug ?? (await firstFreeSlug(db, slugify(input.name)));
    try {
      return await db.$transaction(async (tx) => {
        const row = await tx.client.create({
          data: {
            ...fields,
            slug,
            bannedWords: normalizeBannedWords(bannedWords),
            discovery: jsonOrDbNull(discovery),
            createdById: actor.id,
            inSetup: guidedSetup,
            // A project someone starts is theirs, also once they are limited to their own.
            members: { create: { userId: actor.id } },
          },
        });
        await auditChange(tx, actor, AUDIT_ACTIONS.clientCreate, clientEntity(row.id), {
          name: row.name,
          slug: row.slug,
        });
        return toClientDto(row);
      });
    } catch (error) {
      if (!isPrismaError(error, "P2002")) throw error;
      if (requestedSlug !== undefined) throw slugTaken(requestedSlug);
      if (attempt >= MAX_SLUG_ATTEMPTS) throw conflict("Could not reserve a unique slug; retry");
    }
  }
}

/**
 * A logo address this client may keep: a file in its own `assets` folder of our Storage (what the
 * brand kit's copy makes). Anything else would hotlink a third-party host on the team's screens and
 * on the client's public pages, or point at another client's or a private file.
 */
export function isOwnLogoUrl(
  storage: Pick<Deps["storage"], "publicUrl">,
  clientId: string,
  url: string,
) {
  const sample = storage.publicUrl(`clients/${clientId}/assets/x`);
  const folder = sample.slice(0, sample.length - 1);
  return url.startsWith(folder) && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(url.slice(folder.length));
}

/** PATCH semantics: only the fields present change; `visualStyle` replaces the stored tokens. */
/**
 * Switching the client's own approval on holds what is already scheduled: every post of the client
 * with a job still waiting for its slot whose newest client answer doesn't approve what it shows
 * is taken off the schedule (publishing/client-hold.ts) and waits for the client. Returns how many.
 *
 * One small transaction per post, run after the switch itself has committed: a client with a month
 * of scheduled posts would otherwise hold them all in one transaction long enough to hit Prisma's
 * timeout, and then the requirement could not be switched on at all. A post that fails is logged
 * and left as it is; it does not undo the switch or the posts already held, and the claim-time
 * guard (publish-service `claim`) still stops it when its slot comes.
 */
async function holdScheduledPosts(
  deps: Pick<Deps, "prisma" | "realtime" | "clock" | "logger">,
  clientId: string,
): Promise<number> {
  const posts = await deps.prisma.post.findMany({
    where: { clientId, variants: { some: { publishJob: NOT_YET_OUT } } },
    select: { id: true },
    // A stable order, so two of these can't deadlock.
    orderBy: { id: "asc" },
  });
  let held = 0;
  for (const { id } of posts) {
    const events = new EventBatch();
    try {
      const wasHeld = await deps.prisma.$transaction(async (tx) => {
        await lockReopenableRounds(tx, id);
        await lockPost(tx, id);
        const waiting = await tx.publishJob.count({
          where: { variant: { postId: id }, ...NOT_YET_OUT },
        });
        if (waiting === 0 || !(await clientGateOf(tx, id)).owed) return false;
        await holdForClientIn(tx, events, id, deps.clock.now(), "switch");
        return true;
      });
      if (wasHeld) held += 1;
    } catch (error) {
      deps.logger.error(
        { err: error, postId: id, clientId },
        "could not hold a scheduled post for the client's approval; the publish guard still stops it",
      );
      continue;
    }
    await events.publish(deps).catch((error: unknown) => {
      deps.logger.warn({ err: error, postId: id, clientId }, "could not announce a held post");
    });
  }
  return held;
}

/**
 * PATCH /clients/:id. Turning requireClientApproval on also holds the posts already scheduled that
 * the client hasn't approved; `heldPosts` in the response says how many. The change and its audit
 * row commit first, the holds follow one post at a time, and a second audit row
 * (client.posts_held) then records the count: the audit log is append-only at the database, so
 * the first row is not completed afterwards.
 */
export async function updateClient(
  deps: Pick<Deps, "prisma" | "realtime" | "clock" | "logger" | "storage">,
  id: string,
  patch: UpdateClientRequest,
  actor: Actor,
): Promise<UpdateClientResponse> {
  if (typeof patch.logoUrl === "string" && !isOwnLogoUrl(deps.storage, id, patch.logoUrl)) {
    throw badRequest(
      "A logo can't be set from an address. Use the brand kit's logo: it copies the picture into our storage.",
      { field: "logoUrl" },
    );
  }
  const { bannedWords, discovery, ...fields } = patch;
  const data: Prisma.ClientUpdateInput = {
    ...fields,
    ...(bannedWords && { bannedWords: normalizeBannedWords(bannedWords) }),
    ...(discovery !== undefined && { discovery: jsonOrDbNull(discovery) }),
  };
  const changed = Object.entries(patch)
    .filter(([, value]) => value !== undefined)
    .map(([field]) => field);
  let saved: { client: ClientDto };
  try {
    saved = await deps.prisma.$transaction(async (tx) => {
      await requireEditableClient(tx, id);
      const row = await updateUnarchived(tx, id, data);
      await auditChange(tx, actor, AUDIT_ACTIONS.clientUpdate, clientEntity(id), {
        fields: changed,
      });
      return { client: toClientDto(row) };
    });
  } catch (error) {
    if (patch.slug !== undefined && isPrismaError(error, "P2002")) throw slugTaken(patch.slug);
    throw error;
  }
  if (patch.requireClientApproval !== true) return saved.client;

  const heldPosts = await holdScheduledPosts(deps, id);
  await auditChange(deps.prisma, actor, AUDIT_ACTIONS.clientPostsHeld, clientEntity(id), {
    heldPosts,
  }).catch((error: unknown) => {
    deps.logger.error({ err: error, clientId: id }, "could not record the held count in the audit");
  });
  return { ...saved.client, heldPosts };
}

export async function replaceApprovalChain(
  db: DbClient,
  id: string,
  chain: UpdateApprovalChainRequest,
  actor: Actor,
): Promise<ClientDto> {
  return db.$transaction(async (tx) => {
    await requireEditableClient(tx, id);
    await assertChainCompletable(tx, chain);
    const row = await updateUnarchived(tx, id, { approvalChain: chain });
    await auditChange(tx, actor, AUDIT_ACTIONS.clientApprovalChain, clientEntity(id), chain);
    return toClientDto(row);
  });
}

/**
 * Archives the client: nothing of it publishes any more, so every PublishJob of its posts still
 * waiting for its slot is cancelled (a SCHEDULED post is APPROVED again) and publish.updated sent
 * once it commits; the publish guard refuses anything this races. Idempotent: archiving an
 * archived client returns it unchanged and writes no audit row.
 */
export async function archiveClient(
  deps: Pick<Deps, "prisma" | "realtime">,
  id: string,
  actor: Actor,
  now: Date,
): Promise<ClientDto> {
  const events = new EventBatch();
  const client = await deps.prisma.$transaction(async (tx) => {
    const { count } = await tx.client.updateMany({
      where: { id, archivedAt: null },
      data: { archivedAt: now },
    });
    const row = await tx.client.findUnique({ where: { id } });
    if (!row) throw notFound("Client");
    if (count > 0) {
      await cancelScheduledWhere(tx, events, { clientId: id }, "clientArchived");
      // Its design workspace closes for everyone; un-archiving doesn't reopen old sessions.
      await tx.designSession.updateMany({
        where: { workspace: { clientId: id }, revokedAt: null },
        data: { revokedAt: now },
      });
      await auditChange(tx, actor, AUDIT_ACTIONS.clientArchive, clientEntity(id));
    }
    return toClientDto(row);
  });
  await events.publish(deps);
  return client;
}

// ── Internals ───────────────────────────────────────────────────────────────

export const clientEntity = (id: string) => ({ type: AUDITED_ENTITY.client, id });

const clientArchived = () => conflict("This client is archived and can no longer be changed");

const slugTaken = (slug: string) =>
  conflict(`The slug "${slug}" is already used by another client`, { field: "slug" });

/** Guards against an archive landing between requireEditableClient() and the write. */
async function updateUnarchived(
  tx: DbTransaction,
  id: string,
  data: Prisma.ClientUpdateInput,
): Promise<Client> {
  try {
    return await tx.client.update({ where: { id, archivedAt: null }, data });
  } catch (error) {
    if (isPrismaError(error, "P2025")) throw clientArchived();
    throw error;
  }
}

async function firstFreeSlug(db: Db, base: string): Promise<string> {
  // Every candidate up to the longest suffix starts with this prefix, so one query sees them all.
  const sharedPrefix = base.slice(0, CLIENT_SLUG_MAX_LENGTH - MAX_SLUG_SUFFIX_LENGTH);
  const rows = await db.client.findMany({
    where: { slug: { startsWith: sharedPrefix } },
    select: { slug: true },
  });
  const taken = new Set(rows.map((row) => row.slug));
  for (let n = 1; ; n++) {
    const candidate = slugCandidate(base, n);
    if (!taken.has(candidate)) return candidate;
  }
}

/**
 * The schema has checked the chain's shape; against the current team, named approvers must be
 * real, active users and every step needs at least minApprovals active teammates who may decide
 * it. A step short of that could never complete (nobody decides a step twice), so every post for
 * the client would wait at it with nothing to publish.
 */
async function assertChainCompletable(db: Db, chain: ApprovalChain): Promise<void> {
  const named = [...new Set(chain.steps.flatMap((step) => step.approverUserIds))];
  const roles = [...new Set(chain.steps.flatMap((step) => step.approverRoles))];
  const team = await db.user.findMany({
    where: { isActive: true, OR: [{ id: { in: named } }, { role: { in: roles } }] },
    select: { id: true, role: true, isActive: true },
  });

  const activeIds = new Set(team.map((user) => user.id));
  const invalid = named.filter((id) => !activeIds.has(id));
  if (invalid.length > 0) {
    throw unprocessable("Approval chain names users who don't exist or are deactivated", {
      userIds: invalid,
    });
  }

  const shortfalls = chainShortfalls(chain, team);
  const [first] = shortfalls;
  if (first) {
    throw unprocessable(
      `Approval step ${first.step + 1} ("${first.name}") ${describeShortfall(first)}`,
      { steps: shortfalls },
    );
  }
}
