/*
 * Why a live metrics read failed, which decides what the metrics pull does next:
 * - AUTH: the platform no longer honours the account's token; the account goes through the
 *   account-expiry path (a TikTok token is renewed first), and nothing is retried until then
 * - PERMISSION: the token works but lacks the insights scope (instagram_manage_insights,
 *   read_insights, video.list); publishing is unaffected, so the account is left as it is
 * - NOT_FOUND: the platform has no such media (deleted, or a TikTok post without a public id)
 * - RATE_LIMITED, UNAVAILABLE: retried
 * - REJECTED: any other refusal
 * - NOT_CONFIGURED: a live provider asked without an account to read through
 * Reads never change anything at the platform, so a retry is always safe; only the codes a retry
 * can get past are marked retryable.
 */

export type MetricsErrorCode =
  | "AUTH"
  | "PERMISSION"
  | "NOT_FOUND"
  | "RATE_LIMITED"
  | "UNAVAILABLE"
  | "REJECTED"
  | "NOT_CONFIGURED";

const RETRYABLE: ReadonlySet<MetricsErrorCode> = new Set(["RATE_LIMITED", "UNAVAILABLE"]);

export class MetricsError extends Error {
  override readonly name = "MetricsError";
  readonly code: MetricsErrorCode;
  /** Whether the same read may succeed later without anyone changing anything. */
  readonly retryable: boolean;
  /** The platform's HTTP status, when it answered at all. */
  readonly status: number | null;

  constructor(
    code: MetricsErrorCode,
    message: string,
    options: { status?: number | null; cause?: unknown } = {},
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.code = code;
    this.retryable = RETRYABLE.has(code);
    this.status = options.status ?? null;
  }
}

export function isMetricsError(error: unknown): error is MetricsError {
  return error instanceof MetricsError;
}
