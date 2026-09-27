import { createHash } from "node:crypto";
import type { AddressInfo } from "node:net";
import { TIKTOK_SCOPES } from "@enmo/shared";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import type { EnvSource } from "../../src/config";

/*
 * A fake TikTok (DESIGN §H "Contract fakes"): a small Fastify server that the real TikTokPublisher
 * and TikTokOAuthProvider talk to once TIKTOK_BASE_URL and TIKTOK_AUTH_URL point at its `url`
 * (fakeTikTokEnv). It records every call, so a test can assert the exact sequence
 * (creator_info → video/init or content/init with PULL_FROM_URL → status/fetch polls), and
 * `controls` script what the platform answers:
 *   - Login Kit: GET /v2/auth/authorize/ (the consent screen: straight back to redirect_uri with a
 *     code, or error=access_denied when `consent` is "deny"), POST /v2/oauth/token/
 *     (authorization_code with the PKCE verifier, refresh_token; `refuseRefresh`), GET
 *     /v2/user/info/ (`user`; a field outside the token's scopes, such as username without
 *     user.info.profile, refuses the whole call as TikTok does)
 *   - Content Posting API: POST /v2/post/publish/creator_info/query/ (`creator`), /video/init/,
 *     /content/init/ (`verifiedUrlPrefixes` for url_ownership_unverified), /status/fetch/
 *     (`statusPolls` PROCESSING answers before `outcome`)
 *   - Display API: POST /v2/video/query/ (the metrics pull) and /v2/video/list/ (the account's
 *     history, newest first with cursor paging); `state.videoStats`
 *   - `failNext`: any call answers a TikTok error (TIKTOK_ERRORS: token invalid, rate limit, …)
 * The posting and user APIs answer TikTok's envelope `{data, error: {code, message, log_id}}`, code
 * "ok" on success; the token endpoint answers flat, `{access_token, …}` or `{error,
 * error_description, log_id}`, as TikTok's does. Tokens the fake never issued count as the fake
 * creator's with every scope (acceptUnknownTokens), so tests can seed SocialAccounts with any token.
 */

/** The TikTok app the fake knows; fakeTikTokEnv configures the API with it. */
export const FAKE_TIKTOK_APP = {
  clientKey: "fake-tiktok-client-key",
  clientSecret: "fake-tiktok-client-secret",
} as const;

export interface FakeTikTokUser {
  openId: string;
  unionId: string;
  username: string;
  displayName: string;
  avatarUrl: string;
}

/** The creator who signs in through the fake consent screen, and posts. */
export const FAKE_TIKTOK_USER: Readonly<FakeTikTokUser> = {
  openId: "fake-open-id-qahwa",
  unionId: "fake-union-id-qahwa",
  username: "qahwa.co",
  displayName: "Qahwa Co",
  avatarUrl: "https://p16-sign.tiktokcdn.fake/qahwa.jpeg",
};

/** creator_info/query's data, as TikTok names it. */
export interface FakeCreatorInfo {
  creator_username: string;
  creator_nickname: string;
  creator_avatar_url: string;
  privacy_level_options: string[];
  comment_disabled: boolean;
  duet_disabled: boolean;
  stitch_disabled: boolean;
  max_video_post_duration_sec: number;
}

/** One request as the fake received it. */
export interface TikTokCall {
  method: string;
  /** Without the query string, e.g. "/v2/post/publish/video/init/". */
  path: string;
  query: Record<string, string>;
  /** A JSON or form body as an object, another body as text; null when there was none. */
  body: unknown;
  headers: Record<string, string>;
}

/** An error TikTok answers with: the HTTP status and the envelope's error code and message. */
export interface TikTokFailure {
  /** Matched against `"<METHOD> <path>"`. */
  match: RegExp;
  status: number;
  code: string;
  message: string;
  /** How many matching calls fail; 1 when left out. */
  times?: number;
}

