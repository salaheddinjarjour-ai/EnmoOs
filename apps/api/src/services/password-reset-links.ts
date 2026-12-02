import type { DbClient, DbTransaction } from "@enmo/db";

/*
 * Which password reset links still work, and stopping them (services/password-resets.ts). On its
 * own because account changes (services/users.ts, services/auth.ts) stop links too.
 */

/** A link that works at `now`: not used, not stopped, not expired. */
export function liveResetWhere(now: Date) {
  return { usedAt: null, revokedAt: null, expiresAt: { gt: now } };
}

/** Stops every link that still works for `userId`; returns how many there were. */
export async function revokeResetLinksFor(
  db: DbClient | DbTransaction,
  userId: string,
  now: Date,
): Promise<number> {
  const { count } = await db.passwordReset.updateMany({
    where: { userId, ...liveResetWhere(now) },
    data: { revokedAt: now },
  });
  return count;
}

/** Stops every link `adminId` made that still works; returns how many there were. */
export async function revokeResetLinksBy(
  db: DbClient | DbTransaction,
  adminId: string,
  now: Date,
): Promise<number> {
  const { count } = await db.passwordReset.updateMany({
    where: { createdById: adminId, ...liveResetWhere(now) },
    data: { revokedAt: now },
  });
  return count;
}
