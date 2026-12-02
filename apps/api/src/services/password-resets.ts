import type { DbClient, DbTransaction } from "@enmo/db";
import {
  AUDIT_ACTIONS,
  can,
  PASSWORD_RESET_TTL_MINUTES,
  passwordResetPath,
  type CreatePasswordResetRequest,
  type CreatePasswordResetResponse,
  type ForgotPasswordRequest,
  type PasswordResetPreviewResponse,
  type PasswordResetState,
  type ResetPasswordRequest,
} from "@enmo/shared";
import { MINUTE_MS, type Clock } from "../lib/clock";
import { AppError, conflict, forbidden, notFound } from "../lib/errors";
import { randomToken, sha256 } from "../lib/tokens";
import { AUDIT_ENTITY, recordAudit } from "./audit";
import { liveResetWhere, revokeResetLinksFor } from "./password-reset-links";
import { deleteUserSessions, type RequestMeta } from "./sessions";
import { hashPassword, verifyPassword } from "./users";

/*
 * Forgotten passwords. No email is sent: the person asks from the sign-in page, an admin makes a
 * one-time link and passes it on, and the link sets a new password.
 *
 * What keeps it safe:
 * - asking tells nobody anything: the answer, and the work done, are the same for an email without
 *   an account, and a request only leaves a time on the account for admins to see;
 * - only an admin makes a link, never for themself, and only with their own password, so a browser
 *   left signed in is not enough to take over an account;
 * - the link's secret is 256 random bits, stored as its sha256, works once, for
 *   PASSWORD_RESET_TTL_MINUTES, and stops when a newer one is made, when the password changes
 *   another way, or when the account or the admin who made it is deactivated (or the admin demoted);
 * - using it ends every session the person had, and does not sign anyone in;
 * - every step is in the audit log, refusals included.
 */

export interface PasswordResetDeps {
  prisma: DbClient;
  clock: Clock;
}

/** One answer for unknown, expired, used and cancelled links, so a link's history never leaks. */
const invalidLink = () => new AppError("NOT_FOUND", "This reset link is invalid or has expired");

// ── Asking ──────────────────────────────────────────────────────────────────

/**
 * Public. Notes the request on an active account with this email, and does exactly the same writes
 * when there is none, so neither the answer nor its timing says whether the account exists.
 */
export async function requestPasswordReset(
  { prisma, clock }: PasswordResetDeps,
  input: ForgotPasswordRequest,
  meta: RequestMeta,
): Promise<void> {
  const [user] = await prisma.user.updateManyAndReturn({
    where: { email: input.email, isActive: true },
    data: { passwordResetRequestedAt: clock.now() },
    select: { id: true },
  });
  await recordAudit(prisma, {
    actorId: null,
    action: AUDIT_ACTIONS.authPasswordResetRequest,
    entityType: AUDIT_ENTITY.user,
    entityId: user?.id ?? null,
    data: { email: input.email },
    ip: meta.ip,
  });
}

/** Who is waiting for a link, and whose link still works; newest request first. */
export async function listPasswordResets({
  prisma,
  clock,
}: PasswordResetDeps): Promise<PasswordResetState[]> {
  const now = clock.now();
  const users = await prisma.user.findMany({
    where: {
      isActive: true,
      OR: [
        { passwordResetRequestedAt: { not: null } },
        { passwordResets: { some: liveResetWhere(now) } },
      ],
    },
    orderBy: [{ passwordResetRequestedAt: { sort: "desc", nulls: "last" } }, { id: "asc" }],
    select: {
      id: true,
      name: true,
      lastLoginAt: true,
      passwordResetRequestedAt: true,
      passwordResets: {
        where: liveResetWhere(now),
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { expiresAt: true, createdBy: { select: { name: true } } },
      },
    },
  });
  return users.flatMap((user) => {
    const asked = user.passwordResetRequestedAt;
    // Signed in since: they remembered, and nobody has to do anything.
    const waiting = asked && (!user.lastLoginAt || user.lastLoginAt < asked) ? asked : null;
    const link = user.passwordResets[0];
    if (!waiting && !link) return [];
    return {
      userId: user.id,
      name: user.name,
      requestedAt: waiting?.toISOString() ?? null,
      link: link
        ? { expiresAt: link.expiresAt.toISOString(), createdBy: link.createdBy?.name ?? null }
        : null,
    };
  });
}

