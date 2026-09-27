import { MetaOAuthProvider } from "./meta";
import { TikTokOAuthProvider } from "./tiktok";
import type { MetaConfig } from "../meta/config";
import type { TikTokConfig } from "../tiktok/config";

export { MetaOAuthProvider, type MetaOAuthOptions } from "./meta";
export { TikTokOAuthProvider, type TikTokOAuthOptions } from "./tiktok";
export { createOAuthState, createPkcePair, pkceChallengeFor, type PkcePair } from "./pkce";

export interface MetaOAuthConfig extends MetaConfig {
  /** The API's own callback: `${API_PUBLIC_URL}/v1/oauth/meta/callback`. */
  redirectUri: string;
}

export interface OAuthDeps {
  /** HTTP to the platform; tests inject one aimed at a fake server. Defaults to global fetch. */
  fetch?: typeof globalThis.fetch;
  /** What token lifetimes count from (the API's clock); the wall clock when left out. */
  now?: () => Date;
}

/**
 * The Meta OAuth provider. Construction does no I/O and never throws; without META_APP_ID and
 * META_APP_SECRET its calls fail with OAuthError("NOT_CONFIGURED").
 */
export function createMetaOAuthProvider(
  config: MetaOAuthConfig,
  deps: OAuthDeps = {},
): MetaOAuthProvider {
  return new MetaOAuthProvider({ ...config, fetch: deps.fetch ?? globalThis.fetch });
}

/**
 * The TikTok OAuth provider (PKCE, 24-hour access tokens refreshed with 365-day refresh tokens).
 * Construction does no I/O and never throws; without TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET
 * its calls fail with OAuthError("NOT_CONFIGURED").
 */
export function createTikTokOAuthProvider(
  config: TikTokConfig,
  deps: OAuthDeps = {},
): TikTokOAuthProvider {
  return new TikTokOAuthProvider({
    ...config,
    fetch: deps.fetch ?? globalThis.fetch,
    ...(deps.now ? { now: deps.now } : {}),
  });
}
