import { z } from "zod";

/*
 * The one HTTP path to TikTok's Open API for the publisher and OAuth: an injected fetch with a
 * per-request timeout, and TikTok's two answer shapes parsed into typed errors:
 *   - the Content Posting and user APIs wrap everything in `{data, error: {code, message, log_id}}`,
 *     error.code "ok" on success (whatever the HTTP status says);
 *   - the OAuth token endpoint answers flat: `{access_token, …}`, or `{error, error_description,
 *     log_id}` when it refuses.
 * Access tokens travel as `Authorization: Bearer`, app secrets and refresh tokens in form bodies,
 * so no credential lands in a URL, a log line or an error message. Callers turn these errors into
 * their own (PublishError, OAuthError).
 */

export const TIKTOK_DEFAULT_TIMEOUT_MS = 30_000;

/** TikTok's error object in the posting and user APIs' envelope. */
const EnvelopeError = z.looseObject({
  code: z.string(),
  message: z.string().optional(),
  log_id: z.string().optional(),
});

/** The OAuth endpoint's refusal: a flat error string. */
const OAuthRefusal = z.looseObject({
  error: z.string().min(1),
  error_description: z.string().optional(),
  log_id: z.string().optional(),
});

/** TikTok answered with an error code ("access_token_invalid", "rate_limit_exceeded", …). */
export class TikTokApiError extends Error {
  override readonly name = "TikTokApiError";
  /** The HTTP status (TikTok sometimes refuses with a 200). */
  readonly status: number;
  /** TikTok's error code: error.code in the envelope, `error` from the OAuth endpoint. */
  readonly code: string;
  /** TikTok's own wording, when it gave one. */
  readonly detail: string | null;
  readonly logId: string | null;

  constructor(
    message: string,
    detail: { status: number; code: string; detail?: string | null; logId?: string | null },
  ) {
    super(message);
    this.status = detail.status;
    this.code = detail.code;
    this.detail = detail.detail ?? null;
    this.logId = detail.logId ?? null;
  }
}

/** TikTok couldn't be reached or answered unreadably: DNS, reset, timeout, a non-JSON error. */
export class TikTokTransportError extends Error {
  override readonly name = "TikTokTransportError";
  readonly status: number | null;
  readonly timedOut: boolean;

  constructor(
    message: string,
    options: { status?: number | null; timedOut?: boolean; cause?: unknown } = {},
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.status = options.status ?? null;
    this.timedOut = options.timedOut ?? false;
  }
}

/**
 * TikTok answered 2xx with a body the caller can't use (no publish_id, not JSON). Not retried: the
 * call may well have taken effect, and repeating an init could post twice.
 */
export class TikTokResponseError extends Error {
  override readonly name = "TikTokResponseError";
}

export type TikTokError = TikTokApiError | TikTokTransportError | TikTokResponseError;

export function isTikTokError(error: unknown): error is TikTokError {
  return (
    error instanceof TikTokApiError ||
    error instanceof TikTokTransportError ||
    error instanceof TikTokResponseError
  );
}

export interface TikTokRequest {
  method: "GET" | "POST";
  url: string;
  /** An access token, sent as `Authorization: Bearer <token>`. */
  token?: string;
  /** A JSON body (the posting API). */
  json?: Readonly<Record<string, unknown>>;
  /** A form body (the OAuth token endpoint). */
  form?: Readonly<Record<string, string>>;
}

export interface TikTokClientOptions {
  fetch: typeof globalThis.fetch;
  timeoutMs?: number;
}

/** `POST /v2/post/publish/video/init/`: what an error message may say about a call (no query). */
function describe(request: TikTokRequest): string {
  return `${request.method} ${new URL(request.url).pathname}`;
}

function refusalMessage(call: string, code: string, detail: string | undefined): string {
  return `TikTok refused ${call} (${code})${detail ? `: ${detail}` : ""}`;
}

type Answer = { status: number; ok: boolean; body: unknown };

export class TikTokClient {
  readonly #options: TikTokClientOptions;

  constructor(options: TikTokClientOptions) {
    this.#options = options;
  }