/** TikTok's errors as the fake (and TikTok) sends them; spread into a TikTokFailure. */
export const TIKTOK_ERRORS = {
  accessTokenInvalid: {
    status: 401,
    code: "access_token_invalid",
    message: "The access token is invalid or not found in the request.",
  },
  scopeNotAuthorized: {
    status: 401,
    code: "scope_not_authorized",
    message: "The user did not authorize the scope required for completing this request.",
  },
  rateLimited: {
    status: 429,
    code: "rate_limit_exceeded",
    message: "API rate limit was exceeded, please try again later.",
  },
  tooManyPosts: {
    status: 403,
    code: "spam_risk_too_many_posts",
    message: "The daily post cap from the API is reached for the current user.",
  },
  bannedFromPosting: {
    status: 403,
    code: "spam_risk_user_banned_from_posting",
    message: "The user is banned from making new posts.",
  },
  urlOwnershipUnverified: {
    status: 403,
    code: "url_ownership_unverified",
    message: "Please review our URL ownership verification rules.",
  },
  privacyMismatch: {
    status: 403,
    code: "privacy_level_option_mismatch",
    message: "privacy_level is not one of the privacy_level_options of the creator.",
  },
  internalError: {
    status: 500,
    code: "internal_error",
    message: "Something went wrong on TikTok's side, please retry.",
  },
} as const satisfies Record<string, Omit<TikTokFailure, "match" | "times">>;

/** How a post ends once status/fetch has answered `statusPolls` PROCESSING states. */
export type FakePostOutcome =
  { status: "PUBLISH_COMPLETE" } | { status: "FAILED"; failReason: string };

/** What the fake answers; tests change it between calls. */
export interface FakeTikTokControls {
  /** Scripted failures, taken in order by the calls they match. */
  failures: TikTokFailure[];
  /** The consent screen grants the scopes, or sends the admin back with error=access_denied. */
  consent: "allow" | "deny";
  /** Scopes the admin unticks on the consent screen. */
  declinedScopes: string[];
  user: FakeTikTokUser;
  creator: FakeCreatorInfo;
  /** status/fetch answers PROCESSING_DOWNLOAD this many times per post before its outcome. */
  statusPolls: number;
  outcome: FakePostOutcome;
  /** The token endpoint refuses every refresh_token grant (the creator removed the app). */
  refuseRefresh: boolean;
  /**
   * URL prefixes verified for the app: TikTok pulls media only from those
   * (url_ownership_unverified otherwise). Null accepts every URL.
   */
  verifiedUrlPrefixes: string[] | null;
  /** Access and refresh tokens the fake never issued count as the creator's, with every scope. */
  acceptUnknownTokens: boolean;
}

export interface FakeTikTokCode {
  redirectUri: string;
  codeChallenge: string | null;
  scopes: string[];
  used: boolean;
}

export interface FakeTikTokToken {
  openId: string;
  scopes: string[];
  /** Epoch ms (refresh tokens keep theirs across rotations). */
  expiresAt: number;
}

/** A post TikTok was asked to make (video/init or content/init). */
export interface FakeTikTokPost {
  publishId: string;
  mediaType: "VIDEO" | "PHOTO";
  /** The init body's post_info and source_info, as sent. */
  postInfo: Record<string, unknown>;
  sourceInfo: Record<string, unknown>;
  /** The public id it gets once complete, unless it went out SELF_ONLY. */
  postId: string;
  /** PROCESSING answers left before its outcome. */
  pollsLeft: number;
  outcome: FakePostOutcome;
}

/** What the fake has issued and been asked to post. */
export interface FakeTikTokState {
  codes: Map<string, FakeTikTokCode>;
  accessTokens: Map<string, FakeTikTokToken>;
  refreshTokens: Map<string, FakeTikTokToken>;
  /** Tokens the creator revoked: access_token_invalid / invalid_grant from then on. */
  revoked: Set<string>;
  /** In init order. */
  posts: Map<string, FakeTikTokPost>;
  /**
   * What /v2/video/query/ and /v2/video/list/ report per public post id: a test scripts the counts
   * (and create_time); a published post nothing was scripted for reports zeros, created "now". A
   * scripted id counts as one of the creator's videos.
   */
  videoStats: Map<string, Partial<FakeTikTokVideoStats>>;
  /** Ids handed out so far. */
  counter: number;
}

/** A video's counts as the Display API names them, and when it was posted (unix seconds). */
export interface FakeTikTokVideoStats {
  view_count: number;
  like_count: number;
  comment_count: number;
  share_count: number;
  create_time: number;
}

export interface FakeTikTok {
  /** http://127.0.0.1:<port>: the one base URL for the Open API and the consent screen. */
  readonly url: string;
  /** Every call so far, in arrival order. */
  readonly calls: TikTokCall[];
  readonly controls: FakeTikTokControls;
  readonly state: FakeTikTokState;
  /** `"<METHOD> <path>"` of every call so far. */
  sequence(): string[];
  /** Adds a scripted failure. */
  failNext(failure: TikTokFailure): void;
  /** Forgets the calls and posts and restores the initial controls. */
  reset(): void;
  close(): Promise<void>;
}

