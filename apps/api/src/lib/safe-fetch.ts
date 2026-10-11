import { lookup as dnsLookup } from "node:dns/promises";
import https from "node:https";
import { isIP } from "node:net";
import { createBrotliDecompress, createUnzip } from "node:zlib";

/*
 * The guarded fetch for a client's website (Phase 2, unit D). The address comes from a person
 * typing into a form, so the server treats it as hostile: https on the standard port only, no
 * credentials in the address, every address the host resolves to must be a public one (loopback,
 * private, link-local, shared-address, documentation, multicast and cloud-metadata ranges are
 * refused, IPv4 and IPv6, and an IPv4 address written inside an IPv6 one counts as the IPv4), and
 * the connection goes to the very address that was checked, so a second DNS answer cannot swap it.
 * Redirects are followed by hand, at most three, and each hop is checked again from the start.
 * Nothing identifying is sent (no cookies, no Authorization), only HTML, CSS and image responses
 * are read, the body is capped after decoding, and the whole call has a time limit.
 *
 * The network sits behind two small functions (resolve and transport) so tests drive every rule
 * with fakes and never touch a network. Callers use the SiteFetcher interface.
 */

export type SiteContentKind = "html" | "css" | "image";

export type SiteFetchErrorCode =
  | "bad_url"
  | "not_https"
  | "blocked_address"
  | "unresolvable"
  | "too_many_redirects"
  | "bad_status"
  | "bad_content_type"
  | "too_large"
  | "timeout"
  | "network";