  /**
   * A posting or user API call: the envelope's `data` parsed with `schema` once error.code is
   * "ok"; throws a TikTokError otherwise.
   */
  async envelope<T extends z.ZodType>(request: TikTokRequest, schema: T): Promise<z.output<T>> {
    const call = describe(request);
    const answer = await this.#send(request, call);
    const error = z.object({ error: EnvelopeError }).safeParse(answer.body);
    if (error.success && error.data.error.code !== "ok") {
      const { code, message, log_id: logId } = error.data.error;
      throw new TikTokApiError(refusalMessage(call, code, message), {
        status: answer.status,
        code,
        detail: message || null,
        logId: logId ?? null,
      });
    }
    if (!answer.ok) {
      throw new TikTokTransportError(`TikTok answered ${call} with HTTP ${answer.status}`, {
        status: answer.status,
      });
    }
    const body = answer.body as { data?: unknown } | null;
    const data = schema.safeParse(body?.data);
    if (!data.success) throw unexpected(call, data.error, "data");
    return data.data;
  }

  /**
   * An OAuth token call: the flat body parsed with `schema`. A refusal (`{error: "invalid_grant",
   * …}`, or the envelope some gateways answer with) throws TikTokApiError.
   */
  async oauth<T extends z.ZodType>(request: TikTokRequest, schema: T): Promise<z.output<T>> {
    const call = describe(request);
    const answer = await this.#send(request, call);
    const refusal = OAuthRefusal.safeParse(answer.body);
    if (refusal.success) {
      const { error: code, error_description: detail, log_id: logId } = refusal.data;
      throw new TikTokApiError(refusalMessage(call, code, detail), {
        status: answer.status,
        code,
        detail: detail || null,
        logId: logId ?? null,
      });
    }
    const wrapped = z.object({ error: EnvelopeError }).safeParse(answer.body);
    if (wrapped.success && wrapped.data.error.code !== "ok") {
      const { code, message, log_id: logId } = wrapped.data.error;
      throw new TikTokApiError(refusalMessage(call, code, message), {
        status: answer.status,
        code,
        detail: message || null,
        logId: logId ?? null,
      });
    }
    if (!answer.ok) {
      throw new TikTokTransportError(`TikTok answered ${call} with HTTP ${answer.status}`, {
        status: answer.status,
      });
    }
    const parsed = schema.safeParse(answer.body);
    if (!parsed.success) throw unexpected(call, parsed.error);
    return parsed.data;
  }

  async #send(request: TikTokRequest, call: string): Promise<Answer> {
    const timeoutMs = this.#options.timeoutMs ?? TIKTOK_DEFAULT_TIMEOUT_MS;
    const headers: Record<string, string> = { Accept: "application/json" };
    if (request.token !== undefined) headers.Authorization = `Bearer ${request.token}`;
    let body: string | undefined;
    if (request.json) {
      headers["Content-Type"] = "application/json; charset=UTF-8";
      body = JSON.stringify(request.json);
    } else if (request.form) {
      headers["Content-Type"] = "application/x-www-form-urlencoded";
      body = new URLSearchParams(request.form).toString();
    }

    let response: Response;
    try {
      response = await this.#options.fetch(request.url, {
        method: request.method,
        headers,
        ...(body === undefined ? {} : { body }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const timedOut = error instanceof Error && error.name === "TimeoutError";
      throw new TikTokTransportError(
        timedOut
          ? `TikTok did not answer ${call} within ${timeoutMs} ms`
          : `TikTok could not be reached for ${call}: ${error instanceof Error ? error.message : String(error)}`,
        { timedOut, cause: error },
      );
    }

    const text = await response.text().catch(() => "");
    let parsed: unknown;
    try {
      parsed = text ? JSON.parse(text, keepLargeIntegers) : null;
    } catch {
      if (response.ok) {
        throw new TikTokResponseError(`TikTok answered ${call} with a body that isn't JSON`);
      }
      throw new TikTokTransportError(`TikTok answered ${call} with HTTP ${response.status}`, {
        status: response.status,
      });
    }
    return { status: response.status, ok: response.ok, body: parsed };
  }
}

/**
 * TikTok's post ids are int64 JSON numbers (publicaly_available_post_id), which a double can't
 * hold: an integer past 2^53 keeps the digits TikTok sent, as a string.
 */
function keepLargeIntegers(
  this: unknown,
  _key: string,
  value: unknown,
  context?: { source?: string },
): unknown {
  if (typeof value === "number" && Number.isInteger(value) && !Number.isSafeInteger(value)) {
    return context?.source ?? value;
  }
  return value;
}

function unexpected(call: string, error: z.ZodError, root?: string): TikTokResponseError {
  const issue = error.issues[0];
  const path = [...(root ? [root] : []), ...(issue?.path ?? []).map(String)];
  const where = path.length > 0 ? ` at ${path.join(".")}` : "";
  return new TikTokResponseError(
    `TikTok answered ${call} unexpectedly${where}: ${issue?.message ?? "invalid body"}`,
  );
}
