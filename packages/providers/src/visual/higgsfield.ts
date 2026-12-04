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
  /**
   * HIGGSFIELD_IMAGE_QUALITY, for models with quality tiers (Marketing Studio: low, medium, high,
   * xhigh, max). Unset: "high".
   */
  imageQuality?: string | null;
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

const UploadUrlResponse = z.object({
  public_url: z.url(),
  upload_url: z.url(),
  upload_headers: z.record(z.string(), z.string()).nullish(),
});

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
  readonly editsPictures: boolean;

  constructor(options: HiggsfieldProviderOptions) {
    this.options = options;
    this.maxInFlight = options.maxInFlight ?? undefined;
    this.editsPictures = options.imageModel ? readsReferences(options.imageModel) : false;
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
    if (this.options.maxVideoSec !== undefined) return this.options.maxVideoSec;
    const video = this.options.videoModel;
    return video ? videoLimits(video).maxSec : HIGGSFIELD_DEFAULT_MAX_VIDEO_SEC;
  }

  /** Whether VIDEO takes are a still from the image model that the video model then animates. */
  #animatesStills(): boolean {
    const video = this.options.videoModel;
    return Boolean(video && this.options.imageModel && isImageToVideo(video));
  }

  async submit(request: VisualRequest): Promise<VisualSubmitResult> {
    if (request.kind === "VIDEO" && this.#animatesStills())
      return this.#submitStillToAnimate(request);
    const model = request.kind === "VIDEO" ? this.options.videoModel : this.options.imageModel;
    if (!model) {
      const variable =
        request.kind === "VIDEO" ? "HIGGSFIELD_VIDEO_MODEL" : "HIGGSFIELD_IMAGE_MODEL";
      const message = `Higgsfield cannot render ${request.kind}: ${variable} is not set`;
      throw new HiggsfieldError(message, { retryable: false });
    }
    const withReferences = await this.#withUploadedReferences(model, request);
    const body = requestBody(model, withReferences, this.#maxVideoSec(), this.#quality());
    return { jobId: await this.#submitTo(model, body), model };
  }

  /**
   * The request with its reference photos uploaded to Higgsfield's temporary storage (POST
   * /files/generate-upload-url, then a PUT to the presigned URL without our credentials) and added
   * as public URLs, for the models that read references. Others get the request as it is.
   */
  async #withUploadedReferences(model: string, request: VisualRequest): Promise<VisualRequest> {
    const images = request.referenceImages ?? [];
    if (images.length === 0 || !readsReferences(model)) return request;
    const urls: string[] = [];
    for (const image of images) {
      const response = await this.#call("upload", "POST", "files/generate-upload-url", {
        content_type: image.mimeType,
      });
      const target = await parseJson(response, UploadUrlResponse, "upload");
      let put: Response;
      try {
        put = await this.options.fetch(target.upload_url, {
          method: "PUT",
          headers: { "Content-Type": image.mimeType, ...(target.upload_headers ?? {}) },
          body: image.bytes,
          signal: AbortSignal.timeout(this.options.timeoutMs ?? HIGGSFIELD_DEFAULT_TIMEOUT_MS),
        });
      } catch (error) {
        throw new HiggsfieldError("Higgsfield upload failed: the reference photo didn't send", {
          retryable: true,
          cause: error,
        });
      }
      if (!put.ok) {
        throw new HiggsfieldError(`Higgsfield upload answered ${put.status}`, {
          status: put.status,
          retryable: isRetryableStatus(put.status),
        });
      }
      urls.push(target.public_url);
    }
    return { ...request, referenceImageUrls: [...(request.referenceImageUrls ?? []), ...urls] };
  }

  #quality(): string {
    return this.options.imageQuality?.trim() || "high";
  }

  async #submitTo(
    model: string,
    body: Record<string, unknown>,
    idempotencyKey?: string,
  ): Promise<string> {
    const path = model
      .split("/")
      .filter((segment) => segment.length > 0)
      .map(encodeURIComponent)
      .join("/");
    const response = await this.#call("submit", "POST", path, body, {}, idempotencyKey);
    return (await parseJson(response, SubmitResponse, "submit")).request_id;
  }

  /**
   * Stage one of an animated take: the still, from the image model. The job id carries what stage
   * two needs (the clip length and the motion), so status() can start the animation once the
   * still is done; see StagedJob.
   */
  async #submitStillToAnimate(request: VisualRequest): Promise<VisualSubmitResult> {
    const imageModel = this.options.imageModel as string;
    const videoModel = this.options.videoModel as string;
    const still = await this.#withUploadedReferences(imageModel, {
      ...request,
      kind: "IMAGE",
      durationSec: null,
    });
    const stillId = await this.#submitTo(
      imageModel,
      requestBody(imageModel, still, this.#maxVideoSec(), this.#quality()),
    );
    const seconds = clipSeconds(request.durationSec ?? 5, videoModel, this.#maxVideoSec());
    const motion = motionPrompt(request);
    return { jobId: stagedJobId({ stage: 1, stillId, seconds, motion }), model: videoModel };
  }

  async status(jobId: string): Promise<VisualJobStatus> {
    const staged = parseStagedJobId(jobId);
    if (staged?.stage === 1) return this.#stillStatus(staged);
    if (staged?.stage === 2) {
      const video = await this.#requestStatus(staged.videoId);
      if (video.state !== "succeeded") return video;
      // The clip first, then the still it was animated from: the take's poster and review image.
      return {
        ...video,
        outputs: [...(video.outputs ?? []), output(staged.stillUrl, "image/png")],
      };
    }
    return this.#requestStatus(jobId);
  }

  /** Stage one: while the still renders, the job is running; once it's done, animate it. */
  async #stillStatus(job: StageOne): Promise<VisualJobStatus> {
    const still = await this.#requestStatus(job.stillId);
    if (still.state !== "succeeded") return still;
    const stillUrl = still.outputs?.find((candidate) =>
      candidate.mimeType.startsWith("image/"),
    )?.url;
    if (!stillUrl) return { state: "failed", error: "Higgsfield made the still without an image" };
    const videoModel = this.options.videoModel as string;
    // The same still is never animated twice, even if this poll runs again.
    const videoId = await this.#submitTo(
      videoModel,
      imageToVideoBody(videoModel, stillUrl, job.motion, job.seconds),
      `enmo-animate-${job.stillId}`,
    );
    return { state: "running", continueAs: stagedJobId({ stage: 2, videoId, stillUrl }) };
  }

  async #requestStatus(jobId: string): Promise<VisualJobStatus> {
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
    const staged = parseStagedJobId(jobId);
    const requestId =
      staged?.stage === 1 ? staged.stillId : staged?.stage === 2 ? staged.videoId : jobId;
    await this.#call("cancel", "POST", `requests/${encodeURIComponent(requestId)}/cancel`, null, {
      notCancellableOk: true,
    });
  }

  async #call(
    operation: string,
    method: "GET" | "POST",
    path: string,
    body: Record<string, unknown> | null,
    accept: { notFoundOk?: boolean; notCancellableOk?: boolean } = {},
    idempotencyKey?: string,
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
          ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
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
 * The model input, as the model's own schema takes it (docs.higgsfield.ai, 30 Nov 2026). Higgsfield
 * accepts unknown fields and drops them silently, so each family is sent only what it reads:
 *   - SOUL V2 (higgsfield-ai/soul/v2/...): prompt, aspect ratio, the 1080p tier (720p is its
 *     default), seed. No negative prompt and no reference image.
 *   - Marketing Studio (marketing-studio/image...) and Grok Image 2: prompt, aspect ratio, a 2k
 *     tier, a quality tier, and up to 16 (10) reference images. No negative prompt, no seed.
 *   - Anything else keeps the generic input: the negative prompt, seed, clip length and source
 *     image, with the brand's style keywords and NO_LETTERING added where the prompt left them out.
 * The models that take no negative prompt get nothing that names text or letters: the prompt
 * names only what should be in the picture, because naming lettering is how they draw it.
 */
