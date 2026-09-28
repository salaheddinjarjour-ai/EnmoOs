/*
 * TikTok settings shared by the publisher (Content Posting API), OAuth (Login Kit) and (Phase 6)
 * metrics. Every TikTok call goes through an injected fetch against these base URLs, so tests aim
 * them at a fake TikTok server; nothing here reads the environment.
 */

/** TIKTOK_BASE_URL: the Open API host (OAuth token, user info, posting, video queries). */
export const TIKTOK_API_DEFAULT_BASE_URL = "https://open.tiktokapis.com";
/** TIKTOK_AUTH_URL: the consent screen lives on www, not on the API host. */
export const TIKTOK_AUTH_DEFAULT_BASE_URL = "https://www.tiktok.com";

/** The endpoints ENMO calls, relative to their base URL (TikTok keeps the trailing slashes). */
export const TIKTOK_PATHS = {
  /** On authBaseUrl. */
  authorize: "/v2/auth/authorize/",
  token: "/v2/oauth/token/",
  revoke: "/v2/oauth/revoke/",
  userInfo: "/v2/user/info/",
  creatorInfo: "/v2/post/publish/creator_info/query/",
  videoInit: "/v2/post/publish/video/init/",
  /** Photo posts (media_type PHOTO). */
  contentInit: "/v2/post/publish/content/init/",
  statusFetch: "/v2/post/publish/status/fetch/",
  /** Display API (metrics): one video's counts, and the creator's videos newest first. */
  videoQuery: "/v2/video/query/",
  videoList: "/v2/video/list/",
} as const;

export interface TikTokConfig {
  /** TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET: null until the TikTok app exists. */
  clientKey: string | null;
  clientSecret: string | null;
  /** TIKTOK_BASE_URL, default TIKTOK_API_DEFAULT_BASE_URL. */
  baseUrl: string;
  /** TIKTOK_AUTH_URL, default TIKTOK_AUTH_DEFAULT_BASE_URL. */
  authBaseUrl: string;
  /** TIKTOK_REDIRECT_URI: the API's callback registered with the app, used byte for byte. */
  redirectUri: string;
  /** TIKTOK_APP_AUDITED: until TikTok audits the app, every post goes out SELF_ONLY. */
  audited: boolean;
}

/** Whether the TikTok app's credentials are set (live publishing and OAuth need them). */
export function tiktokConfigured(
  config: Pick<TikTokConfig, "clientKey" | "clientSecret">,
): boolean {
  return Boolean(config.clientKey && config.clientSecret);
}

/** `{base}{path}?{query}`, e.g. tiktokUrl(config.baseUrl, TIKTOK_PATHS.userInfo, { fields }). */
export function tiktokUrl(
  baseUrl: string,
  path: string,
  query: Readonly<Record<string, string>> = {},
): string {
  const url = new URL(`${baseUrl.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  return url.toString();
}