// ── Making a link ───────────────────────────────────────────────────────────

/**
 * Replaces any link the account has with a new one and answers its request. The row lock makes two
 * admins doing this at once take turns, so exactly one of the two links works.
 */
async function issueLink(
  tx: DbTransaction,
  target: { id: string; email: string },
  issuer: { actorId: string | null; ip: string | null },
  now: Date,
): Promise<CreatePasswordResetResponse> {
  await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${target.id} FOR UPDATE`;
  const superseded = await revokeResetLinksFor(tx, target.id, now);
  const token = randomToken();
  const expiresAt = new Date(now.getTime() + PASSWORD_RESET_TTL_MINUTES * MINUTE_MS);
  const reset = await tx.passwordReset.create({
    data: {
      userId: target.id,
      tokenHash: sha256(token),
      createdById: issuer.actorId,
      createdAt: now,
      expiresAt,
    },
    select: { id: true },
  });
  await tx.user.update({ where: { id: target.id }, data: { passwordResetRequestedAt: null } });
  await recordAudit(tx, {
    actorId: issuer.actorId,
    action: AUDIT_ACTIONS.userPasswordResetLink,
    entityType: AUDIT_ENTITY.user,
    entityId: target.id,
    data: {
      resetId: reset.id,
      email: target.email,
      expiresAt: expiresAt.toISOString(),
      superseded,
      source: issuer.actorId ? "admin" : "server",
    },
    ip: issuer.ip,
  });
  return {
    userId: target.id,
    resetPath: passwordResetPath(token),
    expiresAt: expiresAt.toISOString(),
  };
}

/**
 * An admin makes a link for someone else. Their own password is checked first; a wrong one is a
 * field error (400), not a 401, because a 401 tells the web client its session is gone.
 */
export async function createPasswordReset(
  { prisma, clock }: PasswordResetDeps,
  userId: string,
  input: CreatePasswordResetRequest,
  context: { actorId: string; ip: string | null },
): Promise<CreatePasswordResetResponse> {
  const now = clock.now();
  const admin = await prisma.user.findUniqueOrThrow({
    where: { id: context.actorId },
    select: { passwordHash: true },
  });
  if (!(await verifyPassword(admin.passwordHash, input.currentPassword))) {
    await recordAudit(prisma, {
      actorId: context.actorId,
      action: AUDIT_ACTIONS.userPasswordResetRefused,
      entityType: AUDIT_ENTITY.user,
      entityId: userId,
      data: { reason: "bad_password" },
      ip: context.ip,
    });
    const message = "That isn't your password";
    throw new AppError("VALIDATION_FAILED", message, {
      details: { issues: [{ path: "currentPassword", message }] },
    });
  }

  return prisma.$transaction(async (tx) => {
    // The admin was authorised before this transaction; make sure that still holds.
    const actor = await tx.user.findUnique({
      where: { id: context.actorId },
      select: { role: true, isActive: true },
    });
    if (!actor?.isActive || !can(actor.role, "users.manage")) throw forbidden();

    const target = await tx.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true, isActive: true },
    });
    if (!target) throw notFound("User");
    if (target.id === context.actorId) {
      throw conflict("Change your own password from the account menu, or ask another admin");
    }
    if (!target.isActive) throw conflict(`${target.name} is deactivated. Reactivate them first`);
    return issueLink(tx, target, context, now);
  });
}

/**
 * The server's way in (scripts/reset-link.ts), for when no other admin can make the link. Whoever
 * can run it already holds the database's credentials.
 */
export async function createServerPasswordReset(
  { prisma, clock }: PasswordResetDeps,
  email: string,
): Promise<CreatePasswordResetResponse> {
  return prisma.$transaction(async (tx) => {
    const target = await tx.user.findUnique({
      where: { email },
      select: { id: true, email: true, isActive: true },
    });
    if (!target) throw notFound("User");
    if (!target.isActive) throw conflict(`${email} is deactivated`);
    return issueLink(tx, target, { actorId: null, ip: null }, clock.now());
  });
}

/** Stops the person's link and puts their request aside. Idempotent. */
export async function cancelPasswordReset(
  { prisma, clock }: PasswordResetDeps,
  userId: string,
  context: { actorId: string; ip: string | null },
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const target = await tx.user.findUnique({
      where: { id: userId },
      select: { passwordResetRequestedAt: true },
    });
    if (!target) throw notFound("User");
    const linksRevoked = await revokeResetLinksFor(tx, userId, clock.now());
    if (linksRevoked === 0 && !target.passwordResetRequestedAt) return;
    await tx.user.update({ where: { id: userId }, data: { passwordResetRequestedAt: null } });
    await recordAudit(tx, {
      actorId: context.actorId,
      action: AUDIT_ACTIONS.userPasswordResetCancel,
      entityType: AUDIT_ENTITY.user,
      entityId: userId,
      data: { linksRevoked },
      ip: context.ip,
    });
  });
}

// ── Using a link ────────────────────────────────────────────────────────────

/**
 * A link that works now: live, its account active, and whoever made it still an active admin (or the
 * server). Deactivating or demoting already revokes links (services/users.ts); this backs it up.
 */
async function findLiveReset(prisma: DbClient, token: string, now: Date) {
  const reset = await prisma.passwordReset.findUnique({
    where: { tokenHash: sha256(token) },
    select: {
      id: true,
      userId: true,
      expiresAt: true,
      usedAt: true,
      revokedAt: true,
      createdById: true,
      createdBy: { select: { role: true, isActive: true } },
      user: { select: { name: true, email: true, isActive: true } },
    },
  });
  if (!reset || reset.usedAt || reset.revokedAt || reset.expiresAt <= now) throw invalidLink();
  if (!reset.user.isActive) throw invalidLink();
  if (
    reset.createdById !== null &&
    (!reset.createdBy?.isActive || !can(reset.createdBy.role, "users.manage"))
  ) {
    throw invalidLink();
  }
  return reset;
}

/** Public: whose account the link is for, shown before they choose a password. Uses nothing up. */
export async function previewPasswordReset(
  { prisma, clock }: PasswordResetDeps,
  token: string,
): Promise<PasswordResetPreviewResponse> {
  const reset = await findLiveReset(prisma, token, clock.now());
  return {
    name: reset.user.name,
    email: reset.user.email,
    expiresAt: reset.expiresAt.toISOString(),
  };
}

/**
 * Public: sets the password and uses the link up. The conditional update on the link's row makes it
 * work exactly once, even when submitted twice at the same moment. The password is hashed only for
 * a link that works, so a made-up one costs the server nothing. Nobody is signed in by it.
 */
export async function resetPassword(
  { prisma, clock }: PasswordResetDeps,
  input: ResetPasswordRequest,
  meta: RequestMeta,
): Promise<void> {
  const now = clock.now();
  const reset = await findLiveReset(prisma, input.token, now);
  const passwordHash = await hashPassword(input.password);

  await prisma.$transaction(async (tx) => {
    const claimed = await tx.passwordReset.updateMany({
      where: { id: reset.id, ...liveResetWhere(now) },
      data: { usedAt: now },
    });
    if (claimed.count !== 1) throw invalidLink();
    const changed = await tx.user.updateMany({
      where: { id: reset.userId, isActive: true },
      data: { passwordHash, passwordResetRequestedAt: null },
    });
    if (changed.count !== 1) throw invalidLink();
    await revokeResetLinksFor(tx, reset.userId, now);
    const sessionsRevoked = await deleteUserSessions(tx, reset.userId);
    await recordAudit(tx, {
      actorId: reset.userId,
      action: AUDIT_ACTIONS.authPasswordReset,
      entityType: AUDIT_ENTITY.user,
      entityId: reset.userId,
      data: { resetId: reset.id, madeById: reset.createdById, sessionsRevoked },
      ip: meta.ip,
    });
  });
}
