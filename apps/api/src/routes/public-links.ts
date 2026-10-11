import type { FastifyReply, FastifyRequest } from "fastify";
import { MINUTE_MS } from "../lib/clock";
import { sha256 } from "../lib/tokens";
import { rateLimitGuard } from "../plugins/security";
import type { ApiApp } from "../types";

/*
 * Shared by the public (no-login) modules of Phase 2: public-review, public-report and
 * public-contract. A share link's token is 256 random bits, so guessing one isn't feasible; the
 * limit below is there so a leaked or looping page can't hammer the API either.
 */

/** Requests one address may make to one public module per minute. */
export const PUBLIC_LINK_MAX_PER_MINUTE = 120;
/**
 * Requests one link may get per minute from anywhere. A page makes a handful (load, a refetch when
 * the tab is focused, an answer per post); this is for a link that is shared, leaked or looped on
 * from many addresses at once, which the per-address limit alone never sees.
 */
export const PUBLIC_LINK_MAX_PER_MINUTE_PER_LINK = 60;

/** The link a request is about, by a hash of its token (an unknown token gets a key too). */
function linkKey(request: FastifyRequest): string {
  const { token } = request.params as { token?: unknown };
  return `link:${typeof token === "string" ? sha256(token.slice(0, 256)) : "none"}`;
}

/** `preHandler` for every public-link route; call once per module, after the security plugin. */
export function publicLinkGuard(
  app: ApiApp,
): (request: FastifyRequest, reply: FastifyReply) => Promise<void> {
  return rateLimitGuard(
    app,
    [
      { max: PUBLIC_LINK_MAX_PER_MINUTE, timeWindowMs: MINUTE_MS },
      { max: PUBLIC_LINK_MAX_PER_MINUTE_PER_LINK, timeWindowMs: MINUTE_MS, keyGenerator: linkKey },
    ],
    (retryAfterSec) => `Too many requests. Try again in ${retryAfterSec} seconds.`,
  );
}

/** Route `config` for a public-link route: no session is needed, the token is the key. */
export const PUBLIC_ROUTE = { public: true } as const;
