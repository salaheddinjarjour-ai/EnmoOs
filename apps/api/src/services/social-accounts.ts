import type { AccountStatus, DbClient, DbTransaction, Prisma } from "@enmo/db";
import {
  AUDIT_ACTIONS,
  SocialAccountMeta,
  type CreateSocialAccountRequest,
  type Platform,
  type SocialAccountDto,
} from "@enmo/shared";
import { isMetaPlatform, OAuthError, type TokenInfo } from "@enmo/providers";
import type { OAuthProviders } from "../deps";
import { TokenCryptoError, type TokenCipher } from "../lib/crypto";
import { AppError, conflict, notFound } from "../lib/errors";
import {
  auditChange,
  AUDITED_ENTITY,
  isPrismaError,
  requireEditableClient,
  type Actor,
} from "./clients";

/*
 * Connected social accounts (DESIGN §B SocialAccount, §E routes). Tokens are encrypted with
 * lib/crypto before they reach the database and never leave this module: reads select only the
 * public columns below, and the DTO mapper lists its fields explicitly.
 *
 * Each client publishes on a platform through one account it chose, SocialAccount.isPrimary, never
 * "whichever was connected last": an agency admin's Meta sign-in reaches many brands' Pages, and a
 * client can have several. A client's only account on a platform is its publishing account
 * (settlePrimary keeps that true through connects and disconnects); with several, an admin picks
 * one (makePrimary), and the posts waiting to go out there move to it.
 */

