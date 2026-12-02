import { t, tMessage, tPlural } from "@/i18n";
import {
  missingMetricsScopes,
  missingPublishScopes,
  OAuthResultQuery,
  tiktokTokenDueForRefresh,
  type OAuthProviderName,
  type OAuthSelectionAccount,
  type Platform,
  type SocialAccountDto,
} from "@enmo/shared";
import { PLATFORM_LABEL } from "@/i18n/shared";

/*
 * The Accounts tab's view model (DESIGN §E "OAuth", §F "Meta"): how a connected account is named
 * (a Page by its name, an Instagram account by its @username and the Page it publishes through),
 * whether its token can publish and have its posts measured, which account each platform
 * publishes through, the result the
 * OAuth callback redirects back with (`?tab=accounts&oauth=meta&outcome=choose&pick=…`), read once
 * and then taken out of the address, and the pick list a Meta sign-in comes back with. Pure, so
 * it is unit-tested.
 */

const DAY_MS = 86_400_000;
/** Tokens this close to expiry get flagged before tick.tokens marks them EXPIRED. */
export const TOKEN_EXPIRY_WARNING_DAYS = 7;

export interface AccountNames {
  /** "@qahwaco", or a Page's name. */
  primary: string;
  /** "Instagram · via Qahwa Co", "Facebook Page · 1029384756". */
  secondary: string;
}

export function accountNames(account: SocialAccountDto): AccountNames {
  const { meta } = account;
  switch (account.platform) {
    case "INSTAGRAM":
      return {
        primary: `@${meta.username ?? account.handle}`,
        secondary: meta.pageName
          ? t("Instagram · via {page}", { page: meta.pageName })
          : t("Instagram · {account}", { account: account.displayName ?? account.externalId }),
      };
    case "FACEBOOK":
      return {
        primary: meta.pageName ?? `@${account.handle}`,
        secondary: t("Facebook Page · {id}", { id: account.externalId }),
      };
    case "TIKTOK":
      return {
        primary: `@${meta.username ?? account.handle}`,
        secondary: t("TikTok · {account}", { account: account.displayName ?? account.externalId }),
      };
  }
}

export function accountSource(account: SocialAccountDto): string | null {
  if (account.meta.source === "oauth") return "OAuth";
  if (account.meta.source === "manual") return t("Manual");
  return null;
}

export type ScopeCheck =
  | { kind: "ok" }
  /** A pasted token with no scopes written down: nobody knows. */
  | { kind: "unknown" }
  /** It can't publish without these. */
  | { kind: "missing"; scopes: string[] }
  /** It publishes, but its posts' metrics can't be read (so they are never scored). */
  | { kind: "unmeasured"; scopes: string[] };

/** Whether the token's granted scopes cover publishing, then reading metrics, on its platform. */
export function scopeCheck(account: SocialAccountDto): ScopeCheck {
  if (account.scopes.length === 0) return { kind: "unknown" };
  const missing = missingPublishScopes(account.platform, account.scopes);
  if (missing.length > 0) return { kind: "missing", scopes: missing };
  const unread = missingMetricsScopes(account.platform, account.scopes);
  return unread.length === 0 ? { kind: "ok" } : { kind: "unmeasured", scopes: unread };
}

export type TokenExpiry =
  | { kind: "never" }
  | { kind: "valid"; at: string }
  | { kind: "soon"; at: string }
  | { kind: "expired"; at: string };

export function tokenExpiry(account: SocialAccountDto, now: number = Date.now()): TokenExpiry {
  return expiryOf(account.tokenExpiresAt, now);
}

function expiryOf(at: string | null, now: number): TokenExpiry {
  if (!at) return { kind: "never" };
  const left = Date.parse(at) - now;
  if (left <= 0) return { kind: "expired", at };
  return left <= TOKEN_EXPIRY_WARNING_DAYS * DAY_MS ? { kind: "soon", at } : { kind: "valid", at };
}

/* ── TikTok's tokens ───────────────────────────────────────────────────────────────────────── */

/**
 * A TikTok account's tokens (DESIGN §F "TikTok OAuth"): the access token lasts 24 hours and
 * tick.tokens refreshes it once it is within 2 hours of expiring (TIKTOK_TOKEN_RULES), so a close
 * expiry is routine, not a warning; what needs a person is the 365-day refresh token running out,
 * when only connecting the account again helps.
 */
export interface TikTokTokens {
  access:
    | { kind: "valid"; at: string }
    /** Within the refresh window, or lapsed: the next tick.tokens refreshes it. */
    | { kind: "refreshDue"; at: string }
    | { kind: "unknown" };
  refresh: TokenExpiry;
  /** Nothing left to refresh with: an admin has to connect the account again. */
  reconnect: boolean;
}

export function tiktokTokens(account: SocialAccountDto, now: number = Date.now()): TikTokTokens {
  const refresh = expiryOf(account.refreshExpiresAt, now);
  const at = account.tokenExpiresAt;
  const access: TikTokTokens["access"] = !at
    ? { kind: "unknown" }
    : tiktokTokenDueForRefresh(new Date(at), new Date(now))
      ? { kind: "refreshDue", at }
      : { kind: "valid", at };
  const accessLapsed = at !== null && Date.parse(at) <= now;
  return {
    access,
    refresh,
    reconnect: refresh.kind === "expired" || (account.refreshExpiresAt === null && accessLapsed),
  };
}

/* ── The publishing account ─────────────────────────────────────────────────────────────── */

/**
 * Platforms where the client has several accounts and none it publishes through: nothing goes out
 * live there until an admin chooses one.
 */
