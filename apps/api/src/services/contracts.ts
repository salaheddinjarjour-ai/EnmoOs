import type { ContractStatus, DbTransaction, Prisma } from "@enmo/db";
import {
  AUDIT_ACTIONS,
  Brief,
  ManagerPlanOutput,
  type AcceptContractRequest,
  type ContractDto,
  type ContractListQuery,
  type CreateContractRequest,
  type DeclineContractRequest,
  type PublicContract,
  type PublicContractResponse,
  type UpdateContractRequest,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { conflict, notFound, unprocessable } from "../lib/errors";
import { parseStored } from "../lib/stored";
import { sha256 } from "../lib/tokens";
import { dateFromIsoDate, isoDate } from "../orchestrator/context";
import { entityUpdated } from "../realtime/entity";
import type { ServiceUser } from "./actor";
import { AUDIT_ENTITY, recordAudit } from "./audit";
import { isPrismaError } from "./clients";
import {
  defaultContractTitle,
  nextContractNumber,
  renderContractBody,
  suggestedTerm,
  unfilledPlaceholders,
  type ContractTemplateInput,
} from "./contract-template";
import { activeClient } from "./results";
import { invalidShareLink, resolveShareLink, type ResolvedShareLink } from "./share-links";
import { ANYONE, withinScope, type Viewer } from "./client-access";

/*
 * Contracts, the team's side and the page a client opens (Phase 2, unit F; docs/PHASE_2_PLAN.md).
 * A draft is edited freely. Sending freezes the text: from then on every write below is an
 * updateMany guarded by the status it expects, so a send, a withdrawal or an acceptance that
 * races another can't leave the text changed under a client who has read it. Changing a sent
 * contract means withdrawing it to a draft (which ends its links), editing and sending again.
 * Accepting stores the typed name, the time, the address and the sha256 of the body the client
 * read, and nothing after that can change it: there is no edit, withdraw, void or delete for an
 * accepted contract. The link used goes in the audit row, which also records every send, view,
 * acceptance, decline, withdrawal and void.
 */

/** Audit actions of this unit that AUDIT_ACTIONS (Step A) does not name. */
const CONTRACT_AUDIT = {
  create: "contract.create",
  withdraw: "contract.withdraw",
  view: "contract.view",
} as const;

const CONTRACT_INCLUDE = {
  client: { select: { id: true, name: true } },
  campaign: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
} as const satisfies Prisma.ContractInclude;

type ContractRow = Prisma.ContractGetPayload<{ include: typeof CONTRACT_INCLUDE }>;

export function toContractDto(row: ContractRow): ContractDto {
  return {
    id: row.id,
    number: row.number,
    client: row.client,
    campaign: row.campaign,
    taskGraphId: row.taskGraphId,
    title: row.title,
    status: row.status,
    body: row.body,
    bodyHash: sha256(row.body),
    currency: row.currency,
    amountMinor: row.amountMinor,
    startsOn: row.startsOn ? isoDate(row.startsOn) : null,
    endsOn: row.endsOn ? isoDate(row.endsOn) : null,
    sentAt: row.sentAt?.toISOString() ?? null,
    acceptedAt: row.acceptedAt?.toISOString() ?? null,
    acceptedName: row.acceptedName,
    acceptedIp: row.acceptedIp,
    acceptedBodyHash: row.acceptedBodyHash,
    declinedAt: row.declinedAt?.toISOString() ?? null,
    declinedReason: row.declinedReason,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Why a contract in `status` can't be edited, in words for the person who tried. */
function frozenMessage(status: ContractStatus): string {
  switch (status) {
    case "DRAFT":
      return "This agreement is still a draft.";
    case "SENT":
      return "This agreement was sent and its text can't be edited. Withdraw it to make changes.";
    case "DECLINED":
      return "The client declined this agreement. Withdraw it to make changes.";
    case "ACCEPTED":
      return "This agreement was accepted and can't be changed.";
    case "VOID":
      return "This agreement is void and can't be changed.";
  }
}

async function contractRow(deps: Pick<Deps, "prisma">, id: string): Promise<ContractRow> {
  const row = await deps.prisma.contract.findUnique({ where: { id }, include: CONTRACT_INCLUDE });
  if (!row) throw notFound("Contract");
  return row;
}

async function changed(deps: Pick<Deps, "realtime">, row: ContractRow): Promise<ContractRow> {
  await entityUpdated(deps, "contract", {
    id: row.id,
    clientId: row.clientId,
    campaignId: row.campaignId,
  });
  return row;
}

/** Newest first. Contracts are records: an archived client's stay listed. */
export async function listContracts(
  deps: Pick<Deps, "prisma">,
  query: ContractListQuery,
  viewer: Viewer = ANYONE,
): Promise<ContractDto[]> {
  const rows = await deps.prisma.contract.findMany({
    where: withinScope(viewer, {
      ...(query.clientId ? { clientId: query.clientId } : {}),
      ...(query.campaignId ? { campaignId: query.campaignId } : {}),
      ...(query.status ? { status: query.status } : {}),
    } satisfies Prisma.ContractWhereInput),
    include: CONTRACT_INCLUDE,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 200,
  });
  return rows.map(toContractDto);
}

export async function getContract(deps: Pick<Deps, "prisma">, id: string): Promise<ContractDto> {
  return toContractDto(await contractRow(deps, id));
}

/* ─── drafting ──────────────────────────────────────────────────────────────────────────────── */

interface PlanSource {
  campaign: { id: string; name: string };
  taskGraphId: string;
  objective: string | null;
  window: { start: string; end: string } | null;
  deliverables: ContractTemplateInput["deliverables"];
}

/**
 * The campaign's latest approved plan, for a contract to be drafted from. A campaign that is
 * another client's gets the same "not found" as one that doesn't exist.
 */
async function planSource(
  deps: Pick<Deps, "prisma">,
  clientId: string,
  campaignId: string,
): Promise<PlanSource> {
  const campaign = await deps.prisma.campaign.findFirst({
    where: { id: campaignId, clientId },
    select: { id: true, name: true, brief: true },
  });
  if (!campaign) throw notFound("Campaign");
  const graph = await deps.prisma.taskGraph.findFirst({
    where: { campaignId, status: { in: ["APPROVED", "COMPLETED"] } },
    orderBy: { version: "desc" },
    select: { id: true, graph: true },
  });
  if (!graph) {
    throw unprocessable("Approve this campaign's plan first, then draft the contract from it.");
  }
  const plan = parseStored(ManagerPlanOutput, graph.graph, `TaskGraph ${graph.id}.graph`);
  const brief = campaign.brief
    ? parseStored(Brief, campaign.brief, `Campaign ${campaign.id}.brief`)
    : null;
  return {
    campaign: { id: campaign.id, name: campaign.name },
    taskGraphId: graph.id,
    objective: brief?.objective ?? null,
    window: brief?.window ?? null,
    deliverables: plan.posts.map(({ type, platforms, targetDate }) => ({
      type,
      platforms,
      targetDate,
    })),
  };
}

interface Terms {
  currency: string;
  amountMinor: number | null;
  startsOn: string | null;
  endsOn: string | null;
}

function templateInput(
  number: string,
  clientName: string,
  source: PlanSource | null,
  terms: Terms,
): ContractTemplateInput {
  return {
    number,
    clientName,
    campaignName: source?.campaign.name ?? null,
    objective: source?.objective ?? null,
    deliverables: source?.deliverables ?? [],
    ...terms,
  };
}

const NUMBER_ATTEMPTS = 5;

/**
 * POST /v1/contracts. A new draft numbered ENMO-<year>-<4 digits>, its text filled from the
 * template. Two people drafting at once may pick the same number: the unique index refuses the
 * second, which then takes the next one.
 */
export async function createContract(
  deps: Deps,
  user: ServiceUser,
  input: CreateContractRequest,
): Promise<ContractDto> {
  const client = await activeClient(deps, input.clientId);
  const source = input.campaignId ? await planSource(deps, client.id, input.campaignId) : null;
  const suggested = suggestedTerm(source?.window ?? null, source?.deliverables ?? []);
  const terms: Terms = {
    currency: input.currency,
    amountMinor: input.amountMinor,
    startsOn: input.startsOn === undefined ? suggested.startsOn : input.startsOn,
    endsOn: input.endsOn === undefined ? suggested.endsOn : input.endsOn,
  };
  const now = deps.clock.now();
  const year = now.getUTCFullYear();

  for (let attempt = 1; ; attempt += 1) {
    try {
      const row = await deps.prisma.$transaction(async (tx) => {
        const latest = await tx.contract.findFirst({
          where: { number: { startsWith: `ENMO-${year}-` } },
          orderBy: { number: "desc" },
          select: { number: true },
        });
        const number = nextContractNumber(year, latest?.number ?? null);
        const created = await tx.contract.create({
          data: {
            clientId: client.id,
            campaignId: source?.campaign.id ?? null,
            taskGraphId: source?.taskGraphId ?? null,
            number,
            title: input.title ?? defaultContractTitle(source?.campaign.name ?? null),
            body: renderContractBody(templateInput(number, client.name, source, terms)),
            currency: terms.currency,
            amountMinor: terms.amountMinor,
            startsOn: terms.startsOn ? dateFromIsoDate(terms.startsOn) : null,
            endsOn: terms.endsOn ? dateFromIsoDate(terms.endsOn) : null,
            createdById: user.id,
          },
          include: CONTRACT_INCLUDE,
        });
        await recordAudit(tx, {
          actorId: user.id,
          action: CONTRACT_AUDIT.create,
          entityType: AUDIT_ENTITY.contract,
          entityId: created.id,
          ip: user.ip,
          data: { number, clientId: client.id, campaignId: created.campaignId },
        });
        return created;
      });
      return toContractDto(await changed(deps, row));
    } catch (error) {
      if (!isPrismaError(error, "P2002")) throw error;
      if (attempt >= NUMBER_ATTEMPTS)
        throw conflict("Could not reserve a contract number. Try again.");
    }
  }
}

/** PATCH /v1/contracts/:id: the title, text, fee and term of a draft. */
export async function updateContract(
  deps: Deps,
  id: string,
  body: UpdateContractRequest,
): Promise<ContractDto> {
  const row = await contractRow(deps, id);
  if (row.status !== "DRAFT") throw conflict(frozenMessage(row.status));

  const startsOn = body.startsOn === undefined ? row.startsOn : nullableDate(body.startsOn);
  const endsOn = body.endsOn === undefined ? row.endsOn : nullableDate(body.endsOn);
  if (startsOn && endsOn && startsOn.getTime() > endsOn.getTime()) {
    throw unprocessable("The end date can't be before the start date");
  }

  // A send or a teammate's edit may have landed since the read: only a draft is ever rewritten.
  const result = await deps.prisma.contract.updateMany({
    where: { id, status: "DRAFT" },
    data: {
      ...(body.title === undefined ? {} : { title: body.title }),
      ...(body.body === undefined ? {} : { body: body.body }),
      ...(body.currency === undefined ? {} : { currency: body.currency }),
      ...(body.amountMinor === undefined ? {} : { amountMinor: body.amountMinor }),
      ...(body.startsOn === undefined ? {} : { startsOn }),
      ...(body.endsOn === undefined ? {} : { endsOn }),
    },
  });
  if (result.count === 0) throw conflict(frozenMessage((await contractRow(deps, id)).status));
  return toContractDto(await changed(deps, await contractRow(deps, id)));
}

const nullableDate = (value: string | null): Date | null =>
  value === null ? null : dateFromIsoDate(value);

/**
 * POST /v1/contracts/:id/refill. Writes the draft's text again from the template with its
 * current fee and term and the campaign's approved plan; anything typed into the text is lost.
 */
export async function refillContract(deps: Deps, id: string): Promise<ContractDto> {
  const row = await contractRow(deps, id);
  if (row.status !== "DRAFT") throw conflict(frozenMessage(row.status));
  const source = row.campaignId ? await planSource(deps, row.clientId, row.campaignId) : null;
  const body = renderContractBody(
    templateInput(row.number, row.client.name, source, {
      currency: row.currency,
      amountMinor: row.amountMinor,
      startsOn: row.startsOn ? isoDate(row.startsOn) : null,
      endsOn: row.endsOn ? isoDate(row.endsOn) : null,
    }),
  );
  const result = await deps.prisma.contract.updateMany({
    where: { id, status: "DRAFT" },
    data: { body, taskGraphId: source?.taskGraphId ?? null },
  });
  if (result.count === 0) throw conflict(frozenMessage((await contractRow(deps, id)).status));
  return toContractDto(await changed(deps, await contractRow(deps, id)));
}

/* ─── sending, withdrawing, voiding ─────────────────────────────────────────────────────────── */

/**
 * POST /v1/contracts/:id/send. Freezes the text; the link the client opens is made next, with
 * POST /share-links (kind CONTRACT). The audit row keeps the hash of the text that went out.
 */
export async function sendContract(
  deps: Deps,
  user: ServiceUser,
  id: string,
): Promise<ContractDto> {
  const row = await contractRow(deps, id);
  if (row.status !== "DRAFT") throw conflict(frozenMessage(row.status));
  await activeClient(deps, row.clientId);
  const unfilled = unfilledPlaceholders(row.body);
  if (unfilled.length > 0) {
    throw unprocessable(`Write the parts still marked ${unfilled.join(", ")} before sending.`);
  }

  const now = deps.clock.now();
  const updated = await deps.prisma.$transaction(async (tx) => {
    // Only this exact text, still a draft, is sent.
    const result = await tx.contract.updateMany({
      where: { id, status: "DRAFT", body: row.body },
      data: { status: "SENT", sentAt: now },
    });
    if (result.count === 0) throw conflict("This agreement changed while it was being sent.");
    await recordAudit(tx, {
      actorId: user.id,
      action: AUDIT_ACTIONS.contractSend,
      entityType: AUDIT_ENTITY.contract,
      entityId: id,
      ip: user.ip,
      data: { number: row.number, clientId: row.clientId, bodyHash: sha256(row.body) },
    });
    return tx.contract.findUniqueOrThrow({ where: { id }, include: CONTRACT_INCLUDE });
  });
  return toContractDto(await changed(deps, updated));
}

/** Ends every link still open to a contract, so a text the client may have read stops being served. */
function revokeLinks(tx: DbTransaction, contractId: string, now: Date) {
  return tx.shareLink.updateMany({
    where: { contractId, revokedAt: null },
    data: { revokedAt: now },
  });
}

/**
 * POST /v1/contracts/:id/withdraw. A sent (or declined) contract goes back to a draft so it can
 * be edited and sent again as a new version; its links end. An accepted one never goes back.
 */
export async function withdrawContract(
  deps: Deps,
  user: ServiceUser,
  id: string,
): Promise<ContractDto> {
  const row = await contractRow(deps, id);
  if (row.status !== "SENT" && row.status !== "DECLINED") {
    throw conflict(
      row.status === "DRAFT" ? "This agreement hasn't been sent." : frozenMessage(row.status),
    );
  }
  const now = deps.clock.now();
  const updated = await deps.prisma.$transaction(async (tx) => {
    const result = await tx.contract.updateMany({
      where: { id, status: { in: ["SENT", "DECLINED"] } },
      data: { status: "DRAFT", sentAt: null, declinedAt: null, declinedReason: null },
    });
    if (result.count === 0) {
      throw conflict(
        frozenMessage((await tx.contract.findUniqueOrThrow({ where: { id } })).status),
      );
    }
    const links = await revokeLinks(tx, id, now);
    await recordAudit(tx, {
      actorId: user.id,
      action: CONTRACT_AUDIT.withdraw,
      entityType: AUDIT_ENTITY.contract,
      entityId: id,
      ip: user.ip,
      data: {
        number: row.number,
        from: row.status,
        revokedLinks: links.count,
        ...(row.declinedReason === null ? {} : { declinedReason: row.declinedReason }),
      },
    });
    return tx.contract.findUniqueOrThrow({ where: { id }, include: CONTRACT_INCLUDE });
  });
  return toContractDto(await changed(deps, updated));
}

/** POST /v1/contracts/:id/void. Ends a draft, sent or declined contract for good; its links end. */
export async function voidContract(
  deps: Deps,
  user: ServiceUser,
  id: string,
): Promise<ContractDto> {
  const row = await contractRow(deps, id);
  if (row.status === "ACCEPTED" || row.status === "VOID") throw conflict(frozenMessage(row.status));
  const now = deps.clock.now();
  const updated = await deps.prisma.$transaction(async (tx) => {
    const result = await tx.contract.updateMany({
      where: { id, status: { in: ["DRAFT", "SENT", "DECLINED"] } },
      data: { status: "VOID" },
    });
    if (result.count === 0) {
      throw conflict(
        frozenMessage((await tx.contract.findUniqueOrThrow({ where: { id } })).status),
      );
    }
    const links = await revokeLinks(tx, id, now);
    await recordAudit(tx, {
      actorId: user.id,
      action: AUDIT_ACTIONS.contractVoid,
      entityType: AUDIT_ENTITY.contract,
      entityId: id,
      ip: user.ip,
      data: { number: row.number, from: row.status, revokedLinks: links.count },
    });
    return tx.contract.findUniqueOrThrow({ where: { id }, include: CONTRACT_INCLUDE });
  });
  return toContractDto(await changed(deps, updated));
}

/* ─── the client's page ─────────────────────────────────────────────────────────────────────── */

const PUBLIC_SELECT = {
  id: true,
  clientId: true,
  campaignId: true,
  number: true,
  title: true,
  status: true,
  body: true,
  sentAt: true,
  acceptedAt: true,
  acceptedName: true,
  declinedAt: true,
  declinedReason: true,
} as const satisfies Prisma.ContractSelect;

type PublicRow = Prisma.ContractGetPayload<{ select: typeof PUBLIC_SELECT }>;

type PublicDeps = Pick<Deps, "prisma" | "clock" | "realtime">;

/** Only what a client may see: the text, its number and title, and what became of it. */
function toPublicContract(row: PublicRow): PublicContract {
  if (row.status !== "SENT" && row.status !== "ACCEPTED" && row.status !== "DECLINED") {
    throw invalidShareLink();
  }
  return {
    number: row.number,
    title: row.title,
    status: row.status,
    body: row.body,
    version: sha256(row.body),
    sentAt: row.sentAt?.toISOString() ?? null,
    acceptedAt: row.acceptedAt?.toISOString() ?? null,
    acceptedName: row.acceptedName,
    declinedAt: row.declinedAt?.toISOString() ?? null,
    declinedReason: row.declinedReason,
  };
}

/**
 * The contract behind a link of kind CONTRACT. A draft or void one, and a link made for another
 * client's contract, get the same "no longer valid" answer as a revoked link.
 */
async function publicContract(
  deps: PublicDeps,
  token: string,
  countOpen: boolean,
): Promise<{ link: ResolvedShareLink; row: PublicRow }> {
  const link = await resolveShareLink(deps, token, "CONTRACT", { countOpen });
  const row = link.contractId
    ? await deps.prisma.contract.findUnique({
        where: { id: link.contractId },
        select: PUBLIC_SELECT,
      })
    : null;
  if (!row || row.clientId !== link.clientId) throw invalidShareLink();
  toPublicContract(row);
  return { link, row };
}

async function publicResponse(
  deps: PublicDeps,
  link: ResolvedShareLink,
  id: string,
): Promise<PublicContractResponse> {
  const row = await deps.prisma.contract.findUniqueOrThrow({
    where: { id },
    select: PUBLIC_SELECT,
  });
  return { header: link.header, contract: toPublicContract(row) };
}

/**
 * GET /public/contract/:token. Each time a client opens the page is audited, with their address:
 * an opening is once per half hour per link (OPEN_COUNT_WINDOW_MS), so a tab that is focused again
 * doesn't fill the contract's trail with views.
 */
export async function getPublicContract(
  deps: PublicDeps,
  token: string,
  ip: string | null,
): Promise<PublicContractResponse> {
  const { link, row } = await publicContract(deps, token, true);
  if (link.opened) {
    await recordAudit(deps.prisma, {
      actorId: null,
      action: CONTRACT_AUDIT.view,
      entityType: AUDIT_ENTITY.contract,
      entityId: row.id,
      ip,
      data: { linkId: link.id, number: row.number, status: row.status },
    });
  }
  return { header: link.header, contract: toPublicContract(row) };
}

const CHANGED_SINCE_OPENED =
  "This agreement changed after you opened it. Reload the page and read the current text.";

/**
 * POST /public/contract/:token/accept. The acceptance is about the text the page showed: the
 * `version` sent back must be the hash of the body as it is now, and the write only lands while the
 * contract is still SENT with that very body, so a second acceptance, a decline, a withdrawal or an
 * edit in between can't be overwritten. The hash stored is the one the client's page carried.
 */
export async function acceptPublicContract(
  deps: PublicDeps,
  token: string,
  body: AcceptContractRequest,
  ip: string | null,
): Promise<PublicContractResponse> {
  const { link, row } = await publicContract(deps, token, false);
  if (row.status === "ACCEPTED") throw conflict("This agreement was already accepted.");
  if (row.status === "DECLINED") {
    throw conflict("You declined this agreement. Ask the team to send it again.");
  }
  const bodyHash = sha256(row.body);
  if (body.version !== bodyHash) throw conflict(CHANGED_SINCE_OPENED);

  const now = deps.clock.now();
  await deps.prisma.$transaction(async (tx) => {
    const result = await tx.contract.updateMany({
      where: { id: row.id, status: "SENT", body: row.body },
      data: {
        status: "ACCEPTED",
        acceptedAt: now,
        acceptedName: body.name,
        acceptedIp: ip,
        acceptedBodyHash: bodyHash,
      },
    });
    if (result.count === 0) throw conflict(CHANGED_SINCE_OPENED);
    await recordAudit(tx, {
      actorId: null,
      action: AUDIT_ACTIONS.contractAccept,
      entityType: AUDIT_ENTITY.contract,
      entityId: row.id,
      ip,
      data: { linkId: link.id, number: row.number, name: body.name, bodyHash },
    });
  });
  await entityUpdated(deps, "contract", {
    id: row.id,
    clientId: row.clientId,
    campaignId: row.campaignId,
  });
  return publicResponse(deps, link, row.id);
}

/** POST /public/contract/:token/decline. The reason is kept word for word. */
export async function declinePublicContract(
  deps: PublicDeps,
  token: string,
  body: DeclineContractRequest,
  ip: string | null,
): Promise<PublicContractResponse> {
  const { link, row } = await publicContract(deps, token, false);
  if (row.status === "ACCEPTED") {
    throw conflict("This agreement was already accepted and can't be declined.");
  }
  if (row.status === "DECLINED") throw conflict("You already declined this agreement.");
  if (body.version !== undefined && body.version !== sha256(row.body)) {
    throw conflict(CHANGED_SINCE_OPENED);
  }

  const now = deps.clock.now();
  await deps.prisma.$transaction(async (tx) => {
    const result = await tx.contract.updateMany({
      where: { id: row.id, status: "SENT", body: row.body },
      data: { status: "DECLINED", declinedAt: now, declinedReason: body.reason },
    });
    if (result.count === 0) throw conflict(CHANGED_SINCE_OPENED);
    await recordAudit(tx, {
      actorId: null,
      action: AUDIT_ACTIONS.contractDecline,
      entityType: AUDIT_ENTITY.contract,
      entityId: row.id,
      ip,
      data: { linkId: link.id, number: row.number, reason: body.reason },
    });
  });
  await entityUpdated(deps, "contract", {
    id: row.id,
    clientId: row.clientId,
    campaignId: row.campaignId,
  });
  return publicResponse(deps, link, row.id);
}
