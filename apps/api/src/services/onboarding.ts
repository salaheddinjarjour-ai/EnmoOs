import { randomBytes } from "node:crypto";
import type { Readable } from "node:stream";
import { Prisma, type Client, type DbClient, type DbTransaction } from "@enmo/db";
import { assetStorageKey, openFootage } from "@enmo/providers";
import {
  AUDIT_ACTIONS,
  ClientDiscovery,
  DISCOVERY_LIMITS,
  ONBOARDING_LIST_MAX,
  OnboardingApplied,
  OnboardingFields,
  OnboardingQuestionDto,
  OnboardingSourceEntry,
  VisualStyleTokens,
  type AcceptOnboardingRequest,
  type AnswerOnboardingRequest,
  type OnboardingProposalDto,
  type OnboardingTrigger,
} from "@enmo/shared";
import { z } from "zod";
import type { Deps } from "../deps";
import { JOB, jobIds } from "../jobs/queues";
import { conflict, notFound, unprocessable } from "../lib/errors";
import { parseStored } from "../lib/stored";
import { entityUpdated } from "../realtime/entity";
import { AUDIT_ENTITY, recordAudit } from "./audit";
import { assertMayShapeProfile, lockClient, type SetupUser } from "./client-setup";
import { createSkillVersion, currentSkillContent } from "./client-skill";
import {
  auditChange,
  AUDITED_ENTITY,
  isPrismaError,
  normalizeBannedWords,
  requireEditableClient,
  storedDiscovery,
  type Actor,
} from "./clients";
import {
  answersAsDiscovery,
  applyAnswers,
  fieldLabel,
  stillAsWritten,
  type ClientProfileNow,
  type LastAccepted,
  type LockKey,
} from "./onboarding-model";

/*
 * Onboarding proposals (roadmap item 2). A run is queued when a client is created, when a
 * document or picture lands on its shelf, when a transcript lands while the client is still being
 * onboarded, or when a person asks; the onboarding.run job reads the material and the Manager
 * proposes the profile. Nothing in a proposal changes the client. A person answers its questions
 * (the answers fill the fields at once), accepts the parts they choose with their own edits, or
 * sets it aside; a field a person set by hand is listed as kept and refused here.
 */

/** A run that has not finished after this long is taken to be stuck, so a new one may start. */
export const ONBOARDING_STALE_MS = 15 * 60 * 1000;

/** How long a run waits before it starts, so files landing together are read in one go. */
export const ONBOARDING_DELAY_MS: Readonly<Record<OnboardingTrigger, number>> = {
  create: 8_000,
  upload: 5_000,
  transcript: 2_000,
  manual: 0,
  answers: 0,
};

/** The most of a logo that is copied into the client's assets. */
export const ONBOARDING_LOGO_MAX_BYTES = 2 * 1024 * 1024;

const AUTHORS = {
  createdBy: { select: { id: true, name: true } },
  acceptedBy: { select: { id: true, name: true } },
} as const;

type ProposalRow = Prisma.OnboardingProposalGetPayload<{ include: typeof AUTHORS }>;
type Db = DbClient | DbTransaction;

const Sources = z.array(OnboardingSourceEntry);
const Questions = z.array(OnboardingQuestionDto);

/** A value for a Json column (Prisma wants the input type, the DTOs are plain data). */
const toJson = (value: unknown) => value as Prisma.InputJsonValue;

