import { z } from "zod";
import { AI_LOOK_NEGATIVE_TERMS, NO_LETTERING, type VisualCapabilities } from "@enmo/shared";
import { mimeTypeForKey } from "../storage/keys";
import type {
  VisualJobStatus,
  VisualOutput,
  VisualProvider,
  VisualRequest,
  VisualSubmitResult,
} from "./types";

/*
 * HiggsfieldProvider (DESIGN §F), over Higgsfield's REST API through an injected fetch (never the
 * SDK, so tests aim it at a fake server):
 *   POST {baseUrl}/{model}                 → { request_id, status }
 *   GET  {baseUrl}/requests/{id}/status    → { status: queued | in_progress | completed | failed |
 *                                              nsfw | canceled, images?: [{url}], video?: {url} }
 *   POST {baseUrl}/requests/{id}/cancel    (only while the request is still queued)
 * every call carrying `Authorization: Key KEY_ID:KEY_SECRET` and bounded by a per-request timeout.
 * Model ids come from env (HIGGSFIELD_IMAGE_MODEL, HIGGSFIELD_VIDEO_MODEL). Outputs are Higgsfield's
 * public CDN URLs, which the pipeline downloads into our own Storage. Failures are HiggsfieldErrors
 * that say whether the same call may succeed later (timeouts, network errors, 408/425/429/5xx).
 * apps/api/test/fakes/higgsfield.ts serves this contract for the contract and pipeline tests.
 */

export interface HiggsfieldConfig {
  keyId: string | null;
  keySecret: string | null;
  /** HIGGSFIELD_BASE_URL, without a trailing slash (a fake server's URL in tests). */
  baseUrl: string;
  imageModel: string | null;
  videoModel: string | null;
  /** HIGGSFIELD_MAX_IN_FLIGHT: renders the account runs at once; unset, the loop doesn't wait. */
  maxInFlight?: number | null;
}

export interface HiggsfieldProviderOptions extends HiggsfieldConfig {
  fetch: typeof globalThis.fetch;
  /** Per-request timeout. Default 30 s. */
  timeoutMs?: number;
  /** The longest clip the video model renders. Default 10 s. */
  maxVideoSec?: number;
}

export const HIGGSFIELD_DEFAULT_TIMEOUT_MS = 30_000;
export const HIGGSFIELD_DEFAULT_MAX_VIDEO_SEC = 10;

/** A Higgsfield call that failed; `retryable` says whether the same call may succeed later. */
export class HiggsfieldError extends Error {
  override readonly name = "HiggsfieldError";
  /** The HTTP status, when Higgsfield answered at all. */
  readonly status: number | null;
  readonly retryable: boolean;

  constructor(
    message: string,
    options: { status?: number | null; retryable: boolean; cause?: unknown },
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.status = options.status ?? null;
    this.retryable = options.retryable;
  }
}

const SubmitResponse = z.object({ request_id: z.string().min(1) });

const StatusResponse = z.object({
  status: z.string(),
  images: z
    .array(z.object({ url: z.url() }))
    .nullish()
    .transform((images) => images ?? []),
  video: z.object({ url: z.url() }).nullish(),
  error: z.string().nullish(),
});

export class HiggsfieldProvider implements VisualProvider {
  readonly name = "higgsfield" as const;
  readonly options: HiggsfieldProviderOptions;
  readonly maxInFlight: number | undefined;

  constructor(options: HiggsfieldProviderOptions) {
    this.options = options;
    this.maxInFlight = options.maxInFlight ?? undefined;
  }

  /** What it can render: nothing without credentials, else what its configured models render. */
  capabilities(): VisualCapabilities {
    const credentials = Boolean(this.options.keyId && this.options.keySecret);
    const video = credentials && this.options.videoModel !== null;
    return {
      image: credentials && this.options.imageModel !== null,
      video,
      maxVideoSec: video ? this.#maxVideoSec() : 0,
    };
  }

