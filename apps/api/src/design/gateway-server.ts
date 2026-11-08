import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { designGatewayOrigin } from "../config";
import type { Deps } from "../deps";
import {
  designGrantOf,
  ENTER_PATH,
  enterDesignSession,
  LEAVE_PATH,
  leaveDesignSessions,
  SCOPE_COOKIE_PREFIX,
  SECRET_SHAPE,
  type DesignGrant,
} from "../services/design";
import { BRAND_FILE_NAME } from "./brand-snapshot";
import { createDesignGateway, type DesignScope } from "./od-gateway";

/*
 * The Design workspace's own listener, beside the API: the OpenDesign UI must sit at the root of
 * its own origin, so the gateway (od-gateway.ts) gets a port of its own. Two paths are ENMO's:
 * the hand-over (`GET /__enmo/enter?t=`), which spends a one-time token for a cookie and opens the
 * client's project, and `POST /__enmo/leave`. Everything else is the gateway.
 *
 * Cookies: one per project (`od_s_<projectId>`), HttpOnly, SameSite=Strict, Secure on https. A
 * request is served with the projects of every live cookie it carries that belongs to one person:
 * the one who opened a workspace most recently, so a shared browser never mixes two people.
 *
 * Writes must come from the workspace itself: a request that changes something and was sent by
 * another page (another port of localhost, another subdomain) is refused before the gateway.
 *
 * Grants are cached for GRANT_CACHE_MS: the workspace makes many requests a second while it loads.
 * Every GRANT_CACHE_MS the grants behind open responses (live event streams) are looked up again,
 * and a response whose grant has ended is cut, so revoking a session ends its streams too.
 */

const GRANT_CACHE_MS = 15_000;
const GRANT_CACHE_MAX = 5_000;
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export interface DesignGatewayServer {
  server: Server;
  /** The port it listens on (the configured one, or the one the system gave for port 0). */
  port: number;
  /** Looks up the grants behind open responses now and cuts those that ended (tests call it). */
  recheck(): Promise<void>;
  close(): Promise<void>;
}

/** The scope cookies a request carries, by project id; values of any other shape are ignored. */
function scopeCookies(request: IncomingMessage): Map<string, string> {
  const found = new Map<string, string>();
  for (const part of (request.headers.cookie ?? "").split(";")) {
    const [key = "", ...rest] = part.trim().split("=");
    if (!key.startsWith(SCOPE_COOKIE_PREFIX)) continue;
    const value = rest.join("=");
    if (SECRET_SHAPE.test(value)) found.set(key.slice(SCOPE_COOKIE_PREFIX.length), value);
  }
  return found;
}

function text(response: ServerResponse, status: number, body: string): void {
  response.writeHead(status, {
    "content-type": "text/plain; charset=utf-8",
    "cache-control": "no-store",
  });
  response.end(body);
}

/** A write sent by another page: modern browsers say so in Sec-Fetch-Site, older ones in Origin. */
function crossOriginWrite(request: IncomingMessage, origin: string): boolean {
  if (SAFE_METHODS.has((request.method ?? "GET").toUpperCase())) return false;
  const site = request.headers["sec-fetch-site"];
  if (typeof site === "string") return site !== "same-origin";
  const from = request.headers.origin;
  return typeof from === "string" && from !== origin;
}

/** A change to the brand file ENMO writes: only ENMO writes it. */
function touchesBrandFile(request: IncomingMessage): boolean {
  if (SAFE_METHODS.has((request.method ?? "GET").toUpperCase())) return false;
  let path: string;
  try {
    path = decodeURIComponent(new URL(request.url ?? "/", "http://gateway.invalid").pathname);
  } catch {
    return false;
  }
  return (
    /^\/api\/projects\/[^/]+\/(?:files|raw)\//.test(path) &&
    path.toLowerCase().endsWith(`/${BRAND_FILE_NAME.toLowerCase()}`)
  );
}