function requestBody(
  model: string,
  request: VisualRequest,
  maxVideoSec: number,
  quality: string,
): Record<string, unknown> {
  const prompt = request.prompt.trim();
  const references = referenceUrls(request);
  switch (modelFamily(model)) {
    case "soul":
      return {
        prompt,
        aspect_ratio: higgsfieldAspectRatio(request.aspectRatio),
        resolution: "1080p",
        enhance_prompt: false,
        batch_size: 1,
        ...(request.seed === null ? {} : { seed: higgsfieldSeed(request.seed) }),
      };
    case "marketing-studio":
      return {
        prompt,
        aspect_ratio: higgsfieldAspectRatio(request.aspectRatio),
        resolution: "2k",
        quality,
        enhance_prompt: false,
        ...(references.length > 0 ? { image_urls: references.slice(0, 16) } : {}),
      };
    case "grok":
      return {
        prompt,
        aspect_ratio: higgsfieldAspectRatio(request.aspectRatio),
        resolution: "2k",
        quality: "medium",
        ...(references.length > 0 ? { image_urls: references.slice(0, 10) } : {}),
      };
    case "image-to-video":
      // A source image is required; the animated path (submit) supplies the still.
      return imageToVideoBody(
        model,
        request.referenceImageUrl ?? "",
        motionPrompt(request),
        clipSeconds(request.durationSec ?? 5, model, maxVideoSec),
      );
    case "generic":
      return genericBody(request, maxVideoSec);
  }
}

function genericBody(request: VisualRequest, maxVideoSec: number): Record<string, unknown> {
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
      ? {
          duration: Math.max(
            1,
            Math.min(Math.ceil(request.durationSec), Math.floor(maxVideoSec) || 1),
          ),
        }
      : {}),
    ...(request.referenceImageUrl
      ? { input_images: [{ type: "image_url", image_url: request.referenceImageUrl }] }
      : {}),
  };
}