/** A refusal or failure with a reason the team can read. */
export class SiteFetchError extends Error {
  override readonly name = "SiteFetchError";
  constructor(
    readonly code: SiteFetchErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export interface SiteFetchOptions {
  /** The content types to read; anything else is refused. */
  allow: readonly SiteContentKind[];
  /** The most body bytes to read, counted after decompression. */
  maxBytes: number;
}

export interface SiteFetchResult {
  /** Where the body came from, after any redirects. */
  url: string;
  /** The media type without its parameters, lowercase: "text/html". */
  contentType: string;
  /** The charset the server declared, if it did. */
  charset: string | null;
  kind: SiteContentKind;
  body: Buffer;
  redirects: number;
}

/** What the server uses to read a client's site. Tests pass a fake. */
export interface SiteFetcher {
  fetch(url: string, options: SiteFetchOptions): Promise<SiteFetchResult>;
}

export const SITE_FETCH_LIMITS = {
  maxRedirects: 3,
  timeoutMs: 10_000,
  /** One HTML page. */
  htmlMaxBytes: 1_048_576,
  /** One style sheet. */
  cssMaxBytes: 524_288,
} as const;

/* ─── Addresses ─────────────────────────────────────────────────────────────────────────────── */

type Cidr4 = readonly [base: string, bits: number];

/** IPv4 ranges that are not the public internet. */
const BLOCKED_V4: readonly Cidr4[] = [
  ["0.0.0.0", 8], // "this network"
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // shared address space (carrier-grade NAT)
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local, including the 169.254.169.254 metadata address
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // documentation
  ["192.88.99.0", 24], // 6to4 relays
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // documentation
  ["203.0.113.0", 24], // documentation
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved, and the broadcast address
  ["168.63.129.16", 32], // Azure's platform address
];

function v4ToInt(address: string): number | null {
  const parts = address.split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    value = value * 256 + octet;
  }
  return value;
}

function inCidr4(value: number, [base, bits]: Cidr4): boolean {
  const start = v4ToInt(base);
  if (start === null) return false;
  const size = 2 ** (32 - bits);
  return value >= start && value < start + size;
}

function isPublicV4(value: number): boolean {
  return !BLOCKED_V4.some((range) => inCidr4(value, range));
}

/** The eight 16-bit groups of an IPv6 address; null if `address` is not one. */
function v6Groups(address: string): number[] | null {
  if (address.includes("%") || isIP(address) !== 6) return null;
  let text = address.toLowerCase();
  // A dotted IPv4 tail ("::ffff:1.2.3.4") stands for the last two groups.
  const tail = /(\d{1,3}(?:\.\d{1,3}){3})$/.exec(text);
  if (tail?.[1]) {
    const v4 = v4ToInt(tail[1]);
    if (v4 === null) return null;
    text = `${text.slice(0, -tail[1].length)}${(v4 >>> 16).toString(16)}:${(v4 & 0xffff).toString(16)}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const rest = halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill("0"), ...rest];
  const numbers = groups.map((group) =>
    /^[0-9a-f]{1,4}$/.test(group) ? parseInt(group, 16) : NaN,
  );
  return numbers.length === 8 && numbers.every((n) => Number.isInteger(n)) ? numbers : null;
}

function isPublicV6(g: readonly number[]): boolean {
  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = g;
  const embedded = (hi: number, lo: number) => isPublicV4(hi * 65536 + lo);
  const firstFiveZero = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0;
  // ::ffff:a.b.c.d is that IPv4 address.
  if (firstFiveZero && g5 === 0xffff) return embedded(g6, g7);
  // ::, ::1 and the deprecated IPv4-compatible ::a.b.c.d.
  if (firstFiveZero && g5 === 0) return false;
  // 64:ff9b::/96 (NAT64) carries an IPv4 address; 64:ff9b:1::/48 is local use.
  if (g0 === 0x64 && g1 === 0xff9b) {
    return g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0 ? embedded(g6, g7) : false;
  }
  // 6to4 (2002::/16) carries an IPv4 address in the next 32 bits.
  if (g0 === 0x2002) return embedded(g1, g2);
  // Only global unicast (2000::/3) is public, minus its reserved blocks.
  if ((g0 & 0xe000) !== 0x2000) return false;
  if (g0 === 0x2001 && g1 < 0x0200) return false; // 2001::/23: Teredo and other protocol assignments
  if (g0 === 0x2001 && g1 === 0x0db8) return false; // documentation
  if (g0 === 0x3fff && g1 < 0x1000) return false; // documentation (3fff::/20)
  return true;
}

/** Whether `address` (a literal IPv4 or IPv6 address) is on the public internet. */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) {
    const value = v4ToInt(address);
    return value !== null && isPublicV4(value);
  }
  if (family === 6) {
    const groups = v6Groups(address);
    return groups !== null && isPublicV6(groups);
  }
  return false;
}

const LOCAL_NAME = /(^|\.)(localhost|local|internal|localdomain|home\.arpa)$/;

/** What a checked address looks like to the transport. */
export interface CheckedTarget {
  url: URL;
  /** The address to connect to: the one that was checked. */
  address: string;
  family: 4 | 6;
}

export type Resolver = (hostname: string) => Promise<{ address: string; family: number }[]>;

const defaultResolver: Resolver = (hostname) => dnsLookup(hostname, { all: true, verbatim: true });

/** The bare host of a URL: lowercase, no brackets around an IPv6 literal, no trailing dot. */
function bareHost(url: URL): string {
  return url.hostname
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "")
    .toLowerCase();
}

/**
 * The shape rules that need no network: https, the standard port, no credentials, a host that is
 * not a local name and, when it is an address, a public one. Returns the parsed URL. Used on its
 * own to refuse an obviously wrong address up front.
 */
export function checkSiteUrlShape(input: string): URL {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new SiteFetchError("bad_url", "That is not a web address.");
  }
  if (url.protocol !== "https:") {
    throw new SiteFetchError("not_https", "Only https addresses are read, not plain http.");
  }
  if (url.username || url.password) {
    throw new SiteFetchError("bad_url", "Leave the username and password out of the address.");
  }
  if (url.port && url.port !== "443") {
    throw new SiteFetchError("bad_url", "Only the standard https port is read.");
  }
  const host = bareHost(url);
  if (!host) throw new SiteFetchError("bad_url", "That address has no host.");
  if (isIP(host) !== 0) {
    if (!isPublicAddress(host)) throw blocked();
  } else if (LOCAL_NAME.test(host) || !host.includes(".")) {
    throw blocked();
  }
  return url;
}

function blocked(): SiteFetchError {
  return new SiteFetchError(
    "blocked_address",
    "That address points inside a private network, so it is not read.",
  );
}

/** The shape rules, then the host's addresses; every one must be public, and the first is used. */
async function checkTarget(input: string, resolve: Resolver): Promise<CheckedTarget> {
  const url = checkSiteUrlShape(input);
  const host = bareHost(url);
  const literal = isIP(host);
  if (literal !== 0) return { url, address: host, family: literal === 4 ? 4 : 6 };

  let answers: { address: string; family: number }[];
  try {
    answers = await resolve(host);
  } catch {
    throw new SiteFetchError("unresolvable", "That address could not be found.");
  }
  const first = answers[0];
  if (!first) throw new SiteFetchError("unresolvable", "That address could not be found.");
  // One private answer among public ones is still a refusal: the host can't be trusted to choose.
  if (!answers.every((answer) => isPublicAddress(answer.address))) throw blocked();
  return { url, address: first.address, family: isIP(first.address) === 4 ? 4 : 6 };
}

/* ─── Transport ─────────────────────────────────────────────────────────────────────────────── */

export interface PinnedRequest {
  /** The URL being read; its host is the name for TLS and the Host header. */
  url: URL;
  /** Connect here and nowhere else. */
  address: string;
  family: 4 | 6;
  headers: Readonly<Record<string, string>>;
  signal: AbortSignal;
}

export interface PinnedResponse {
  status: number;
  /** Lowercase names. */
  headers: Readonly<Record<string, string>>;
  /** The decoded body. */
  body: AsyncIterable<Uint8Array>;
  destroy(): void;
}

export type Transport = (request: PinnedRequest) => Promise<PinnedResponse>;

/** Sent on every request: who we are and what we read; never a cookie or an Authorization header. */
const REQUEST_HEADERS: Readonly<Record<string, string>> = {
  "user-agent": "EnmoOS-BrandKit/1.0",
  accept: "text/html,application/xhtml+xml,text/css,image/*;q=0.8",
  "accept-encoding": "gzip, deflate, br",
  "accept-language": "en,ar;q=0.8",
  connection: "close",
};

/** https, to the checked address, with the certificate checked against the host's name. */
export const httpsTransport: Transport = (request) =>
  new Promise((resolve, reject) => {
    const host = bareHost(request.url);
    const outgoing = https.request(
      {
        protocol: "https:",
        hostname: host,
        port: 443,
        path: `${request.url.pathname}${request.url.search}`,
        method: "GET",
        headers: { ...request.headers },
        // No shared connections, so nothing from one request reaches another.
        agent: false,
        servername: isIP(host) === 0 ? host : undefined,
        // Whatever resolver Node would ask, the answer is the address we already checked.
        lookup: (_name, options, callback) => {
          const answer = { address: request.address, family: request.family };
          if (options.all) (callback as (e: null, a: unknown) => void)(null, [answer]);
          else callback(null, answer.address, answer.family);
        },
        signal: request.signal,
      },
      (response) => {
        const encoding = String(response.headers["content-encoding"] ?? "")
          .toLowerCase()
          .trim();
        const decoder =
          encoding === "gzip" || encoding === "deflate"
            ? createUnzip()
            : encoding === "br"
              ? createBrotliDecompress()
              : null;
        const body: AsyncIterable<Uint8Array> = decoder ? response.pipe(decoder) : response;
        decoder?.on("error", () => response.destroy());
        resolve({
          status: response.statusCode ?? 0,
          headers: Object.fromEntries(
            Object.entries(response.headers).map(([name, value]) => [
              name.toLowerCase(),
              Array.isArray(value) ? value.join(", ") : (value ?? ""),
            ]),
          ),
          body,
          destroy: () => {
            decoder?.destroy();
            response.destroy();
          },
        });
      },
    );
    outgoing.on("error", reject);
    outgoing.end();
  });

/* ─── The fetcher ───────────────────────────────────────────────────────────────────────────── */

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function kindOf(contentType: string): SiteContentKind | null {
  if (contentType === "text/html" || contentType === "application/xhtml+xml") return "html";
  if (contentType === "text/css") return "css";
  if (contentType.startsWith("image/")) return "image";
  return null;
}

export interface SiteFetcherOptions {
  resolve?: Resolver;
  transport?: Transport;
  timeoutMs?: number;
  maxRedirects?: number;
}

export function createSiteFetcher(options: SiteFetcherOptions = {}): SiteFetcher {
  const resolve = options.resolve ?? defaultResolver;
  const transport = options.transport ?? httpsTransport;
  const timeoutMs = options.timeoutMs ?? SITE_FETCH_LIMITS.timeoutMs;
  const maxRedirects = options.maxRedirects ?? SITE_FETCH_LIMITS.maxRedirects;

  return {
    async fetch(input, fetchOptions) {
      const controller = new AbortController();
      let timer: NodeJS.Timeout | undefined;
      const expired = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new SiteFetchError("timeout", "The site took too long to answer."));
        }, timeoutMs);
      });
      // A rejection nobody awaits (the call finished first) must not surface.
      expired.catch(() => undefined);
      const within = <T>(work: Promise<T>): Promise<T> => Promise.race([work, expired]);

      try {
        let current = input;
        for (let hop = 0; ; hop++) {
          const target = await within(checkTarget(current, resolve));
          let response: PinnedResponse;
          try {
            response = await within(
              transport({
                url: target.url,
                address: target.address,
                family: target.family,
                headers: REQUEST_HEADERS,
                signal: controller.signal,
              }),
            );
          } catch (error) {
            if (error instanceof SiteFetchError) throw error;
            throw new SiteFetchError("network", "The site could not be reached.");
          }

          if (REDIRECT_STATUSES.has(response.status)) {
            response.destroy();
            const location = response.headers.location;
            if (!location) {
              throw new SiteFetchError("bad_status", "The site redirected without saying where.");
            }
            if (hop >= maxRedirects) {
              throw new SiteFetchError("too_many_redirects", "The site redirected too many times.");
            }
            try {
              current = new URL(location, target.url).toString();
            } catch {
              throw new SiteFetchError(
                "bad_url",
                "The site redirected to an address that is not valid.",
              );
            }
            continue;
          }

          try {
            return await within(readBody(response, target.url, fetchOptions, hop));
          } finally {
            response.destroy();
          }
        }
      } finally {
        clearTimeout(timer);
        controller.abort();
      }
    },
  };
}

async function readBody(
  response: PinnedResponse,
  url: URL,
  options: SiteFetchOptions,
  redirects: number,
): Promise<SiteFetchResult> {
  if (response.status < 200 || response.status >= 300) {
    throw new SiteFetchError("bad_status", `The site answered with status ${response.status}.`);
  }
  const [typePart = "", ...params] = (response.headers["content-type"] ?? "").split(";");
  const contentType = typePart.trim().toLowerCase();
  const charset =
    params
      .map((param) => /^\s*charset\s*=\s*"?([^";\s]+)"?\s*$/i.exec(param)?.[1])
      .find((value) => value !== undefined) ?? null;
  const kind = kindOf(contentType);
  if (kind === null || !options.allow.includes(kind)) {
    throw new SiteFetchError(
      "bad_content_type",
      `The site sent ${contentType || "no content type"}, which is not read.`,
    );
  }
  const declared = Number(response.headers["content-length"] ?? "");
  if (Number.isFinite(declared) && declared > options.maxBytes) {
    throw new SiteFetchError("too_large", "The page is too large to read.");
  }
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for await (const chunk of response.body) {
      total += chunk.byteLength;
      if (total > options.maxBytes) {
        throw new SiteFetchError("too_large", "The page is too large to read.");
      }
      chunks.push(Buffer.from(chunk));
    }
  } catch (error) {
    if (error instanceof SiteFetchError) throw error;
    throw new SiteFetchError("network", "The connection to the site broke while reading it.");
  }
  return {
    url: url.toString(),
    contentType,
    charset,
    kind,
    body: Buffer.concat(chunks),
    redirects,
  };
}

/** A text body as a string, in the charset the server declared (UTF-8 unless it names another). */
export function decodeText(result: SiteFetchResult): string {
  try {
    return new TextDecoder(result.charset?.toLowerCase() || "utf-8").decode(result.body);
  } catch {
    return new TextDecoder("utf-8").decode(result.body);
  }
}