/** Seconds, as the token endpoint reports them. */
export const FAKE_TIKTOK_ACCESS_TTL_SEC = 86_400;
export const FAKE_TIKTOK_REFRESH_TTL_SEC = 31_536_000;

const PATHS = {
  authorize: "/v2/auth/authorize/",
  token: "/v2/oauth/token/",
  userInfo: "/v2/user/info/",
  creatorInfo: "/v2/post/publish/creator_info/query/",
  videoInit: "/v2/post/publish/video/init/",
  contentInit: "/v2/post/publish/content/init/",
  statusFetch: "/v2/post/publish/status/fetch/",
  videoQuery: "/v2/video/query/",
  videoList: "/v2/video/list/",
} as const;

/**
 * /v2/user/info/'s fields and the scope each needs, as TikTok documents them: a request for any
 * field the token's scopes don't cover is refused whole (scope_not_authorized).
 */
const USER_FIELDS: Readonly<
  Record<string, { scope: string; read: (user: FakeTikTokUser) => string }>
> = {
  open_id: { scope: "user.info.basic", read: (user) => user.openId },
  union_id: { scope: "user.info.basic", read: (user) => user.unionId },
  avatar_url: { scope: "user.info.basic", read: (user) => user.avatarUrl },
  display_name: { scope: "user.info.basic", read: (user) => user.displayName },
  username: { scope: "user.info.profile", read: (user) => user.username },
};

/**
 * The env that aims TikTok's hosts at the fake and configures the TikTok app, e.g.
 * `startHarness({ env: { PUBLISH_MODE: "live", ...fakeTikTokEnv(tiktok.url) } })`.
 */
export function fakeTikTokEnv(url: string): EnvSource {
  return {
    TIKTOK_CLIENT_KEY: FAKE_TIKTOK_APP.clientKey,
    TIKTOK_CLIENT_SECRET: FAKE_TIKTOK_APP.clientSecret,
    TIKTOK_BASE_URL: url,
    TIKTOK_AUTH_URL: url,
  };
}