/** The image-to-video input: the still is the clip's first frame; the prompt says how it moves. */
function imageToVideoBody(
  model: string,
  imageUrl: string,
  motion: string,
  seconds: number,
): Record<string, unknown> {
  const kling = model.replace(/^\/+/, "").startsWith("kling-video/");
  return {
    prompt: motion,
    image_url: imageUrl,
    duration: seconds,
    // ENMO lays its own music bed under the reel; the model's sound would fight it.
    ...(kling ? { sound: "off", cfg_scale: 0.5 } : {}),
  };
}

type ModelFamily = "soul" | "marketing-studio" | "grok" | "image-to-video" | "generic";

/** Which input schema a model id takes (see requestBody). */
export function modelFamily(model: string): ModelFamily {
  const id = model.replace(/^\/+/, "");
  if (id.startsWith("higgsfield-ai/soul/v2")) return "soul";
  if (id.startsWith("marketing-studio/image")) return "marketing-studio";
  if (id.startsWith("xai/grok-imagine-image")) return "grok";
  if (isImageToVideo(id)) return "image-to-video";
  return "generic";
}

/** The image models that are given reference pictures (image_urls) and work from them. */
function readsReferences(model: string): boolean {
  const family = modelFamily(model);
  return family === "marketing-studio" || family === "grok";
}

function isImageToVideo(model: string): boolean {
  return /\/image-to-video$/.test(model.replace(/\/+$/, ""));
}

/** The clip lengths a video model takes, in whole seconds. */
function videoLimits(model: string): { minSec: number; maxSec: number; steps: number[] | null } {
  const id = model.replace(/^\/+/, "");
  if (id.startsWith("kling-video/v3")) return { minSec: 3, maxSec: 15, steps: null };
  if (id.startsWith("kling-video/")) return { minSec: 5, maxSec: 10, steps: [5, 10] };
  return { minSec: 1, maxSec: HIGGSFIELD_DEFAULT_MAX_VIDEO_SEC, steps: null };
}

/** The scene's length as the model takes it: rounded up, within the model's limits. */
function clipSeconds(durationSec: number, model: string, maxVideoSec: number): number {
  const limits = videoLimits(model);
  const max = Math.max(
    limits.minSec,
    Math.min(limits.maxSec, Math.floor(maxVideoSec) || limits.maxSec),
  );
  const wanted = Math.min(max, Math.max(limits.minSec, Math.ceil(durationSec)));
  if (!limits.steps) return wanted;
  return limits.steps.find((step) => step >= wanted) ?? limits.steps[limits.steps.length - 1]!;
}

/** What the clip does: the shot's camera note, else a slow push on the still. */
function motionPrompt(request: VisualRequest): string {
  const note = request.motionNote?.trim();
  const base = note && note.length > 0 ? note : "Slow, steady push in on the scene";
  return `${base.replace(/[.\s]+$/u, "")}. Natural, physically plausible movement; the scene and its subject stay as they are in the first frame.`.slice(
    0,
    2400,
  );
}

function referenceUrls(request: VisualRequest): string[] {
  return [
    ...(request.referenceImageUrl ? [request.referenceImageUrl] : []),
    ...(request.referenceImageUrls ?? []),
  ].filter((url, index, all) => url.length > 0 && all.indexOf(url) === index);
}

/*
 * An animated take is two Higgsfield requests, and its job id says which one is pending:
 *   s1.<still request id>.<clip seconds>.<motion, base64url>   the still is rendering
 *   s2.<video request id>.<still URL, base64url>               the still is being animated
 */
type StageOne = { stage: 1; stillId: string; seconds: number; motion: string };
type StageTwo = { stage: 2; videoId: string; stillUrl: string };

function stagedJobId(job: StageOne | StageTwo): string {
  const encode = (text: string) => Buffer.from(text, "utf8").toString("base64url");
  return job.stage === 1
    ? `s1.${job.stillId}.${job.seconds}.${encode(job.motion)}`
    : `s2.${job.videoId}.${encode(job.stillUrl)}`;
}

function parseStagedJobId(jobId: string): StageOne | StageTwo | null {
  const parts = jobId.split(".");
  const decode = (text: string) => Buffer.from(text, "base64url").toString("utf8");
  if (parts[0] === "s1" && parts.length === 4 && parts[1] && /^\d+$/.test(parts[2] ?? "")) {
    return {
      stage: 1,
      stillId: parts[1],
      seconds: Number(parts[2]),
      motion: decode(parts[3] ?? ""),
    };
  }
  if (parts[0] === "s2" && parts.length === 3 && parts[1] && parts[2]) {
    return { stage: 2, videoId: parts[1], stillUrl: decode(parts[2]) };
  }
  return null;
}

/**
 * Higgsfield's models have no 4:5 (SOUL V2, Marketing Studio and Grok take 9:16, 16:9, 4:3, 3:4,
 * 1:1, 2:3 and 3:2), so a 4:5 shot renders at 3:4, the nearest taller ratio, and the Adapter crops
 * it to 4:5 like any other master.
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