export async function startDesignGateway(
  deps: Deps,
  options: { port?: number; host?: string } = {},
): Promise<DesignGatewayServer> {
  const { config } = deps;
  if (!config.OPEN_DESIGN_URL) throw new Error("OPEN_DESIGN_URL is not set");
  const origin = designGatewayOrigin(config);
  const secure = origin.startsWith("https://");
  const cookieFlags = `Path=/; HttpOnly; SameSite=Strict${secure ? "; Secure" : ""}`;

  // Only live grants are cached; the oldest goes first when it is full.
  const cache = new Map<string, { grant: DesignGrant; until: number }>();
  async function grantOf(secret: string, fresh = false): Promise<DesignGrant | null> {
    const now = deps.clock.now().getTime();
    const cached = cache.get(secret);
    if (!fresh && cached && cached.until > now) return cached.grant;
    cache.delete(secret);
    const grant = await designGrantOf(deps, secret);
    if (!grant) return null;
    if (cache.size >= GRANT_CACHE_MAX) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(secret, { grant, until: now + GRANT_CACHE_MS });
    return grant;
  }

  /** The secrets each open response was served with, to cut it when one of them ends. */
  const open = new Map<ServerResponse, string[]>();
  /** The live grants behind a request's cookies, of one person. */
  const requestGrants = new WeakMap<
    IncomingMessage,
    { grants: DesignGrant[]; secrets: string[] }
  >();

  function authorize(request: IncomingMessage): Promise<DesignScope | null> {
    const resolved = requestGrants.get(request);
    if (!resolved || resolved.grants.length === 0) return Promise.resolve(null);
    const { grants } = resolved;
    return Promise.resolve({
      userId: grants[0]!.userId,
      projectIds: new Set(grants.map((grant) => grant.projectId)),
      admin: grants.some((grant) => grant.admin),
    });
  }

  async function resolve(
    request: IncomingMessage,
  ): Promise<{ grants: DesignGrant[]; secrets: string[] }> {
    const live: { grant: DesignGrant; secret: string }[] = [];
    for (const secret of scopeCookies(request).values()) {
      const grant = await grantOf(secret);
      if (grant) live.push({ grant, secret });
    }
    if (live.length === 0) return { grants: [], secrets: [] };
    // One person per request: whoever opened a workspace in this browser most recently.
    const latest = live.reduce((a, b) => (b.grant.enteredAt > a.grant.enteredAt ? b : a));
    const mine = live.filter((entry) => entry.grant.userId === latest.grant.userId);
    return { grants: mine.map((entry) => entry.grant), secrets: mine.map((entry) => entry.secret) };
  }

  const gateway = createDesignGateway({
    upstream: new URL(config.OPEN_DESIGN_URL),
    authorize,
    frameAncestors: config.APP_ORIGINS,
    onDecision: (entry) => {
      if (entry.status >= 500)
        deps.logger.warn({ design: entry }, "design gateway failed upstream");
      else if (entry.status >= 400) deps.logger.debug({ design: entry }, "design gateway refused");
    },
  });

  async function recheck(): Promise<void> {
    const secrets = new Set([...open.values()].flat());
    const ended = new Set<string>();
    for (const secret of secrets) {
      if (!(await grantOf(secret, true))) ended.add(secret);
    }
    if (ended.size === 0) return;
    for (const [response, used] of open) {
      if (used.some((secret) => ended.has(secret))) response.destroy();
    }
  }

  async function serve(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? "/", origin);
    const method = (request.method ?? "GET").toUpperCase();

    if (url.pathname === ENTER_PATH) {
      if (method !== "GET") return text(response, 405, "Not allowed.");
      const entered = await enterDesignSession(deps, url.searchParams.get("t") ?? "");
      if (!entered) {
        return text(
          response,
          401,
          "This link has been used or has expired. Open the workspace from EnmoLab again.",
        );
      }
      response.writeHead(302, {
        "set-cookie": `${SCOPE_COOKIE_PREFIX}${entered.projectId}=${entered.cookieSecret}; ${cookieFlags}`,
        location: `/projects/${encodeURIComponent(entered.projectId)}`,
        "cache-control": "no-store",
      });
      response.end();
      return;
    }

    if (crossOriginWrite(request, origin)) {
      return text(response, 403, "That request did not come from the design workspace.");
    }

    if (url.pathname === LEAVE_PATH) {
      if (method !== "POST") return text(response, 405, "Not allowed.");
      const cookies = scopeCookies(request);
      const secrets = [...cookies.values()];
      await leaveDesignSessions(deps, secrets);
      for (const secret of secrets) cache.delete(secret);
      for (const [openResponse, used] of open) {
        if (used.some((secret) => secrets.includes(secret))) openResponse.destroy();
      }
      response.writeHead(204, {
        "set-cookie": [...cookies.keys()].map(
          (projectId) => `${SCOPE_COOKIE_PREFIX}${projectId}=; ${cookieFlags}; Max-Age=0`,
        ),
        "cache-control": "no-store",
      });
      response.end();
      return;
    }

    if (touchesBrandFile(request)) {
      return text(
        response,
        403,
        "The brand file is written by ENMO from the client's profile. Change the profile in ENMO.",
      );
    }

    const resolved = await resolve(request);
    requestGrants.set(request, resolved);
    if (resolved.secrets.length > 0) {
      open.set(response, resolved.secrets);
      response.on("close", () => open.delete(response));
    }
    gateway.handle(request, response);
  }

  const server = createServer((request, response) => {
    serve(request, response).catch((error: unknown) => {
      deps.logger.error({ err: error }, "design gateway failed");
      if (!response.headersSent) text(response, 500, "Something went wrong.");
      else response.destroy();
    });
  });

  const timer = setInterval(() => {
    recheck().catch((error: unknown) => deps.logger.warn({ err: error }, "design recheck failed"));
  }, GRANT_CACHE_MS);
  timer.unref();

  const host = options.host ?? config.HOST;
  const port = options.port ?? config.DESIGN_GATEWAY_PORT;
  await new Promise<void>((resolveListen, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolveListen());
  });
  const bound = (server.address() as AddressInfo).port;
  deps.logger.info({ port: bound, origin }, "design gateway listening");
  return {
    server,
    port: bound,
    recheck,
    close: () =>
      new Promise<void>((resolveClose, reject) => {
        clearInterval(timer);
        server.close((error) => (error ? reject(error) : resolveClose()));
        server.closeAllConnections();
      }),
  };
}