function creatorOf(user: FakeTikTokUser): FakeCreatorInfo {
  return {
    creator_username: user.username,
    creator_nickname: user.displayName,
    creator_avatar_url: user.avatarUrl,
    privacy_level_options: ["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "SELF_ONLY"],
    comment_disabled: false,
    duet_disabled: false,
    stitch_disabled: false,
    max_video_post_duration_sec: 600,
  };
}

function initialControls(): FakeTikTokControls {
  const user = { ...FAKE_TIKTOK_USER };
  return {
    failures: [],
    consent: "allow",
    declinedScopes: [],
    user,
    creator: creatorOf(user),
    statusPolls: 0,
    outcome: { status: "PUBLISH_COMPLETE" },
    refuseRefresh: false,
    verifiedUrlPrefixes: null,
    acceptUnknownTokens: true,
  };
}

function initialState(): FakeTikTokState {
  return {
    codes: new Map(),
    accessTokens: new Map(),
    refreshTokens: new Map(),
    revoked: new Set(),
    posts: new Map(),
    videoStats: new Map(),
    counter: 0,
  };
}

interface World {
  controls: FakeTikTokControls;
  state: FakeTikTokState;
}

/** TikTok's error envelope. */
export function sendTikTokError(
  reply: FastifyReply,
  status: number,
  code: string,
  message: string,
): FastifyReply {
  return reply.code(status).send({ data: {}, error: { code, message, log_id: "fake-log-id" } });
}

/** The token endpoint's refusal: flat, not in the envelope. */
function sendOAuthError(
  reply: FastifyReply,
  status: number,
  error: string,
  description: string,
): FastifyReply {
  return reply.code(status).send({ error, error_description: description, log_id: "fake-log-id" });
}

/** TikTok's success envelope. Ids marked with int64() go out as bare JSON numbers, as TikTok's do. */
function sendData(reply: FastifyReply, data: unknown): FastifyReply {
  const text = JSON.stringify({ data, error: { code: "ok", message: "", log_id: "fake-log-id" } });
  return reply.type("application/json").send(text.replace(/"@int64:(\d+)"/g, "$1"));
}

function int64(digits: string): string {
  return `@int64:${digits}`;
}

function nextId(state: FakeTikTokState): number {
  state.counter += 1;
  return state.counter;
}

function headersOf(request: FastifyRequest): Record<string, string> {
  return Object.fromEntries(
    Object.entries(request.headers).flatMap(([name, value]) =>
      value === undefined ? [] : [[name, Array.isArray(value) ? value.join(", ") : value]],
    ),
  );
}

function callOf(request: FastifyRequest): TikTokCall {
  const url = new URL(request.url, "http://fake-tiktok");
  return {
    method: request.method,
    path: url.pathname,
    query: Object.fromEntries(url.searchParams),
    body: request.body ?? null,
    headers: headersOf(request),
  };
}

/** Removes and returns the scripted failure the call hits, if any. */
function takeFailure(controls: FakeTikTokControls, call: TikTokCall): TikTokFailure | null {
  const key = `${call.method} ${call.path}`;
  const index = controls.failures.findIndex((failure) => failure.match.test(key));
  if (index === -1) return null;
  const failure = controls.failures[index]!;
  const left = (failure.times ?? 1) - 1;
  if (left > 0) controls.failures[index] = { ...failure, times: left };
  else controls.failures.splice(index, 1);
  return failure;
}

function objectOf(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function text(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === "string" ? value : undefined;
}

/* ─── Login Kit ─────────────────────────────────────────────────────────────────────────────── */

function authorize(world: World, request: FastifyRequest, reply: FastifyReply) {
  const query = objectOf(request.query);
  if (text(query, "client_key") !== FAKE_TIKTOK_APP.clientKey) {
    return sendOAuthError(reply, 400, "invalid_client", "client_key is invalid");
  }
  const redirectUri = text(query, "redirect_uri");
  if (!redirectUri || !URL.canParse(redirectUri)) {
    return sendOAuthError(reply, 400, "invalid_request", "redirect_uri is missing or invalid");
  }
  if (text(query, "response_type") !== "code") {
    return sendOAuthError(reply, 400, "unsupported_response_type", "response_type must be code");
  }
  const challenge = text(query, "code_challenge") ?? null;
  if (challenge !== null && text(query, "code_challenge_method") !== "S256") {
    return sendOAuthError(reply, 400, "invalid_request", "code_challenge_method must be S256");
  }
  const target = new URL(redirectUri);
  const state = text(query, "state");
  if (world.controls.consent === "deny") {
    target.searchParams.set("error", "access_denied");
    target.searchParams.set("error_description", "The user denied the authorization request.");
  } else {
    const requested = (text(query, "scope") ?? "").split(",").filter(Boolean);
    const scopes = requested.filter((scope) => !world.controls.declinedScopes.includes(scope));
    const code = `fake-tiktok-code-${nextId(world.state)}`;
    world.state.codes.set(code, { redirectUri, codeChallenge: challenge, scopes, used: false });
    target.searchParams.set("code", code);
    target.searchParams.set("scopes", scopes.join(","));
  }
  if (state !== undefined) target.searchParams.set("state", state);
  return reply.redirect(target.toString(), 302);
}

function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

/** Mints an access and refresh token pair; the refresh token keeps `refreshExpiresAt`. */
function mintTokens(world: World, openId: string, scopes: string[], refreshExpiresAt: number) {
  const n = nextId(world.state);
  const accessToken = `act.fake-tiktok-${n}`;
  const refreshToken = `rft.fake-tiktok-${n}`;
  const now = Date.now();
  world.state.accessTokens.set(accessToken, {
    openId,
    scopes,
    expiresAt: now + FAKE_TIKTOK_ACCESS_TTL_SEC * 1_000,
  });
  world.state.refreshTokens.set(refreshToken, { openId, scopes, expiresAt: refreshExpiresAt });
  return {
    access_token: accessToken,
    expires_in: FAKE_TIKTOK_ACCESS_TTL_SEC,
    open_id: openId,
    refresh_expires_in: Math.max(1, Math.round((refreshExpiresAt - now) / 1_000)),
    refresh_token: refreshToken,
    scope: scopes.join(","),
    token_type: "Bearer",
  };
}

function exchangeCode(world: World, form: Record<string, unknown>, reply: FastifyReply) {
  const code = text(form, "code");
  if (!code) return sendOAuthError(reply, 400, "invalid_request", "code is required");
  const issued = world.state.codes.get(code);
  if (!issued || issued.used) {
    return sendOAuthError(reply, 400, "invalid_grant", "Authorization code is expired.");
  }
  if (text(form, "redirect_uri") !== issued.redirectUri) {
    return sendOAuthError(reply, 400, "invalid_grant", "redirect_uri doesn't match the code's.");
  }
  if (issued.codeChallenge !== null) {
    const verifier = text(form, "code_verifier");
    if (!verifier || pkceChallenge(verifier) !== issued.codeChallenge) {
      return sendOAuthError(
        reply,
        400,
        "invalid_grant",
        "Code verifier or code challenge is invalid.",
      );
    }
  }
  issued.used = true;
  const refreshExpiresAt = Date.now() + FAKE_TIKTOK_REFRESH_TTL_SEC * 1_000;
  return mintTokens(world, world.controls.user.openId, [...issued.scopes], refreshExpiresAt);
}

function refreshTokens(world: World, form: Record<string, unknown>, reply: FastifyReply) {
  const presented = text(form, "refresh_token");
  if (!presented) return sendOAuthError(reply, 400, "invalid_request", "refresh_token is required");
  const known = world.state.refreshTokens.get(presented);
  const refused =
    world.controls.refuseRefresh ||
    world.state.revoked.has(presented) ||
    (known ? known.expiresAt <= Date.now() : !world.controls.acceptUnknownTokens);
  if (refused) {
    return sendOAuthError(reply, 400, "invalid_grant", "Refresh token is invalid or expired.");
  }
  // TikTok may rotate the refresh token; the fake always does, so the old one stops working.
  world.state.refreshTokens.delete(presented);
  world.state.revoked.add(presented);
  const grant = known ?? {
    openId: world.controls.user.openId,
    scopes: [...TIKTOK_SCOPES],
    expiresAt: Date.now() + FAKE_TIKTOK_REFRESH_TTL_SEC * 1_000,
  };
  return mintTokens(world, grant.openId, [...grant.scopes], grant.expiresAt);
}

function token(world: World, request: FastifyRequest, reply: FastifyReply) {
  const form = objectOf(request.body);
  if (
    text(form, "client_key") !== FAKE_TIKTOK_APP.clientKey ||
    text(form, "client_secret") !== FAKE_TIKTOK_APP.clientSecret
  ) {
    return sendOAuthError(reply, 401, "invalid_client", "Client key or secret is invalid.");
  }
  const grant = text(form, "grant_type");
  if (grant === "authorization_code") return exchangeCode(world, form, reply);
  if (grant === "refresh_token") return refreshTokens(world, form, reply);
  return sendOAuthError(reply, 400, "unsupported_grant_type", "grant_type is not supported");
}

/** The bearer token's grant, or null once the error has been sent. */
function authenticate(
  world: World,
  request: FastifyRequest,
  reply: FastifyReply,
  scope: string,
): FakeTikTokToken | null {
  const header = request.headers.authorization ?? "";
  const presented = /^Bearer (.+)$/.exec(header)?.[1];
  const invalid = TIKTOK_ERRORS.accessTokenInvalid;
  if (!presented || world.state.revoked.has(presented)) {
    void sendTikTokError(reply, invalid.status, invalid.code, invalid.message);
    return null;
  }
  let grant = world.state.accessTokens.get(presented);
  if (!grant && world.controls.acceptUnknownTokens) {
    grant = {
      openId: world.controls.user.openId,
      scopes: [...TIKTOK_SCOPES],
      expiresAt: Date.now() + FAKE_TIKTOK_ACCESS_TTL_SEC * 1_000,
    };
  }
  if (!grant || grant.expiresAt <= Date.now()) {
    void sendTikTokError(reply, invalid.status, invalid.code, invalid.message);
    return null;
  }
  if (!grant.scopes.includes(scope)) {
    const { status, code, message } = TIKTOK_ERRORS.scopeNotAuthorized;
    void sendTikTokError(reply, status, code, message);
    return null;
  }
  return grant;
}

function userInfo(world: World, request: FastifyRequest, reply: FastifyReply) {
  const grant = authenticate(world, request, reply, "user.info.basic");
  if (!grant) return reply;
  const fields = (text(objectOf(request.query), "fields") ?? "open_id")
    .split(",")
    .map((field) => field.trim())
    .filter(Boolean);
  const unknown = fields.find((field) => !(field in USER_FIELDS));
  if (unknown) return invalidParams(reply, `${unknown} is not a user info field`);
  if (fields.some((field) => !grant.scopes.includes(USER_FIELDS[field]!.scope))) {
    const { status, code, message } = TIKTOK_ERRORS.scopeNotAuthorized;
    return sendTikTokError(reply, status, code, message);
  }
  const user: Record<string, string> = {};
  for (const field of fields) user[field] = USER_FIELDS[field]!.read(world.controls.user);
  return sendData(reply, { user });
}

/* ─── Content Posting API ───────────────────────────────────────────────────────────────────── */

function invalidParams(reply: FastifyReply, message: string) {
  return sendTikTokError(reply, 400, "invalid_params", message);
}

function creatorInfo(world: World, request: FastifyRequest, reply: FastifyReply) {
  if (!authenticate(world, request, reply, "video.publish")) return reply;
  return sendData(reply, { ...world.controls.creator });
}

/** The privacy level is one the creator offers, or the refusal has been sent. */
function checkPrivacy(world: World, postInfo: Record<string, unknown>, reply: FastifyReply) {
  const level = text(postInfo, "privacy_level");
  if (!level || !world.controls.creator.privacy_level_options.includes(level)) {
    const { status, code, message } = TIKTOK_ERRORS.privacyMismatch;
    void sendTikTokError(reply, status, code, message);
    return false;
  }
  return true;
}

/** Every URL is under a verified prefix, or url_ownership_unverified has been sent. */
function checkOwnership(world: World, urls: readonly string[], reply: FastifyReply) {
  const prefixes = world.controls.verifiedUrlPrefixes;
  if (prefixes === null || urls.every((url) => prefixes.some((prefix) => url.startsWith(prefix)))) {
    return true;
  }
  const { status, code, message } = TIKTOK_ERRORS.urlOwnershipUnverified;
  void sendTikTokError(reply, status, code, message);
  return false;
}

function createPost(
  world: World,
  mediaType: FakeTikTokPost["mediaType"],
  postInfo: Record<string, unknown>,
  sourceInfo: Record<string, unknown>,
): FakeTikTokPost {
  const n = nextId(world.state);
  const prefix = mediaType === "VIDEO" ? "v_pub_url" : "p_pub_url";
  const post: FakeTikTokPost = {
    publishId: `${prefix}~v2.${7_000_000 + n}`,
    mediaType,
    postInfo,
    sourceInfo,
    // Past 2^53, like TikTok's own post ids.
    postId: (7_300_000_000_000_000_000n + BigInt(n)).toString(),
    pollsLeft: world.controls.statusPolls,
    outcome: world.controls.outcome,
  };
  world.state.posts.set(post.publishId, post);
  return post;
}

function videoInit(world: World, request: FastifyRequest, reply: FastifyReply) {
  if (!authenticate(world, request, reply, "video.publish")) return reply;
  const body = objectOf(request.body);
  const postInfo = objectOf(body.post_info);
  const sourceInfo = objectOf(body.source_info);
  const title = text(postInfo, "title") ?? "";
  if (title.length > 2200) return invalidParams(reply, "title is longer than 2200 characters");
  if (text(sourceInfo, "source") !== "PULL_FROM_URL") {
    return invalidParams(reply, "source_info.source must be PULL_FROM_URL for this app");
  }
  const videoUrl = text(sourceInfo, "video_url");
  if (!videoUrl || !/^https?:\/\//.test(videoUrl)) {
    return invalidParams(reply, "source_info.video_url is required");
  }
  if (!checkPrivacy(world, postInfo, reply) || !checkOwnership(world, [videoUrl], reply)) {
    return reply;
  }
  const post = createPost(world, "VIDEO", postInfo, sourceInfo);
  return sendData(reply, { publish_id: post.publishId });
}

function contentInit(world: World, request: FastifyRequest, reply: FastifyReply) {
  if (!authenticate(world, request, reply, "video.publish")) return reply;
  const body = objectOf(request.body);
  const postInfo = objectOf(body.post_info);
  const sourceInfo = objectOf(body.source_info);
  if (body.media_type !== "PHOTO") return invalidParams(reply, "media_type must be PHOTO");
  if (body.post_mode !== "DIRECT_POST" && body.post_mode !== "MEDIA_UPLOAD") {
    return invalidParams(reply, "post_mode must be DIRECT_POST or MEDIA_UPLOAD");
  }
  if (text(sourceInfo, "source") !== "PULL_FROM_URL") {
    return invalidParams(reply, "photo posts are pulled from URLs (source PULL_FROM_URL)");
  }
  const images = sourceInfo.photo_images;
  if (
    !Array.isArray(images) ||
    images.length < 1 ||
    images.length > 35 ||
    !images.every((url) => typeof url === "string" && /^https?:\/\//.test(url))
  ) {
    return invalidParams(reply, "photo_images takes 1 to 35 image URLs");
  }
  const cover = sourceInfo.photo_cover_index;
  if (
    typeof cover !== "number" ||
    !Number.isInteger(cover) ||
    cover < 0 ||
    cover >= images.length
  ) {
    return invalidParams(reply, "photo_cover_index is out of range");
  }
  if ((text(postInfo, "title") ?? "").length > 90) {
    return invalidParams(reply, "title is longer than 90 characters");
  }
  if ((text(postInfo, "description") ?? "").length > 4000) {
    return invalidParams(reply, "description is longer than 4000 characters");
  }
  if (!checkPrivacy(world, postInfo, reply) || !checkOwnership(world, images as string[], reply)) {
    return reply;
  }
  const post = createPost(world, "PHOTO", postInfo, sourceInfo);
  return sendData(reply, { publish_id: post.publishId });
}

function statusFetch(world: World, request: FastifyRequest, reply: FastifyReply) {
  if (!authenticate(world, request, reply, "video.publish")) return reply;
  const publishId = text(objectOf(request.body), "publish_id");
  const post = publishId ? world.state.posts.get(publishId) : undefined;
  if (!post) return invalidParams(reply, "publish_id is invalid or not found");
  if (post.pollsLeft > 0) {
    post.pollsLeft -= 1;
    return sendData(reply, { status: "PROCESSING_DOWNLOAD", downloaded_bytes: 0 });
  }
  if (post.outcome.status === "FAILED") {
    return sendData(reply, { status: "FAILED", fail_reason: post.outcome.failReason });
  }
  // Only a public post gets an id; a SELF_ONLY one completes without.
  const ids = post.postInfo.privacy_level === "SELF_ONLY" ? [] : [int64(post.postId)];
  return sendData(reply, { status: "PUBLISH_COMPLETE", publicaly_available_post_id: ids });
}

/* ─── Display API ───────────────────────────────────────────────────────────────────────────── */

/** The video fields the Display API serves (TikTok refuses any other). */
const VIDEO_FIELDS: ReadonlySet<string> = new Set([
  "id",
  "create_time",
  "cover_image_url",
  "share_url",
  "video_description",
  "duration",
  "title",
  "view_count",
  "like_count",
  "comment_count",
  "share_count",
]);
const VIDEO_STAT_FIELDS = ["view_count", "like_count", "comment_count", "share_count"] as const;
/** /v2/video/query/ takes at most this many ids; /v2/video/list/ pages at most this many. */
const VIDEO_PAGE_MAX = 20;

/** The requested fields, or null once the error for an empty or unknown one has been sent. */
function videoFieldsOf(request: FastifyRequest, reply: FastifyReply): string[] | null {
  const fields = (text(objectOf(request.query), "fields") ?? "")
    .split(",")
    .map((field) => field.trim())
    .filter(Boolean);
  if (fields.length === 0) {
    void invalidParams(reply, "fields is required");
    return null;
  }
  const unknown = fields.find((field) => !VIDEO_FIELDS.has(field));
  if (unknown) {
    void invalidParams(reply, `${unknown} is not a video field`);
    return null;
  }
  return fields;
}

/** Every public video of the creator: published posts plus the ones a test scripted. */
function creatorVideos(world: World): Set<string> {
  const ids = new Set(world.state.videoStats.keys());
  for (const post of world.state.posts.values()) {
    if (post.outcome.status !== "FAILED" && post.postInfo.privacy_level !== "SELF_ONLY") {
      ids.add(post.postId);
    }
  }
  return ids;
}

function createTimeOf(world: World, id: string): number {
  return world.state.videoStats.get(id)?.create_time ?? Math.floor(Date.now() / 1_000);
}

function videoOf(world: World, id: string, fields: readonly string[]): Record<string, unknown> {
  const stats = world.state.videoStats.get(id) ?? {};
  const video: Record<string, unknown> = {};
  for (const field of fields) {
    if (field === "id") video.id = int64(id);
    else if (field === "create_time") video.create_time = createTimeOf(world, id);
    else if ((VIDEO_STAT_FIELDS as readonly string[]).includes(field)) {
      video[field] = stats[field as keyof FakeTikTokVideoStats] ?? 0;
    } else if (field === "share_url") {
      video.share_url = `https://www.tiktok.com/@${world.controls.user.username}/video/${id}`;
    }
  }
  return video;
}

/**
 * POST /v2/video/query/?fields=id,view_count,… {filters: {video_ids}}: the requested fields of the
 * creator's videos among `video_ids` (1 to 20; ids TikTok doesn't know are left out, as TikTok
 * does).
 */
function videoQuery(world: World, request: FastifyRequest, reply: FastifyReply) {
  if (!authenticate(world, request, reply, "video.list")) return reply;
  const fields = videoFieldsOf(request, reply);
  if (!fields) return reply;
  const ids = objectOf(objectOf(request.body).filters).video_ids;
  if (
    !Array.isArray(ids) ||
    ids.length === 0 ||
    ids.length > VIDEO_PAGE_MAX ||
    !ids.every((id) => typeof id === "string")
  ) {
    return invalidParams(reply, `filters.video_ids takes 1 to ${VIDEO_PAGE_MAX} video ids`);
  }
  const known = creatorVideos(world);
  const videos = (ids as string[])
    .filter((id) => known.has(id))
    .map((id) => videoOf(world, id, fields));
  return sendData(reply, { videos, cursor: 0, has_more: false });
}

/**
 * POST /v2/video/list/?fields=… {max_count, cursor}: the creator's videos newest first, at most
 * max_count (1 to 20), created before `cursor` (unix ms) when given; the answer's cursor is where
 * the next page starts.
 */
function videoList(world: World, request: FastifyRequest, reply: FastifyReply) {
  if (!authenticate(world, request, reply, "video.list")) return reply;
  const fields = videoFieldsOf(request, reply);
  if (!fields) return reply;
  const body = objectOf(request.body);
  const maxCount = body.max_count ?? VIDEO_PAGE_MAX;
  if (
    typeof maxCount !== "number" ||
    !Number.isInteger(maxCount) ||
    maxCount < 1 ||
    maxCount > VIDEO_PAGE_MAX
  ) {
    return invalidParams(reply, `max_count must be from 1 to ${VIDEO_PAGE_MAX}`);
  }
  const cursor = body.cursor;
  if (cursor !== undefined && (typeof cursor !== "number" || !Number.isInteger(cursor))) {
    return invalidParams(reply, "cursor must be a unix timestamp in milliseconds");
  }
  const older = [...creatorVideos(world)]
    .map((id) => ({ id, at: createTimeOf(world, id) * 1_000 }))
    .filter((video) => cursor === undefined || video.at < cursor)
    .sort((a, b) => b.at - a.at || b.id.localeCompare(a.id));
  const page = older.slice(0, maxCount);
  const last = page[page.length - 1];
  return sendData(reply, {
    videos: page.map((video) => videoOf(world, video.id, fields)),
    cursor: last ? last.at : (cursor ?? 0),
    has_more: older.length > page.length,
  });
}

/** The TikTok endpoints the fake serves. */
function registerEndpoints(app: FastifyInstance, world: World): void {
  app.get(PATHS.authorize, (request, reply) => authorize(world, request, reply));
  app.post(PATHS.token, (request, reply) => token(world, request, reply));
  app.get(PATHS.userInfo, (request, reply) => userInfo(world, request, reply));
  app.post(PATHS.creatorInfo, (request, reply) => creatorInfo(world, request, reply));
  app.post(PATHS.videoInit, (request, reply) => videoInit(world, request, reply));
  app.post(PATHS.contentInit, (request, reply) => contentInit(world, request, reply));
  app.post(PATHS.statusFetch, (request, reply) => statusFetch(world, request, reply));
  app.post(PATHS.videoQuery, (request, reply) => videoQuery(world, request, reply));
  app.post(PATHS.videoList, (request, reply) => videoList(world, request, reply));
}

export async function startFakeTikTok(): Promise<FakeTikTok> {
  const calls: TikTokCall[] = [];
  const controls = initialControls();
  const state = initialState();
  const world: World = { controls, state };
  const app = Fastify({ logger: false });

  // The token endpoint takes form posts; the posting API takes JSON.
  app.addContentTypeParser(
    "application/x-www-form-urlencoded",
    { parseAs: "string" },
    (_request, body, done) => done(null, Object.fromEntries(new URLSearchParams(body as string))),
  );

  app.addHook("preHandler", async (request, reply) => {
    const call = callOf(request);
    calls.push(call);
    const failure = takeFailure(controls, call);
    if (failure) await sendTikTokError(reply, failure.status, failure.code, failure.message);
  });

  registerEndpoints(app, world);

  app.setNotFoundHandler((request, reply) =>
    sendTikTokError(
      reply,
      404,
      "invalid_params",
      `The fake TikTok has no ${request.method} ${new URL(request.url, "http://fake-tiktok").pathname}`,
    ),
  );

  await app.listen({ host: "127.0.0.1", port: 0 });
  const { port } = app.server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}`,
    calls,
    controls,
    state,
    sequence: () => calls.map((call) => `${call.method} ${call.path}`),
    failNext: (failure) => {
      controls.failures.push(failure);
    },
    reset: () => {
      calls.length = 0;
      Object.assign(controls, initialControls());
      Object.assign(state, initialState());
    },
    close: () => app.close(),
  };
}