export const PUBLIC_COLUMNS = {
  id: true,
  clientId: true,
  platform: true,
  externalId: true,
  handle: true,
  displayName: true,
  status: true,
  isPrimary: true,
  scopes: true,
  meta: true,
  tokenExpiresAt: true,
  refreshExpiresAt: true,
  lastCheckedAt: true,
  connectedById: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.SocialAccountSelect;

type PublicSocialAccount = Prisma.SocialAccountGetPayload<{ select: typeof PUBLIC_COLUMNS }>;

const iso = (date: Date | null) => date?.toISOString() ?? null;

export function toSocialAccountDto(row: PublicSocialAccount): SocialAccountDto {
  const meta = SocialAccountMeta.safeParse(row.meta);
  return {
    id: row.id,
    clientId: row.clientId,
    platform: row.platform,
    externalId: row.externalId,
    handle: row.handle,
    displayName: row.displayName,
    status: row.status,
    isPrimary: row.isPrimary === true,
    scopes: row.scopes,
    meta: meta.success ? meta.data : {},
    tokenExpiresAt: iso(row.tokenExpiresAt),
    refreshExpiresAt: iso(row.refreshExpiresAt),
    lastCheckedAt: iso(row.lastCheckedAt),
    connectedById: row.connectedById,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

// ── Token status ────────────────────────────────────────────────────────────

export interface TokenExpiry {
  tokenExpiresAt: Date | null;
  refreshExpiresAt: Date | null;
  hasRefreshToken: boolean;
}

/**
 * EXPIRED once the access token has lapsed and cannot be refreshed; an expired access token with
 * a live refresh token stays ACTIVE because the token-refresh tick renews it.
 */
function lapsed(at: Date | null, now: Date): boolean {
  return at !== null && at.getTime() <= now.getTime();
}

export function statusFromExpiry(expiry: TokenExpiry, now: Date): "ACTIVE" | "EXPIRED" {
  if (!lapsed(expiry.tokenExpiresAt, now)) return "ACTIVE";
  return expiry.hasRefreshToken && !lapsed(expiry.refreshExpiresAt, now) ? "ACTIVE" : "EXPIRED";
}

export interface AccountTokens {
  accessToken: string;
  refreshToken: string | null;
}

export interface AccountVerification {
  account: PublicSocialAccount;
  tokens: AccountTokens;
  now: Date;
}

/**
 * Decides an account's status once its tokens have decrypted. Phase 1 only knows expiry; Phase 4/5
 * pass a verifier that also asks the platform (Graph `/me`, TikTok user info) via
 * checkSocialAccount's `verify` option.
 */
export type AccountVerifier = (input: AccountVerification) => Promise<AccountStatus>;

export const verifyByExpiry: AccountVerifier = ({ account, tokens, now }) => {
  const status = statusFromExpiry(
    {
      tokenExpiresAt: account.tokenExpiresAt,
      refreshExpiresAt: account.refreshExpiresAt,
      hasRefreshToken: tokens.refreshToken !== null,
    },
    now,
  );
  // Only the platform (or a reconnect) can clear a revocation it reported.
  return Promise.resolve(status === "ACTIVE" && account.status === "REVOKED" ? "REVOKED" : status);
};

/**
 * Asks the platform about the token (Meta's debug_token, TikTok's user info): valid means ACTIVE
 * (clearing a revocation it reported earlier), invalid means EXPIRED or REVOKED. A platform whose
 * app isn't configured falls back to the stored expiry, and so does a TikTok account whose 24-hour
 * access token has lapsed with a live refresh token (tick.tokens renews it; only a live token can
 * be asked about).
 */
export function verifyWithPlatform(
  oauth: Pick<OAuthProviders, "meta" | "tiktok">,
): AccountVerifier {
  return async (input) => {
    const byExpiry = await verifyByExpiry(input);
    if (byExpiry === "EXPIRED") return byExpiry;
    const { platform, tokenExpiresAt } = input.account;
    if (!isMetaPlatform(platform) && lapsed(tokenExpiresAt, input.now)) return byExpiry;
    const [provider, name] = isMetaPlatform(platform)
      ? [oauth.meta, "Meta"]
      : [oauth.tiktok, "TikTok"];
    let info: TokenInfo;
    try {
      info = await provider.debugToken(input.tokens.accessToken);
    } catch (error) {
      if (error instanceof OAuthError && error.code === "NOT_CONFIGURED") return byExpiry;
      const message = `${name} couldn't be reached to check the token; try again shortly`;
      throw new AppError("UNAVAILABLE", message, { cause: error });
    }
    if (info.valid) return "ACTIVE";
    return lapsed(info.expiresAt, input.now) ? "EXPIRED" : "REVOKED";
  };
}

// ── The publishing account ──────────────────────────────────────────────────

type Db = DbClient | DbTransaction;

/** Serialises changes to one client's accounts (which one publishes is decided across rows). */
export async function lockClientAccounts(tx: DbTransaction, clientId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Client" WHERE id = ${clientId} FOR NO KEY UPDATE`;
}

/**
 * Makes the client's only account on the platform its publishing account when none is: the one
 * choice that needs nobody. With several and none chosen, it waits for an admin (makePrimary).
 * Returns the account it made primary, if any.
 */
export async function settlePrimary(
  tx: DbTransaction,
  clientId: string,
  platform: Platform,
): Promise<{ id: string } | null> {
  const accounts = await tx.socialAccount.findMany({
    where: { clientId, platform },
    select: { id: true, isPrimary: true },
    take: 2,
  });
  const [only] = accounts;
  if (!only || accounts.length > 1 || only.isPrimary) return null;
  await tx.socialAccount.update({ where: { id: only.id }, data: { isPrimary: true } });
  return { id: only.id };
}

/** Whether the client has accounts on the platform but none chosen to publish through. */
export async function publishingAccountUnchosen(
  db: Db,
  clientId: string,
  platform: Platform,
): Promise<boolean> {
  const [primary, any] = await Promise.all([
    db.socialAccount.count({ where: { clientId, platform, isPrimary: true } }),
    db.socialAccount.count({ where: { clientId, platform } }),
  ]);
  return primary === 0 && any > 0;
}

// ── Service ─────────────────────────────────────────────────────────────────

export async function listSocialAccounts(
  db: DbClient,
  clientId: string,
): Promise<SocialAccountDto[]> {
  const client = await db.client.findUnique({
    where: { id: clientId },
    select: {
      socialAccounts: {
        select: PUBLIC_COLUMNS,
        orderBy: [{ platform: "asc" }, { handle: "asc" }, { id: "asc" }],
      },
    },
  });
  if (!client) throw notFound("Client");
  return client.socialAccounts.map(toSocialAccountDto);
}

export interface ConnectContext {
  cipher: TokenCipher;
  actor: Actor;
  now: Date;
}

/** Manual connect: the ADMIN pastes a token. OAuth (Phase 4/5) stores accounts the same way. */
export async function connectSocialAccount(
  db: DbClient,
  clientId: string,
  input: CreateSocialAccountRequest,
  { cipher, actor, now }: ConnectContext,
): Promise<SocialAccountDto> {
  const tokenExpiresAt = input.tokenExpiresAt ? new Date(input.tokenExpiresAt) : null;
  const refreshExpiresAt = input.refreshExpiresAt ? new Date(input.refreshExpiresAt) : null;
  const refreshToken = input.refreshToken ?? null;
  const status = statusFromExpiry(
    { tokenExpiresAt, refreshExpiresAt, hasRefreshToken: refreshToken !== null },
    now,
  );

  try {
    return await db.$transaction(async (tx) => {
      await requireEditableClient(tx, clientId);
      await lockClientAccounts(tx, clientId);
      const existing = await tx.socialAccount.findUnique({
        where: { platform_externalId: { platform: input.platform, externalId: input.externalId } },
        select: { id: true, clientId: true },
      });
      if (existing) throw accountTaken(input.platform, existing);

      const row = await tx.socialAccount.create({
        data: {
          clientId,
          platform: input.platform,
          externalId: input.externalId,
          handle: input.handle,
          displayName: input.displayName ?? null,
          accessTokenEnc: cipher.encrypt(input.accessToken),
          refreshTokenEnc: refreshToken === null ? null : cipher.encrypt(refreshToken),
          tokenExpiresAt,
          refreshExpiresAt,
          scopes: input.scopes,
          // Loose object parsed from the JSON body, so every extra value is JSON already.
          meta: input.meta as Prisma.InputJsonObject,
          status,
          connectedById: actor.id,
        },
        select: PUBLIC_COLUMNS,
      });
      await auditChange(tx, actor, AUDIT_ACTIONS.socialAccountConnect, accountEntity(row.id), {
        clientId,
        platform: row.platform,
        externalId: row.externalId,
        handle: row.handle,
      });
      const primary = await settlePrimary(tx, clientId, row.platform);
      return toSocialAccountDto(primary ? { ...row, isPrimary: true } : row);
    });
  } catch (error) {
    // Lost a race with a concurrent connect of the same account.
    if (isPrismaError(error, "P2002")) throw accountTaken(input.platform);
    throw error;
  }
}

/**
 * Removes the account. When it was the client's publishing account there and one other account
 * is left on the platform, that one publishes from now on; with several left, an admin chooses.
 */
export async function disconnectSocialAccount(
  db: DbClient,
  id: string,
  actor: Actor,
): Promise<void> {
  await db.$transaction(async (tx) => {
    const head = await tx.socialAccount.findUnique({ where: { id }, select: { clientId: true } });
    if (!head) throw notFound("Social account");
    await lockClientAccounts(tx, head.clientId);
    const row = await tx.socialAccount.findUnique({
      where: { id },
      select: { clientId: true, platform: true, externalId: true, handle: true },
    });
    if (!row) throw notFound("Social account");
    await tx.socialAccount.delete({ where: { id } });
    await auditChange(tx, actor, AUDIT_ACTIONS.socialAccountDisconnect, accountEntity(id), row);
    const promoted = await settlePrimary(tx, row.clientId, row.platform);
    if (promoted) {
      await auditChange(tx, actor, AUDIT_ACTIONS.socialAccountPrimary, accountEntity(promoted.id), {
        clientId: row.clientId,
        platform: row.platform,
        disconnectedId: id,
        reason: "the only account left on the platform",
      });
    }
  });
}

/** Posts that haven't started going out: they publish through whatever is primary when they do. */
const WAITING_JOB_STATUSES = ["SCHEDULED", "QUEUED"] as const;

/**
 * POST /social-accounts/:id/primary: the account its client's posts on its platform publish
 * through from now on, the posts waiting to go out there included. CONFLICT unless it is ACTIVE
 * (nothing could publish through it); NOT_FOUND when missing.
 */
export async function makePrimarySocialAccount(
  db: DbClient,
  id: string,
  actor: Actor,
): Promise<SocialAccountDto> {
  return db.$transaction(async (tx) => {
    const head = await tx.socialAccount.findUnique({ where: { id }, select: { clientId: true } });
    if (!head) throw notFound("Social account");
    await lockClientAccounts(tx, head.clientId);
    const account = await tx.socialAccount.findUnique({ where: { id }, select: PUBLIC_COLUMNS });
    if (!account) throw notFound("Social account");
    if (account.status !== "ACTIVE") {
      throw conflict(
        `Only an active account can publish; this one is ${account.status.toLowerCase()}. Check or reconnect it first`,
        { status: account.status },
      );
    }
    if (account.isPrimary) return toSocialAccountDto(account);
    const { clientId, platform } = account;
    const previous = await tx.socialAccount.findFirst({
      where: { clientId, platform, isPrimary: true },
      select: { id: true },
    });
    // Cleared first: the unique index allows one primary per client and platform at any moment.
    await tx.socialAccount.updateMany({
      where: { clientId, platform, isPrimary: true },
      data: { isPrimary: null },
    });
    const row = await tx.socialAccount.update({
      where: { id },
      data: { isPrimary: true },
      select: PUBLIC_COLUMNS,
    });
    const moved = await tx.publishJob.updateMany({
      where: {
        platform,
        status: { in: [...WAITING_JOB_STATUSES] },
        socialAccountId: { not: null },
        variant: { post: { clientId } },
      },
      data: { socialAccountId: id },
    });
    await auditChange(tx, actor, AUDIT_ACTIONS.socialAccountPrimary, accountEntity(id), {
      clientId,
      platform,
      previousId: previous?.id ?? null,
      movedJobs: moved.count,
    });
    return toSocialAccountDto(row);
  });
}

export interface CheckContext {
  cipher: TokenCipher;
  actor: Actor;
  now: Date;
  verify?: AccountVerifier;
}

/**
 * Proves the stored tokens still decrypt with the current TOKEN_ENC_KEY (ERROR otherwise), then
 * lets `verify` decide the status, and records the result on the account.
 */
export async function checkSocialAccount(
  db: DbClient,
  id: string,
  { cipher, actor, now, verify = verifyByExpiry }: CheckContext,
): Promise<SocialAccountDto> {
  const account = await db.socialAccount.findUnique({
    where: { id },
    select: { ...PUBLIC_COLUMNS, accessTokenEnc: true, refreshTokenEnc: true },
  });
  if (!account) throw notFound("Social account");
  const { accessTokenEnc, refreshTokenEnc, ...publicFields } = account;

  let status: AccountStatus;
  let reason: string | undefined;
  try {
    const tokens: AccountTokens = {
      accessToken: cipher.decrypt(accessTokenEnc),
      refreshToken: refreshTokenEnc === null ? null : cipher.decrypt(refreshTokenEnc),
    };
    status = await verify({ account: publicFields, tokens, now });
  } catch (error) {
    if (!(error instanceof TokenCryptoError)) throw error;
    status = "ERROR";
    reason = "token_decrypt_failed";
  }

  // Written after the verifier returns: it may call the platform, which must not hold a transaction.
  return db.$transaction(async (tx) => {
    const row = await tx.socialAccount.update({
      where: { id },
      data: { status, lastCheckedAt: now },
      select: PUBLIC_COLUMNS,
    });
    await auditChange(tx, actor, AUDIT_ACTIONS.socialAccountCheck, accountEntity(id), {
      previousStatus: account.status,
      status,
      ...(reason === undefined ? {} : { reason }),
    });
    return toSocialAccountDto(row);
  });
}

// ── Internals ───────────────────────────────────────────────────────────────

const accountEntity = (id: string) => ({ type: AUDITED_ENTITY.socialAccount, id });

function accountTaken(platform: Platform, existing?: { id: string; clientId: string }) {
  return conflict(
    `This ${platform.toLowerCase()} account is already connected`,
    existing && { socialAccountId: existing.id, clientId: existing.clientId },
  );
}