  #maxVideoSec(): number {
    return this.options.maxVideoSec ?? HIGGSFIELD_DEFAULT_MAX_VIDEO_SEC;
  }

  async submit(request: VisualRequest): Promise<VisualSubmitResult> {
    const model = request.kind === "VIDEO" ? this.options.videoModel : this.options.imageModel;
    if (!model) {
      const variable =
        request.kind === "VIDEO" ? "HIGGSFIELD_VIDEO_MODEL" : "HIGGSFIELD_IMAGE_MODEL";
      const message = `Higgsfield cannot render ${request.kind}: ${variable} is not set`;
      throw new HiggsfieldError(message, { retryable: false });
    }
    const path = model
      .split("/")
      .filter((segment) => segment.length > 0)
      .map(encodeURIComponent)
      .join("/");
    const response = await this.#call(
      "submit",
      "POST",
      path,
      requestBody(request, this.#maxVideoSec()),
    );
    const body = await parseJson(response, SubmitResponse, "submit");
    return { jobId: body.request_id, model };
  }

  async status(jobId: string): Promise<VisualJobStatus> {
    const path = `requests/${encodeURIComponent(jobId)}/status`;
    const response = await this.#call("status", "GET", path, null, { notFoundOk: true });
    if (response.status === 404) {
      return { state: "failed", error: `Higgsfield has no request ${jobId}` };
    }
    const status = toJobStatus(await parseJson(response, StatusResponse, "status"));
    const unsafe = status.outputs?.find((candidate) => !this.#fetchable(candidate.url));
    if (unsafe) {
      return {
        state: "failed",
        error: `Higgsfield answered with an output that isn't an https URL: ${unsafe.url.slice(0, 200)}`,
      };
    }
    return status;
  }

  /**
   * Whether an output URL is one we download: https (Higgsfield's CDN), or plain http only on the
   * plain-http base URL's own origin (a local stand-in, as in the tests). Anything else (another
   * scheme, or plain http to any host, internal ones included) is never fetched into our Storage.
   */
  #fetchable(url: string): boolean {
    const target = new URL(url);
    if (target.protocol === "https:") return true;
    const base = new URL(this.options.baseUrl);
    return base.protocol === "http:" && target.origin === base.origin;
  }

  /** Best effort: a request that already started or finished can't be cancelled, and that's fine. */
  async cancel(jobId: string): Promise<void> {
    await this.#call("cancel", "POST", `requests/${encodeURIComponent(jobId)}/cancel`, null, {
      notCancellableOk: true,
    });
  }

  async #call(
    operation: string,
    method: "GET" | "POST",
    path: string,
    body: Record<string, unknown> | null,
    accept: { notFoundOk?: boolean; notCancellableOk?: boolean } = {},
  ): Promise<Response> {
    const { keyId, keySecret } = this.options;
    if (!keyId || !keySecret) {
      throw new HiggsfieldError(
        "HiggsfieldProvider needs HIGGSFIELD_CREDENTIALS (or HIGGSFIELD_KEY_ID and HIGGSFIELD_KEY_SECRET)",
        { retryable: false },
      );
    }
    const timeoutMs = this.options.timeoutMs ?? HIGGSFIELD_DEFAULT_TIMEOUT_MS;
    const url = `${this.options.baseUrl.replace(/\/+$/, "")}/${path}`;
    let response: Response;
    try {
      response = await this.options.fetch(url, {
        method,
        headers: {
          Authorization: `Key ${keyId}:${keySecret}`,
          Accept: "application/json",
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const timedOut = error instanceof Error && error.name === "TimeoutError";
      throw new HiggsfieldError(
        timedOut
          ? `Higgsfield ${operation} timed out after ${timeoutMs} ms`
          : `Higgsfield ${operation} failed: ${error instanceof Error ? error.message : String(error)}`,
        { retryable: true, cause: error },
      );
    }

    if (response.ok) return response;
    if (response.status === 404 && accept.notFoundOk) return response;
    // Higgsfield answers 400 for a request that is already running or done; 404 once it's gone.
    if (accept.notCancellableOk && [400, 404, 409, 422].includes(response.status)) return response;
    const detail = (await response.text().catch(() => "")).trim().slice(0, 300);
    throw new HiggsfieldError(
      `Higgsfield ${operation} answered ${response.status}${detail ? `: ${detail}` : ""}`,
      { status: response.status, retryable: isRetryableStatus(response.status) },
    );
  }
}

/**
 * The model input: prompt, aspect ratio and the optional negative prompt, seed, clip length (whole
 * seconds, within the model's longest clip) and source image. The Visual Director writes the
 * post's shared look into every prompt; the brand's style keywords and avoid list, and Enmo's
 * terms for the generated look (AI_LOOK_NEGATIVE_TERMS), are added where a prompt left one out,
 * so every render of the client carries them, whichever shot or Vault
 * regenerate asked for it. The aspect ratio and seed are fitted to what Higgsfield's models accept
 * (see higgsfieldAspectRatio and higgsfieldSeed); anything else is refused with a 422.
 */
function requestBody(request: VisualRequest, maxVideoSec: number): Record<string, unknown> {
  const { keywords, avoid } = request.brand.tokens;
  const negativePrompt = [
    request.negativePrompt?.trim() ?? "",
    ...missingTerms(request.negativePrompt ?? "", [...avoid, ...AI_LOOK_NEGATIVE_TERMS]),
  ]
    .filter((part) => part.length > 0)
    .join(", ");
  return {
    prompt: withoutLettering(withStyleKeywords(request.prompt, keywords)),
    aspect_ratio: higgsfieldAspectRatio(request.aspectRatio),
    ...(negativePrompt ? { negative_prompt: negativePrompt } : {}),
    ...(request.seed === null ? {} : { seed: higgsfieldSeed(request.seed) }),
    ...(request.kind === "VIDEO" && request.durationSec !== null
      ? { duration: clipSeconds(request.durationSec, maxVideoSec) }
      : {}),
    ...(request.referenceImageUrl
      ? { input_images: [{ type: "image_url", image_url: request.referenceImageUrl }] }
      : {}),
  };
}

/**
 * Higgsfield's models have no 4:5 (SOUL V2 takes 9:16, 16:9, 4:3, 3:4, 1:1, 2:3 and 3:2), so a
 * 4:5 shot renders at 3:4, the nearest taller ratio, and the Adapter crops it to 4:5 like any
 * other master.
 */
function higgsfieldAspectRatio(aspectRatio: VisualRequest["aspectRatio"]): string {
  return aspectRatio === "4:5" ? "3:4" : aspectRatio;
}

/** Higgsfield's largest seed. SOUL V2 takes 1 to 1,000,000; the Visual Director's go to 2^32 - 1. */
export const HIGGSFIELD_MAX_SEED = 1_000_000;

/**
 * The shot's seed as Higgsfield takes it: 1..HIGGSFIELD_MAX_SEED as it is (so the seed a take shows
 * is the one it rendered with), 0 as the largest, and larger seeds folded into range, so one seed
 * still means one look.
 */
export function higgsfieldSeed(seed: number): number {
  return seed === 0 ? HIGGSFIELD_MAX_SEED : ((seed - 1) % HIGGSFIELD_MAX_SEED) + 1;
}

/** The prompt, with the brand's style keywords it doesn't already mention appended. */
function withStyleKeywords(prompt: string, keywords: readonly string[]): string {
  const base = prompt.trim();
  const missing = missingTerms(base, keywords);
  if (missing.length === 0) return base;
  const joiner = /[.!?]$/.test(base) ? " " : ". ";
  return `${base}${joiner}Style: ${missing.join(", ")}.`;
}

/** The prompt, ending with NO_LETTERING (once): the words go over the image later. */
function withoutLettering(prompt: string): string {
  if (prompt.includes(NO_LETTERING)) return prompt;
  const joiner = /[.!?]$/.test(prompt) ? " " : ". ";
  return `${prompt}${joiner}${NO_LETTERING}`;
}

/** The terms `text` doesn't contain yet (case-insensitive), without duplicates, in order. */
function missingTerms(text: string, terms: readonly string[]): string[] {
  const haystack = text.toLowerCase();
  const seen = new Set<string>();
  return terms.flatMap((raw) => {
    const term = raw.trim();
    const key = term.toLowerCase();
    if (!term || seen.has(key) || haystack.includes(key)) return [];
    seen.add(key);
    return [term];
  });
}

/** Higgsfield takes whole seconds: the scene rounded up, but never past the longest clip. */
function clipSeconds(durationSec: number, maxVideoSec: number): number {
  return Math.max(1, Math.min(Math.ceil(durationSec), Math.floor(maxVideoSec) || 1));
}

function toJobStatus(body: z.output<typeof StatusResponse>): VisualJobStatus {
  switch (body.status) {
    case "queued":
      return { state: "queued" };
    case "in_progress":
      return { state: "running" };
    case "completed": {
      // The render first; a video's still frames, if any, after it (VisualJobStatus.outputs).
      const outputs: VisualOutput[] = [
        ...(body.video ? [output(body.video.url, "video/mp4")] : []),
        ...body.images.map((image) => output(image.url, "image/png")),
      ];
      return outputs.length > 0
        ? { state: "succeeded", outputs }
        : { state: "failed", error: "Higgsfield completed the request without any output" };
    }
    case "failed":
      return { state: "failed", error: body.error ?? "Higgsfield failed to render the request" };
    case "nsfw":
      return {
        state: "rejected",
        error: body.error ?? "Higgsfield's content filter rejected the render (nsfw)",
      };
    case "canceled":
    case "cancelled":
      return { state: "failed", error: "The Higgsfield request was cancelled" };
    default:
      throw new HiggsfieldError(`Higgsfield status answered an unknown status "${body.status}"`, {
        retryable: false,
      });
  }
}

/** The output's type from its URL's extension, or the kind's usual type when it has none. */
function output(url: string, fallback: string): VisualOutput {
  const fromPath = mimeTypeForKey(new URL(url).pathname);
  return { url, mimeType: fromPath === "application/octet-stream" ? fallback : fromPath };
}

async function parseJson<T extends z.ZodType>(
  response: Response,
  schema: T,
  operation: string,
): Promise<z.output<T>> {
  const text = await response.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    throw new HiggsfieldError(`Higgsfield ${operation} answered with invalid JSON`, {
      status: response.status,
      retryable: true,
      cause: error,
    });
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    throw new HiggsfieldError(
      `Higgsfield ${operation} answered an unexpected body: ${z.prettifyError(parsed.error)}`,
      { status: response.status, retryable: false },
    );
  }
  return parsed.data;
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 425 || status === 429 || status >= 500;
}