export function toOnboardingDto(row: ProposalRow): OnboardingProposalDto {
  return {
    id: row.id,
    clientId: row.clientId,
    status: row.status,
    trigger: row.trigger as OnboardingTrigger,
    sources: parseStored(Sources, row.sources, `OnboardingProposal ${row.id}.sources`),
    fields:
      row.fields === null
        ? null
        : parseStored(OnboardingFields, row.fields, `OnboardingProposal ${row.id}.fields`),
    questions: parseStored(Questions, row.questions, `OnboardingProposal ${row.id}.questions`),
    error: row.error,
    createdBy: row.createdBy,
    acceptedBy: row.acceptedBy,
    acceptedAt: row.acceptedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** The client as the proposal logic reads it. */
export function profileNowOf(client: Client, skillFile: string | null): ClientProfileNow {
  return {
    name: client.name,
    brandVoice: client.brandVoice,
    bannedWords: client.bannedWords,
    visualStyle: parseStored(
      VisualStyleTokens,
      client.visualStyle,
      `Client ${client.id}.visualStyle`,
    ),
    enabledPlatforms: client.enabledPlatforms,
    logoUrl: client.logoUrl,
    skillFile,
  };
}

/** The last accepted proposal of the client, for the locks; null before the first. */
export async function lastAcceptedOf(db: Db, clientId: string): Promise<LastAccepted | null> {
  const row = await db.onboardingProposal.findFirst({
    where: { clientId, status: "ACCEPTED", applied: { not: Prisma.DbNull } },
    orderBy: [{ acceptedAt: "desc" }, { id: "desc" }],
    include: { acceptedBy: { select: { name: true } } },
  });
  if (!row || row.applied === null || row.acceptedAt === null) return null;
  return {
    applied: parseStored(OnboardingApplied, row.applied, `OnboardingProposal ${row.id}.applied`),
    acceptedAt: row.acceptedAt,
    acceptedBy: row.acceptedBy?.name ?? null,
  };
}

export async function listOnboarding(
  db: DbClient,
  clientId: string,
): Promise<OnboardingProposalDto[]> {
  const client = await db.client.findUnique({ where: { id: clientId }, select: { id: true } });
  if (!client) throw notFound("Client");
  const rows = await db.onboardingProposal.findMany({
    where: { clientId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: ONBOARDING_LIST_MAX,
    include: AUTHORS,
  });
  // The last accepted proposal says where the profile came from. It is listed however many
  // readings came after it, so "accepted" never turns into "nothing accepted" by scrolling off.
  if (!rows.some((row) => row.status === "ACCEPTED")) {
    const accepted = await db.onboardingProposal.findFirst({
      where: { clientId, status: "ACCEPTED" },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      include: AUTHORS,
    });
    if (accepted) rows.push(accepted);
  }
  return rows.map(toOnboardingDto);
}

/**
 * The first thing every write to a proposal does, inside its transaction. With `user` (a request)
 * the client's row is locked and the person must be allowed to shape this client's profile now,
 * so a project opened a moment ago ends its creator's say even for a request already on its way.
 * Without one (a job, a script) the client only has to exist and not be archived.
 */
async function requireShapeableClient(
  tx: DbTransaction,
  clientId: string,
  user: SetupUser | undefined,
): Promise<void> {
  if (!user) {
    await requireEditableClient(tx, clientId);
    return;
  }
  await lockClient(tx, clientId);
  await assertMayShapeProfile(tx, user, clientId);
}

/**
 * Queues a run for the client. A run already waiting (QUEUED) takes the new material with it when
 * it starts, so nothing more is queued; a person asking while one runs is told so (409). The job
 * carries the proposal's id and starts after the trigger's delay.
 */
export async function queueOnboardingRun(
  deps: Deps,
  clientId: string,
  trigger: OnboardingTrigger,
  options: { actor?: Actor | null } = {},
): Promise<OnboardingProposalDto> {
  const now = deps.clock.now();
  const since = new Date(now.getTime() - ONBOARDING_STALE_MS);
  const created = await deps.prisma.$transaction(async (tx) => {
    await requireEditableClient(tx, clientId);
    const pending = await tx.onboardingProposal.findFirst({
      where: { clientId, status: "QUEUED", createdAt: { gt: since } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      include: AUTHORS,
    });
    if (pending) return { row: pending, fresh: false };
    if (trigger === "manual") {
      const running = await tx.onboardingProposal.findFirst({
        where: { clientId, status: "RUNNING", createdAt: { gt: since } },
        select: { id: true },
      });
      if (running) throw conflict("The client's material is being read right now");
    }
    const row = await tx.onboardingProposal.create({
      data: { clientId, trigger, createdById: options.actor?.id ?? null },
      include: AUTHORS,
    });
    return { row, fresh: true };
  });
  if (created.fresh) {
    const data = { proposalId: created.row.id };
    try {
      await deps.queues.add(JOB.onboardingRun, data, {
        jobId: jobIds.onboardingRun(data),
        delayMs: ONBOARDING_DELAY_MS[trigger],
      });
    } catch (error) {
      await deps.prisma.onboardingProposal.update({
        where: { id: created.row.id },
        data: { status: "FAILED", error: "The run could not be started. Try again in a moment." },
        select: { id: true },
      });
      throw error;
    }
    await entityUpdated(deps, "clientProfile", { id: created.row.id, clientId });
  }
  return toOnboardingDto(created.row);
}

/** POST /clients/:id/onboarding: a person asks for the material to be read (again). */
export function requestOnboarding(
  deps: Deps,
  clientId: string,
  actor: Actor,
): Promise<OnboardingProposalDto> {
  return queueOnboardingRun(deps, clientId, "manual", { actor });
}

/** A transcript that lands while the client is still being onboarded is new material. */
export async function shouldOnboardOnTranscript(deps: Pick<Deps, "prisma">, clientId: string) {
  const accepted = await deps.prisma.onboardingProposal.count({
    where: { clientId, status: "ACCEPTED" },
  });
  return accepted === 0;
}

async function loadProposal(tx: Db, clientId: string, proposalId: string): Promise<ProposalRow> {
  const row = await tx.onboardingProposal.findFirst({
    where: { id: proposalId, clientId },
    include: AUTHORS,
  });
  if (!row) throw notFound("Onboarding proposal");
  return row;
}

const NOT_READY: Record<string, string> = {
  QUEUED: "The material has not been read yet",
  RUNNING: "The material has not been read yet",
  FAILED: "The run failed, so there is nothing to accept",
  ACCEPTED: "This proposal was already accepted",
  DISMISSED: "This proposal was set aside",
};

function parsedProposal(row: ProposalRow) {
  return {
    fields: parseStored(OnboardingFields, row.fields, `OnboardingProposal ${row.id}.fields`),
    questions: parseStored(Questions, row.questions, `OnboardingProposal ${row.id}.questions`),
  };
}

/** POST …/answers: the team's answers fill the fields at once; the proposal stays READY. */
export async function answerOnboarding(
  deps: Deps,
  clientId: string,
  proposalId: string,
  body: AnswerOnboardingRequest,
  user?: SetupUser,
): Promise<OnboardingProposalDto> {
  const row = await deps.prisma.$transaction(async (tx) => {
    await requireShapeableClient(tx, clientId, user);
    const proposal = await loadProposal(tx, clientId, proposalId);
    if (proposal.status !== "READY") throw conflict(NOT_READY[proposal.status] ?? "Not ready");
    const { fields, questions } = parsedProposal(proposal);
    const client = await tx.client.findUniqueOrThrow({ where: { id: clientId } });
    const skill = await currentSkillContent(tx, clientId);
    const applied = applyAnswers(fields, questions, body.answers, profileNowOf(client, skill));
    if (applied.unknown.length > 0) {
      throw unprocessable(`This proposal has no question ${applied.unknown.join(", ")}`, {
        field: "answers",
      });
    }
    return tx.onboardingProposal.update({
      where: { id: proposalId },
      data: {
        fields: toJson(applied.fields),
        questions: toJson(applied.questions),
        skillFile: applied.fields.skillFile.proposed || null,
      },
      include: AUTHORS,
    });
  });
  await entityUpdated(deps, "clientProfile", { id: proposalId, clientId });
  return toOnboardingDto(row);
}

/* ─── The logo ──────────────────────────────────────────────────────────────────────────────── */

const LOGO_SIGNATURES: readonly { mimeType: string; matches: (head: Buffer) => boolean }[] = [
  {
    mimeType: "image/png",
    matches: (head) =>
      head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  {
    mimeType: "image/jpeg",
    matches: (head) => head.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])),
  },
  {
    mimeType: "image/webp",
    matches: (head) =>
      head.subarray(0, 4).toString("latin1") === "RIFF" &&
      head.subarray(8, 12).toString("latin1") === "WEBP",
  },
];

type StoredLogo = { stored: { key: string; url: string } } | { notice: string };

async function readAll(body: Readable, maxBytes: number): Promise<Buffer | null> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of body as AsyncIterable<Buffer>) {
    total += chunk.length;
    if (total > maxBytes) {
      body.destroy();
      return null;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/**
 * Copies the chosen picture from the client's private uploads into its public assets, where the
 * team's screens and the client's review pages load the logo from (as the brand kit does). Must
 * be a PNG, JPEG or WebP by its bytes, at most 2 MB. Anything that goes wrong is a notice, not an
 * error: the rest of the accept is still wanted.
 */
async function copyLogoUpload(
  deps: Deps,
  clientId: string,
  proposalId: string,
  uploadId: string,
): Promise<StoredLogo> {
  const leftOut = (why: string) => ({ notice: `The logo was left out: ${why}` });
  try {
    const upload = await deps.prisma.upload.findFirst({
      where: { id: uploadId, clientId, status: "READY" },
      select: { storageKey: true, bytes: true },
    });
    if (!upload?.storageKey) return leftOut("the file is not stored.");
    if (Number(upload.bytes) > ONBOARDING_LOGO_MAX_BYTES) {
      return leftOut("the picture is larger than 2 MB.");
    }
    const object = await openFootage(deps.storage, upload.storageKey);
    if (!object) return leftOut("the file could not be found.");
    const body = await readAll(object.body, ONBOARDING_LOGO_MAX_BYTES);
    if (!body) return leftOut("the picture is larger than 2 MB.");
    const type = LOGO_SIGNATURES.find((candidate) => candidate.matches(body));
    if (!type) return leftOut("it is not a PNG, JPEG or WebP picture.");
    const key = assetStorageKey({
      clientId,
      assetId: `logo-onboarding-${proposalId}-${randomBytes(16).toString("hex")}`,
      mimeType: type.mimeType,
    });
    const { url } = await deps.storage.put(key, body, type.mimeType);
    return { stored: { key, url } };
  } catch (error) {
    deps.logger.warn({ err: error, clientId, proposalId, uploadId }, "could not copy a logo");
    return leftOut("it could not be copied.");
  }
}

/** The upload to copy: only the one the proposal names, and only while it can still be accepted. */
async function logoToCopy(
  deps: Deps,
  clientId: string,
  proposalId: string,
  uploadId: string | null,
): Promise<string | null> {
  if (uploadId === null) return null;
  const proposal = await deps.prisma.onboardingProposal.findFirst({
    where: { id: proposalId, clientId, status: "READY" },
    select: { id: true, fields: true },
  });
  if (!proposal || proposal.fields === null) return null;
  const fields = parseStored(
    OnboardingFields,
    proposal.fields,
    `OnboardingProposal ${proposal.id}.fields`,
  );
  return fields.logo.uploadId === uploadId && fields.logo.state !== "kept" ? uploadId : null;
}

/* ─── Accepting ─────────────────────────────────────────────────────────────────────────────── */

/**
 * Applies the parts of a READY proposal the person chose, as they edited them: the client's
 * voice, banned words, style, platforms and logo, a new skill file version (source ONBOARDING),
 * and the answered questions as discovery answers. All of it together or not at all. A field the
 * proposal lists as kept (set by a person) is refused with 422, so onboarding never writes over a
 * person's edit. What was written, and whether the person edited it first, is remembered on the
 * proposal (`applied`) so the next run knows what it may propose again.
 */
export async function acceptOnboarding(
  deps: Deps,
  clientId: string,
  proposalId: string,
  body: AcceptOnboardingRequest,
  actor: Actor,
  user?: SetupUser,
): Promise<OnboardingProposalDto> {
  const now = deps.clock.now();
  // Before the transaction: reading an upload does not belong inside it.
  const wanted = await logoToCopy(deps, clientId, proposalId, body.logoUploadId);
  const copy = wanted === null ? null : await copyLogoUpload(deps, clientId, proposalId, wanted);
  const stored = copy && "stored" in copy ? copy.stored : null;
  const notice = copy && "notice" in copy ? copy.notice : null;

  let accepted: ProposalRow;
  try {
    accepted = await deps.prisma.$transaction(async (tx) => {
      await requireShapeableClient(tx, clientId, user);
      const proposal = await loadProposal(tx, clientId, proposalId);
      if (proposal.status !== "READY") throw conflict(NOT_READY[proposal.status] ?? "Not ready");
      const { fields, questions } = parsedProposal(proposal);
      const client = await tx.client.findUniqueOrThrow({ where: { id: clientId } });
      const style = parseStored(
        VisualStyleTokens,
        client.visualStyle,
        `Client ${clientId}.visualStyle`,
      );

      const chosen: string[] = [];
      const edited: string[] = [];
      const applied: OnboardingApplied = {};
      const refuseKept = (state: string, key: LockKey) => {
        if (state === "kept") {
          throw unprocessable(
            `${fieldLabel(key)} was set by a person and is kept; onboarding does not write over it.`,
            { field: key },
          );
        }
      };
      const record = (key: LockKey, value: unknown, proposed: unknown) => {
        chosen.push(key);
        const changed = !stillAsWritten(value, proposed);
        if (changed) edited.push(key);
        applied[key] = { value, edited: changed };
      };
      const text = (key: "voice" | "imagery") => fields.texts.find((field) => field.key === key);
      const list = (key: "bannedWords" | "keywords" | "avoid") =>
        fields.lists.find((field) => field.key === key);

      const data: Prisma.ClientUpdateInput = {};
      if (body.brandVoice !== null) {
        refuseKept(text("voice")?.state ?? "new", "voice");
        data.brandVoice = body.brandVoice;
        record("voice", body.brandVoice, text("voice")?.proposed ?? "");
      }
      if (body.bannedWords !== null) {
        refuseKept(list("bannedWords")?.state ?? "new", "bannedWords");
        const words = normalizeBannedWords(body.bannedWords);
        data.bannedWords = words;
        record("bannedWords", words, list("bannedWords")?.proposed ?? []);
      }
      if (body.enabledPlatforms !== null) {
        refuseKept(fields.platforms.state, "platforms");
        data.enabledPlatforms = body.enabledPlatforms;
        record("platforms", body.enabledPlatforms, fields.platforms.proposed);
      }

      const nextStyle: VisualStyleTokens = { ...style };
      let styleChanged = false;
      const palette = body.palette && Object.keys(body.palette).length > 0 ? body.palette : null;
      if (palette) {
        refuseKept(fields.palette.state, "palette");
        nextStyle.palette = { ...style.palette, ...palette };
        record("palette", palette, fields.palette.proposed);
        styleChanged = true;
      }
      const typography =
        body.typography && Object.keys(body.typography).length > 0 ? body.typography : null;
      if (typography) {
        refuseKept(fields.typography.state, "typography");
        nextStyle.typography = { ...style.typography, ...typography };
        record("typography", typography, fields.typography.proposed);
        styleChanged = true;
      }
      if (body.keywords !== null) {
        refuseKept(list("keywords")?.state ?? "new", "keywords");
        nextStyle.keywords = body.keywords;
        record("keywords", body.keywords, list("keywords")?.proposed ?? []);
        styleChanged = true;
      }
      if (body.imagery !== null) {
        refuseKept(text("imagery")?.state ?? "new", "imagery");
        nextStyle.imagery = body.imagery;
        record("imagery", body.imagery, text("imagery")?.proposed ?? "");
        styleChanged = true;
      }
      if (body.avoid !== null) {
        refuseKept(list("avoid")?.state ?? "new", "avoid");
        nextStyle.avoid = body.avoid;
        record("avoid", body.avoid, list("avoid")?.proposed ?? []);
        styleChanged = true;
      }
      if (styleChanged) data.visualStyle = toJson(VisualStyleTokens.parse(nextStyle));

      if (body.logoUploadId !== null) {
        if (fields.logo.uploadId !== body.logoUploadId) {
          throw unprocessable("Pick the picture the proposal names as the logo", {
            field: "logoUploadId",
          });
        }
        refuseKept(fields.logo.state, "logo");
        if (stored) {
          data.logoUrl = stored.url;
          record("logo", stored.url, stored.url);
        }
      }

      const answered = answersAsDiscovery(questions);
      if (body.keepAnswers && answered.length > 0) {
        const existing = storedDiscovery(client);
        const merged = ClientDiscovery.parse({
          source: existing?.source ?? "Onboarding questions",
          importedAt: existing?.importedAt ?? now.toISOString(),
          answers: [...(existing?.answers ?? []), ...answered].slice(-DISCOVERY_LIMITS.answers),
        });
        data.discovery = toJson(merged);
        chosen.push("answers");
      }

      if (Object.keys(data).length > 0) {
        try {
          await tx.client.update({ where: { id: clientId, archivedAt: null }, data });
        } catch (error) {
          if (isPrismaError(error, "P2025")) {
            throw conflict("This client is archived and can no longer be changed");
          }
          throw error;
        }
        await auditChange(
          tx,
          actor,
          AUDIT_ACTIONS.clientUpdate,
          { type: AUDITED_ENTITY.client, id: clientId },
          { fields: Object.keys(data), onboardingId: proposal.id },
        );
      }

      if (body.skillFile !== null) {
        refuseKept(fields.skillFile.state, "skillFile");
        await createSkillVersion(tx, {
          clientId,
          content: body.skillFile,
          source: "ONBOARDING",
          note: "From the client's files and website",
          actor,
        });
        record("skillFile", body.skillFile, fields.skillFile.proposed);
      }

      const { count } = await tx.onboardingProposal.updateMany({
        where: { id: proposal.id, status: "READY" },
        data: {
          status: "ACCEPTED",
          applied: toJson(applied),
          acceptedAt: now,
          acceptedById: actor.id,
        },
      });
      if (count === 0) throw conflict(NOT_READY.ACCEPTED ?? "Already accepted");
      await recordAudit(tx, {
        actorId: actor.id,
        ip: actor.ip,
        action: AUDIT_ACTIONS.onboardingAccept,
        entityType: AUDIT_ENTITY.onboarding,
        entityId: proposal.id,
        data: {
          clientId,
          accepted: chosen,
          edited,
          ...(notice ? { logoLeftOut: true } : {}),
        },
      });
      return loadProposal(tx, clientId, proposalId);
    });
  } catch (error) {
    // Nothing was applied, so nothing may point at the copy of the logo.
    if (stored) {
      await deps.storage
        .delete(stored.key)
        .catch((failure: unknown) =>
          deps.logger.warn(
            { err: failure, key: stored.key },
            "could not remove an unused logo copy",
          ),
        );
    }
    if (isPrismaError(error, "P2002")) {
      throw conflict("The skill file changed while this was accepted. Try again.");
    }
    throw error;
  }
  await entityUpdated(deps, "clientProfile", { id: proposalId, clientId });
  return { ...toOnboardingDto(accepted), ...(notice ? { notice } : {}) };
}

/** Sets a READY (or FAILED) proposal aside. Dismissing one already dismissed changes nothing. */
export async function dismissOnboarding(
  deps: Deps,
  clientId: string,
  proposalId: string,
  user?: SetupUser,
): Promise<OnboardingProposalDto> {
  const row = await deps.prisma.$transaction(async (tx) => {
    await requireShapeableClient(tx, clientId, user);
    const proposal = await loadProposal(tx, clientId, proposalId);
    if (proposal.status === "DISMISSED") return proposal;
    if (proposal.status !== "READY" && proposal.status !== "FAILED") {
      throw conflict(NOT_READY[proposal.status] ?? "Not ready");
    }
    const { count } = await tx.onboardingProposal.updateMany({
      where: { id: proposal.id, status: { in: ["READY", "FAILED"] } },
      data: { status: "DISMISSED" },
    });
    if (count === 0) throw conflict("This proposal just changed. Reload to see it.");
    return loadProposal(tx, clientId, proposalId);
  });
  await entityUpdated(deps, "clientProfile", { id: proposalId, clientId });
  return toOnboardingDto(row);
}
