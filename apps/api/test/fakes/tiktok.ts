import type { AddressInfo } from "node:net";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import type { EnvSource } from "../../src/config";

/*
 * A fake TikTok (DESIGN §H "Contract fakes"): a small Fastify server that the real TikTokPublisher
 * and TikTokOAuthProvider talk to once TIKTOK_BASE_URL and TIKTOK_AUTH_URL point at its `url`
 * (fakeTikTokEnv). It records every call, so a test can assert the exact sequence
 * (creator_info → video/init or content/init with PULL_FROM_URL → status/fetch polls), and
 * `controls` scripts what the platform answers. Owned by Phase 5 U1, who adds the endpoints:
 *   - Login Kit: /v2/auth/authorize/ (consent), POST /v2/oauth/token/ (authorization_code with
 *     the PKCE verifier, refresh_token), /v2/user/info/
 *   - Content Posting API: POST /v2/post/publish/creator_info/query/, /video/init/,
 *     /content/init/, /status/fetch/
 * Every endpoint answers TikTok's envelope: `{data, error: {code, message, log_id}}`, code "ok"
 * on success.
 */

/** The TikTok app the fake knows; fakeTikTokEnv configures the API with it. */
export const FAKE_TIKTOK_APP = {
  clientKey: "fake-tiktok-client-key",
  clientSecret: "fake-tiktok-client-secret",
} as const;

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

/** What the fake answers; tests change it between calls. */
export interface FakeTikTokControls {
  /** Scripted failures, taken in order by the calls they match. */
  failures: TikTokFailure[];
}

export interface FakeTikTok {
  /** http://127.0.0.1:<port>: the one base URL for the Open API and the consent screen. */
  readonly url: string;
  /** Every call so far, in arrival order. */
  readonly calls: TikTokCall[];
  readonly controls: FakeTikTokControls;
  /** `"<METHOD> <path>"` of every call so far. */
  sequence(): string[];
  /** Adds a scripted failure. */
  failNext(failure: TikTokFailure): void;
  /** Forgets the calls and restores the initial controls. */
  reset(): void;
  close(): Promise<void>;
}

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

function initialControls(): FakeTikTokControls {
  return { failures: [] };
}

/** TikTok's error envelope. */
export function sendTikTokError(
  reply: FastifyReply,
  status: number,
  code: string,
  message: string,
): FastifyReply {
  return reply.code(status).send({ error: { code, message, log_id: "fake-log-id" } });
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

/** The TikTok endpoints the fake serves. */
function registerEndpoints(_app: FastifyInstance, _controls: FakeTikTokControls): void {}

export async function startFakeTikTok(): Promise<FakeTikTok> {
  const calls: TikTokCall[] = [];
  const controls = initialControls();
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

  registerEndpoints(app, controls);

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
    sequence: () => calls.map((call) => `${call.method} ${call.path}`),
    failNext: (failure) => {
      controls.failures.push(failure);
    },
    reset: () => {
      calls.length = 0;
      Object.assign(controls, initialControls());
    },
    close: () => app.close(),
  };
}