export function unchosenPlatforms(accounts: readonly SocialAccountDto[]): Platform[] {
  const platforms = [...new Set(accounts.map((account) => account.platform))];
  return platforms.filter(
    (platform) =>
      !accounts.some((account) => account.platform === platform && account.isPrimary) &&
      accounts.filter((account) => account.platform === platform).length > 1,
  );
}

/** Whether "Publish through this" applies: an active account its platform doesn't publish through. */
export function canBecomePrimary(account: SocialAccountDto): boolean {
  return !account.isPrimary && account.status === "ACTIVE";
}

/* ── A Meta sign-in's pick list ────────────────────────────────────────────────────────────── */

/** "Qahwa Co" (a Page), "@qahwa.co" (an Instagram account). */
export function selectionName(account: OAuthSelectionAccount): string {
  if (account.platform === "FACEBOOK") return account.meta.pageName ?? account.handle;
  return `@${account.meta.username ?? account.handle}`;
}

/** "Facebook Page · 1000…1", "Instagram · via Qahwa Co". */
export function selectionDetail(account: OAuthSelectionAccount): string {
  if (account.platform === "FACEBOOK") return t("Facebook Page · {id}", { id: account.externalId });
  const via = account.meta.pageName
    ? t("via {page}", { page: account.meta.pageName })
    : account.externalId;
  return `${PLATFORM_LABEL[account.platform]} · ${via}`;
}

/** Why an account can't be picked, or null when it can. */
export function selectionBlock(account: OAuthSelectionAccount): string | null {
  if (account.status !== "taken") return null;
  const owner = account.takenBy?.clientName;
  return owner
    ? t("Already connected to {client}. Disconnect it there first.", { client: owner })
    : t("Already connected to another client. Disconnect it there first.");
}

/**
 * What starts ticked: the accounts already this client's (picking them again refreshes their
 * tokens) and, when Meta listed a single Page anyone could take, that Page and its Instagram
 * account. Several free Pages start unticked: the admin says which are this client's.
 */
export function initialPicks(accounts: readonly OAuthSelectionAccount[]): string[] {
  const connected = accounts.filter((account) => account.status === "connected");
  const available = accounts.filter((account) => account.status === "available");
  const pages = available.filter((account) => account.platform === "FACEBOOK");
  if (connected.length > 0 || pages.length !== 1) return connected.map((account) => account.key);
  const pageId = pages[0]!.externalId;
  return available
    .filter((account) => account.externalId === pageId || account.meta.pageId === pageId)
    .map((account) => account.key);
}

/* ── The OAuth callback's result ───────────────────────────────────────────────────────────── */

/** The query keys the callback's redirect adds (next to `tab=accounts`). */
export const OAUTH_RESULT_KEYS = ["oauth", "outcome", "connected", "pick", "message"] as const;

const MESSAGE_MAX = 500;

/** The result a redirect landed with, or null when there is none (or it doesn't parse). */
export function oauthResultFrom(params: {
  get(name: string): string | null;
}): OAuthResultQuery | null {
  if (!params.get("oauth")) return null;
  const parsed = OAuthResultQuery.safeParse({
    oauth: params.get("oauth"),
    outcome: params.get("outcome"),
    connected: params.get("connected") ?? undefined,
    pick: params.get("pick") ?? undefined,
    message: params.get("message")?.slice(0, MESSAGE_MAX) ?? undefined,
  });
  return parsed.success ? parsed.data : null;
}

/** The pick list a sign-in came back with, when the admin still has to choose. */
export function pendingSelection(result: OAuthResultQuery | null): string | null {
  return result?.outcome === "choose" && result.pick ? result.pick : null;
}

/** The same address without the result, so a reload doesn't announce it again. */
export function withoutOAuthResult(search: string): string {
  const params = new URLSearchParams(search);
  for (const key of OAUTH_RESULT_KEYS) params.delete(key);
  const rest = params.toString();
  return rest ? `?${rest}` : "";
}

const PROVIDER_LABEL: Readonly<Record<OAuthProviderName, string>> = {
  meta: t("Meta"),
  tiktok: t("TikTok"),
};

const CONNECTED_DETAIL: Readonly<Record<OAuthProviderName, string>> = {
  meta: t(
    "Each account you picked is connected with an encrypted long-lived token. Where several share a platform, choose the one the Publisher posts through.",
  ),
  tiktok: t("The account can publish now. Its tokens are encrypted at rest."),
};

/** "2 Meta accounts connected". */
export function accountsConnected(count: number, provider: OAuthProviderName): string {
  return tPlural(
    count,
    {
      one: "{count} {provider} account connected",
      other: "{count} {provider} accounts connected",
    },
    { provider: PROVIDER_LABEL[provider] },
  );
}

export interface OAuthNotice {
  tone: "success" | "error";
  title: string;
  description: string;
}

export function oauthNotice(result: OAuthResultQuery): OAuthNotice {
  const provider = PROVIDER_LABEL[result.oauth];
  if (result.outcome === "choose") {
    return {
      tone: "success",
      title: t("Choose the {provider} accounts to connect", { provider }),
      description: t("Pick this client's Pages and Instagram accounts from what Meta returned."),
    };
  }
  if (result.outcome === "error") {
    return {
      tone: "error",
      title: t("Couldn't connect {provider}", { provider }),
      description: result.message
        ? tMessage(result.message)
        : t("Start the connection again from the client's accounts."),
    };
  }
  const count = result.connected;
  return {
    tone: "success",
    title:
      count === undefined
        ? t("{provider} connected", { provider })
        : accountsConnected(count, result.oauth),
    description: CONNECTED_DETAIL[result.oauth],
  };
}
