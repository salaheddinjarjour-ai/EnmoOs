import { proxyToApi } from "@/edge/api-proxy";

/*
 * The same-origin API proxy when the web app runs as a plain Node server (Hostinger, see
 * docs/HOSTINGER.md) instead of the Cloudflare Worker: src/app/v1 and src/app/files hand every
 * request here. On the Worker these routes are never reached, because worker.ts answers /v1/* and
 * /files/* before OpenNext sees them.
 */

/** Node's fetch has already decoded the body, so these no longer describe it. */
const DROPPED_RESPONSE_HEADERS = [
  "content-encoding",
  "content-length",
  "transfer-encoding",
  "connection",
  "keep-alive",
];

/**
 * The visitor's address: the last X-Forwarded-For entry, the one the host's own reverse proxy
 * appended. Anything to its left was written by the client and can't be believed.
 */
export function forwardedVisitor(request: Request): string | null {
  const hops = request.headers
    .get("x-forwarded-for")
    ?.split(",")
    .map((hop) => hop.trim())
    .filter(Boolean);
  return hops?.at(-1) ?? null;
}

/**
 * Hostinger's front proxy picks the site by X-Forwarded-Host, so a request carrying the web app's
 * host is routed back to the web app's vhost and answered with a bare 404. The API never reads the
 * header, so it is left off on this path.
 */
const fetchWithoutForwardedHost: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers);
  headers.delete("x-forwarded-host");
  return fetch(input, { ...init, headers });
};

export async function proxyFromNode(request: Request): Promise<Response> {
  const env = {
    API_ORIGIN: process.env.API_ORIGIN,
    EDGE_PROXY_SECRET: process.env.EDGE_PROXY_SECRET,
  };
  const upstream = await proxyToApi(
    request,
    env,
    fetchWithoutForwardedHost,
    forwardedVisitor(request),
  );
  const headers = new Headers(upstream.headers);
  for (const name of DROPPED_RESPONSE_HEADERS) headers.delete(name);
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers,
  });
}
