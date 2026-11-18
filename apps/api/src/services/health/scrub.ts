/*
 * Free text the health list keeps or shows (a failed job's reason in the queue report, what the
 * start file printed) passes through here first: what is shaped like a credential, an address or
 * an e-mail is replaced, and the rest is cut to a fixed length. An error string is written by
 * whatever failed, so it is treated as able to carry a secret even though none has been seen
 * doing so.
 *
 * This removes shapes, not meaning, and not every shape:
 *   - a provider's error that quotes the text it was sent still reads as that text afterwards;
 *   - a secret shorter than 40 characters that stands alone (no key before it, not in an address)
 *     looks like any id and is left;
 *   - a long base64 secret that contains "/" looks like a file path and is left.
 * So scrubbed text is shown only where the reader may read the work itself (Admin), and nothing
 * that has to stay free of what people wrote is built from it.
 *
 * Ids and names that code puts in a record are not passed through here: an id is long and
 * random-looking, which is exactly what a key looks like.
 */

const REDACTED = "[redacted]";

/** File endings that are not top-level domains: "server.js:42" is a line of code, not a host. */
const FILE_ENDINGS = "js|mjs|cjs|ts|tsx|jsx|json|prisma|sql|md|css|html|map|yml|yaml|log|txt|sh|py";

const PATTERNS: readonly [RegExp, string][] = [
  // postgres://user:pass@host/db, redis://:pass@host, any scheme with credentials before the host
  [/\b[a-z][a-z0-9+.-]*:\/\/[^\s/@]*:[^\s/@]*@[^\s"'<>]+/gi, `${REDACTED} address`],
  // database and queue addresses even without a password: they name internal hosts
  [
    /\b(?:postgres(?:ql)?|rediss?|mongodb(?:\+srv)?|amqps?):\/\/[^\s"'<>]+/gi,
    `${REDACTED} address`,
  ],
  // e-mail addresses
  [/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+\b/g, `${REDACTED} email`],
  // "Can't reach database server at `db.internal:5432`", "getaddrinfo ENOTFOUND db.internal"
  [/(\bserver at\s+)`?[^\s`'"]+`?/gi, `$1${REDACTED} host`],
  [/\b(ENOTFOUND|EAI_AGAIN)\s+[A-Za-z0-9.-]+/g, `$1 ${REDACTED} host`],
  // host:port (not a file and its line) and bare IPv4 addresses
  [
    new RegExp(`\\b(?:[a-z0-9-]+\\.)+(?!(?:${FILE_ENDINGS}):)[a-z]{2,}:\\d{2,5}\\b`, "gi"),
    `${REDACTED} host`,
  ],
  [/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d{2,5})?\b/g, `${REDACTED} host`],
  // An Authorization header, whatever its scheme and however short what follows it
  [/(\bauthorization["']?\s*[:=]\s*["']?)(?:[A-Za-z]+\s+)?[^\s"',;]+/gi, `$1${REDACTED}`],
  // "Bearer …" and "Basic …" on their own. Written as a header writes them (a capital), anything
  // long after them is a credential. In lower case they are also ordinary words, so what follows
  // must look like a token (a digit or a capital in it): "a basic assembly" stays.
  [/\b(Bearer|BEARER|Basic|BASIC)\s+[A-Za-z0-9._~+/=-]{16,}/g, `$1 ${REDACTED}`],
  [/\b(bearer|basic)\s+(?=[A-Za-z0-9._~+/=-]*[0-9A-Z])[A-Za-z0-9._~+/=-]{16,}/g, `$1 ${REDACTED}`],
  // provider keys by their prefix
  [/\bsk-[A-Za-z0-9_-]{12,}/g, REDACTED],
  // a bot token: digits, a colon, a long secret
  [/\b\d{6,}:[A-Za-z0-9_-]{30,}\b/g, REDACTED],
  // JSON Web Tokens
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/g, REDACTED],
  // key=value pairs whose key says it is a secret (env dumps, JSON). "token" but not "tokens":
  // max_tokens and inputTokens are counts.
  [
    /(["']?\b[A-Za-z0-9_.-]*(?:secret|token(?!s)|password|passwd|pwd|api[_-]?key|access[_-]?key|credential)[A-Za-z0-9_.-]*["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;&"'}]+)/gi,
    `$1${REDACTED}`,
  ],
  // query-string secrets with short names
  [/([?&](?:key|pass|sig|signature|code)=)[^\s&"'<>]+/gi, `$1${REDACTED}`],
  // long runs of hex or of url-safe base64: keys, hashes, signed blobs. No "/" in the run, so a
  // file path is left alone.
  [/\b[A-Fa-f0-9]{32,}\b/g, REDACTED],
  [/\b[A-Za-z0-9+_-]{40,}={0,2}/g, REDACTED],
];

/** `text` without what is shaped like a credential or an address, cut to `max` characters. */
export function scrub(text: string, max = 500): string {
  let out = text;
  for (const [pattern, replacement] of PATTERNS) out = out.replace(pattern, replacement);
  out = out.replace(/\s+/g, " ").trim();
  return out.length > max ? `${out.slice(0, max - 1)}…` : out;
}

/** The end of `text`, scrubbed first: a credential cut in half would no longer look like one. */
export function scrubTail(text: string, max = 300): string {
  const clean = scrub(text, Number.MAX_SAFE_INTEGER);
  return clean.length > max ? `…${clean.slice(-max)}` : clean;
}

/** The message of whatever was thrown, scrubbed. */
export function scrubError(error: unknown, max = 500): string {
  const message =
    error instanceof Error ? error.message : typeof error === "string" ? error : String(error);
  return scrub(message, max);
}
