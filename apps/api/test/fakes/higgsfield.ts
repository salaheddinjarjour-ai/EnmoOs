import type { AddressInfo } from "node:net";
import { AspectRatio, pixelSizeFor } from "@enmo/shared";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import sharp from "sharp";
import { z } from "zod";
import type { EnvSource } from "../../src/config";

/*
 * A fake Higgsfield (DESIGN §H "Contract fakes", §F "HiggsfieldProvider"): a small Fastify server
 * that the real HiggsfieldProvider talks to once HIGGSFIELD_BASE_URL points at its `url`
 * (fakeHiggsfieldEnv, which also selects VISUAL_PROVIDER=higgsfield), and that serves the rendered
 * files from its own CDN path, so the pipeline downloads them into Storage as it would from
 * Higgsfield's. It records every call, so a test can assert the request shapes per model, and
 * `controls` script the answers:
 *   - POST /{model}                 {prompt, aspect_ratio, negative_prompt?, seed?, duration (video
 *                                   models only, whole seconds), input_images?} → 200 {request_id,
 *                                   status: "queued", status_url, cancel_url}; 401 without the fake's
 *                                   `Authorization: Key id:secret`, 404 for another model, 422 for a
 *                                   body outside that shape
 *   - GET  /requests/{id}/status    `queued`, then `in_progress` (`pollsBeforeSettled` polls in all),
 *                                   then how `outcomes` settles it: completed (images: [{url}], and
 *                                   for a video model video: {url} with its still frame as the image
 *                                   while `videoStill`), failed, nsfw or canceled
 *   - POST /requests/{id}/cancel    202 while the request is still queued, else 400
 *   - GET  /cdn/{file}              the rendered stills (PNG at the requested aspect ratio, a
 *                                   gradient unique to the request) and clips (MP4 box structure,
 *                                   not playable: nothing in the pipeline decodes a clip)
 *   - `failNext`: HTTP errors (429, 500, …) on any path, as Higgsfield's {detail} body
 */

/** The account and models the fake knows; fakeHiggsfieldEnv configures the API with them. */
export const FAKE_HIGGSFIELD = {
  keyId: "fake-hf-key-id",
  keySecret: "fake-hf-key-secret",
  imageModel: "higgsfield-ai/soul/standard",
  videoModel: "higgsfield-ai/dop/lite",
} as const;

/** One request as the fake received it. */
export interface HiggsfieldCall {
  method: string;
  /** Without the query string, e.g. "/requests/req-1/status". */
  path: string;
  query: Record<string, string>;
  /** A JSON body as an object, another body as text; null when there was none. */
  body: unknown;
  headers: Record<string, string>;
}

/** An error Higgsfield answers with. */
export interface HiggsfieldFailure {
  /** Matched against `"<METHOD> <path>"`. */
  match: RegExp;
  status: number;
  detail: string;
  /** How many matching calls fail; 1 when left out. */
  times?: number;
}

/** How a request settles once its pending polls are over. */
export type HiggsfieldOutcome = "completed" | "failed" | "nsfw" | "canceled";

/** What the fake answers; tests change it between calls. */
export interface FakeHiggsfieldControls {
  /** Scripted failures, taken in order by the calls they match. */
  failures: HiggsfieldFailure[];
  /** Status polls answered before a request settles: `queued` first, then `in_progress`. */
  pollsBeforeSettled: number;
  /** How the next requests settle, taken in submit order; requests beyond the list complete. */
  outcomes: HiggsfieldOutcome[];
  /** A completed video request lists its still frame (its poster) among the images. */
  videoStill: boolean;
}

/**
 * The model input the fake accepts, as HiggsfieldProvider sends it. Aspect ratios and seeds follow
 * the real SOUL V2 (higgsfield-ai/soul/v2/standard), which answers 422 for 4:5 or a seed above
 * 1,000,000 (checked against the live API on 2026-09-28).
 */
export const HiggsfieldInput = z.strictObject({
  prompt: z.string().min(1),
  aspect_ratio: z.enum(["9:16", "16:9", "4:3", "3:4", "1:1", "2:3", "3:2"]),
  negative_prompt: z.string().min(1).optional(),
  seed: z.int().min(1).max(1_000_000).optional(),
  duration: z.int().min(1).max(30).optional(),
  input_images: z
    .array(z.strictObject({ type: z.literal("image_url"), image_url: z.url() }))
    .optional(),
});
export type HiggsfieldInput = z.infer<typeof HiggsfieldInput>;

type RequestState = "queued" | "in_progress" | HiggsfieldOutcome;

/** One render the fake took. */
export interface FakeHiggsfieldRequest {
  id: string;
  model: string;
  video: boolean;
  input: HiggsfieldInput;
  /** Status polls answered so far. */
  polls: number;
  /** Where it is: pending, or how it settled. */
  state: RequestState;
  /** How it settles once its pending polls are over. */
  outcome: HiggsfieldOutcome;
  /** The CDN URLs it produced once completed: the clip first (video models), then the still. */
  outputs: string[];
}

export interface FakeHiggsfield {
  /** http://127.0.0.1:<port>: the API base URL; the CDN is under /cdn on the same server. */
  readonly url: string;
  /** Every call so far, in arrival order (CDN downloads included). */
  readonly calls: HiggsfieldCall[];
  readonly controls: FakeHiggsfieldControls;
  /** `"<METHOD> <path>"` of every call so far. */
  sequence(): string[];
  /** Adds a scripted failure. */
  failNext(failure: HiggsfieldFailure): void;
  /** The next `times` requests submitted settle as `outcome`. */
  settleNext(outcome: HiggsfieldOutcome, times?: number): void;
  /** Every request taken, in submit order. */
  requests(): FakeHiggsfieldRequest[];
  /**
   * The most requests pending (queued or in progress) at once since the last reset: what
   * Higgsfield's per-account concurrency limit counts.
   */
  maxPending(): number;
  /** The bytes the CDN serves at `url`, if any. */
  file(url: string): Buffer | undefined;
  /** Forgets the calls, requests and files and restores the initial controls. */
  reset(): void;
  close(): Promise<void>;
}

/**
 * The env that renders with the fake: VISUAL_PROVIDER=higgsfield, its key, base URL and models,
 * e.g. `startHarness({ env: fakeHiggsfieldEnv(higgsfield.url) })`.
 */
export function fakeHiggsfieldEnv(
  url: string,
  models: { video?: boolean } = { video: true },
): EnvSource {
  return {
    VISUAL_PROVIDER: "higgsfield",
    HIGGSFIELD_KEY_ID: FAKE_HIGGSFIELD.keyId,
    HIGGSFIELD_KEY_SECRET: FAKE_HIGGSFIELD.keySecret,
    HIGGSFIELD_BASE_URL: url,
    HIGGSFIELD_IMAGE_MODEL: FAKE_HIGGSFIELD.imageModel,
    ...(models.video === false ? {} : { HIGGSFIELD_VIDEO_MODEL: FAKE_HIGGSFIELD.videoModel }),
  };
}

function initialControls(): FakeHiggsfieldControls {
  return { failures: [], pollsBeforeSettled: 2, outcomes: [], videoStill: true };
}

/** Higgsfield's error body. */
export function sendHiggsfieldError(
  reply: FastifyReply,
  status: number,
  detail: unknown,
): FastifyReply {
  return reply.code(status).send({ detail });
}

function headersOf(request: FastifyRequest): Record<string, string> {
  return Object.fromEntries(
    Object.entries(request.headers).flatMap(([name, value]) =>
      value === undefined ? [] : [[name, Array.isArray(value) ? value.join(", ") : value]],
    ),
  );
}

function callOf(request: FastifyRequest): HiggsfieldCall {
  const url = new URL(request.url, "http://fake-higgsfield");
  return {
    method: request.method,
    path: url.pathname,
    query: Object.fromEntries(url.searchParams),
    body: request.body ?? null,
    headers: headersOf(request),
  };
}

/** Removes and returns the scripted failure the call hits, if any. */
function takeFailure(
  controls: FakeHiggsfieldControls,
  call: HiggsfieldCall,
): HiggsfieldFailure | null {
  const key = `${call.method} ${call.path}`;
  const index = controls.failures.findIndex((failure) => failure.match.test(key));
  if (index === -1) return null;
  const failure = controls.failures[index]!;
  const left = (failure.times ?? 1) - 1;
  if (left > 0) controls.failures[index] = { ...failure, times: left };
  else controls.failures.splice(index, 1);
  return failure;
}

/* ─── the rendered files ─────────────────────────────────────────────────────────────────────── */

/** The still's pixel size: ours for the ratios we render, else 1080 wide at the requested ratio. */
function stillSize(aspectRatio: string): { width: number; height: number } {
  const ours = AspectRatio.safeParse(aspectRatio);
  if (ours.success) return pixelSizeFor(ours.data);
  const [w, h] = aspectRatio.split(":").map(Number) as [number, number];
  return { width: 1080, height: Math.round((1080 * h) / w) };
}

function hueOf(id: string): number {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) % 360;
  return hash;
}

/** A diagonal gradient unique to the request, so every take (and every crop of it) differs. */
async function renderStill(request: FakeHiggsfieldRequest): Promise<Buffer> {
  const { width, height } = stillSize(request.input.aspect_ratio);
  const hue = hueOf(request.id);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="hsl(${hue},55%,22%)"/>
      <stop offset="1" stop-color="hsl(${(hue + 40) % 360},65%,58%)"/>
    </linearGradient></defs>
    <rect width="100%" height="100%" fill="url(#g)"/>
    <circle cx="${Math.round(width * 0.62)}" cy="${Math.round(height * 0.4)}" r="${Math.round(width * 0.22)}" fill="hsl(${(hue + 180) % 360},40%,70%)"/>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

function box(type: string, payload: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(8 + payload.length, 0);
  header.write(type, 4, "latin1");
  return Buffer.concat([header, payload]);
}

/** An MP4's box structure (ftyp, then a free box naming the request): enough to be stored. */
function renderClip(request: FakeHiggsfieldRequest): Buffer {
  const brands = Buffer.concat([
    Buffer.from("isom", "latin1"),
    Buffer.from([0, 0, 2, 0]),
    Buffer.from("isommp42", "latin1"),
  ]);
  return Buffer.concat([
    box("ftyp", brands),
    box("free", Buffer.from(`fake higgsfield clip ${request.id}`, "utf8")),
  ]);
}

/* ─── the API ────────────────────────────────────────────────────────────────────────────────── */

interface FakeState {
  controls: FakeHiggsfieldControls;
  requests: Map<string, FakeHiggsfieldRequest>;
  files: Map<string, { bytes: Buffer; type: string }>;
  /** Requests submitted since the last reset, for their ids. */
  submitted: number;
  /** The most requests pending at once since the last reset (FakeHiggsfield.maxPending). */
  maxPending: number;
  baseUrl: () => string;
}

function isPending(request: FakeHiggsfieldRequest): boolean {
  return request.state === "queued" || request.state === "in_progress";
}

function authorized(request: FastifyRequest): boolean {
  return (
    request.headers.authorization === `Key ${FAKE_HIGGSFIELD.keyId}:${FAKE_HIGGSFIELD.keySecret}`
  );
}

function modelKind(model: string): "image" | "video" | null {
  if (model === FAKE_HIGGSFIELD.imageModel) return "image";
  if (model === FAKE_HIGGSFIELD.videoModel) return "video";
  return null;
}

function links(state: FakeState, id: string) {
  return {
    request_id: id,
    status_url: `${state.baseUrl()}/requests/${id}/status`,
    cancel_url: `${state.baseUrl()}/requests/${id}/cancel`,
  };
}

/** Writes a completed request's files to the CDN (once) and returns their URLs. */
async function publishOutputs(state: FakeState, request: FakeHiggsfieldRequest): Promise<void> {
  if (request.outputs.length > 0) return;
  const cdn = `${state.baseUrl()}/cdn`;
  const outputs: string[] = [];
  if (request.video) {
    state.files.set(`/cdn/${request.id}.mp4`, { bytes: renderClip(request), type: "video/mp4" });
    outputs.push(`${cdn}/${request.id}.mp4`);
  }
  if (!request.video || state.controls.videoStill) {
    state.files.set(`/cdn/${request.id}.png`, {
      bytes: await renderStill(request),
      type: "image/png",
    });
    outputs.push(`${cdn}/${request.id}.png`);
  }
  request.outputs = outputs;
}

async function statusBody(state: FakeState, request: FakeHiggsfieldRequest) {
  switch (request.state) {
    case "queued":
    case "in_progress":
      return { status: request.state };
    case "completed": {
      await publishOutputs(state, request);
      const clip = request.video ? request.outputs[0]! : null;
      const stills = request.outputs.filter((url) => url !== clip);
      return {
        status: "completed",
        images: stills.map((url) => ({ url })),
        video: clip ? { url: clip } : null,
      };
    }
    case "failed":
      return { status: "failed", error: "The model could not render this request" };
    case "nsfw":
      return { status: "nsfw" };
    case "canceled":
      return { status: "canceled" };
  }
}

/** One status poll moves a pending request on: queued, in_progress, then its outcome. */
function advance(controls: FakeHiggsfieldControls, request: FakeHiggsfieldRequest): void {
  if (request.state !== "queued" && request.state !== "in_progress") return;
  request.polls += 1;
  if (request.polls > controls.pollsBeforeSettled) request.state = request.outcome;
  else request.state = request.polls === 1 ? "queued" : "in_progress";
}

/** The Higgsfield endpoints and CDN the fake serves. */
function registerEndpoints(app: FastifyInstance, state: FakeState): void {
  app.get("/cdn/:file", async (request, reply) => {
    const file = state.files.get(new URL(request.url, "http://fake-higgsfield").pathname);
    if (!file) return sendHiggsfieldError(reply, 404, "No such file");
    return reply.type(file.type).send(file.bytes);
  });

  app.get<{ Params: { id: string } }>("/requests/:id/status", async (request, reply) => {
    if (!authorized(request)) return sendHiggsfieldError(reply, 401, "Invalid credentials");
    const taken = state.requests.get(request.params.id);
    if (!taken) return sendHiggsfieldError(reply, 404, "Request not found");
    advance(state.controls, taken);
    return reply.send({ ...links(state, taken.id), ...(await statusBody(state, taken)) });
  });

  app.post<{ Params: { id: string } }>("/requests/:id/cancel", async (request, reply) => {
    if (!authorized(request)) return sendHiggsfieldError(reply, 401, "Invalid credentials");
    const taken = state.requests.get(request.params.id);
    if (!taken) return sendHiggsfieldError(reply, 404, "Request not found");
    if (taken.state !== "queued") {
      return sendHiggsfieldError(reply, 400, "Request cannot be cancelled: it is not queued");
    }
    taken.state = "canceled";
    return reply.code(202).send({});
  });

  app.post("/*", async (request, reply) => {
    if (!authorized(request)) return sendHiggsfieldError(reply, 401, "Invalid credentials");
    const model = (request.params as { "*": string })["*"];
    const kind = modelKind(model);
    if (!kind) return sendHiggsfieldError(reply, 404, `Unknown model ${model}`);
    const input = HiggsfieldInput.safeParse(request.body);
    if (!input.success) {
      return sendHiggsfieldError(reply, 422, z.treeifyError(input.error));
    }
    const video = kind === "video";
    if (video !== (input.data.duration !== undefined)) {
      return sendHiggsfieldError(
        reply,
        422,
        video ? "duration is required for a video model" : "an image model takes no duration",
      );
    }
    state.submitted += 1;
    const id = `hf-req-${state.submitted}`;
    state.requests.set(id, {
      id,
      model,
      video,
      input: input.data,
      polls: 0,
      state: "queued",
      outcome: state.controls.outcomes.shift() ?? "completed",
      outputs: [],
    });
    // Requests only settle on a status poll, so the peak is always reached right after a submit.
    const pending = [...state.requests.values()].filter(isPending).length;
    state.maxPending = Math.max(state.maxPending, pending);
    return reply.send({ status: "queued", ...links(state, id) });
  });
}

export async function startFakeHiggsfield(): Promise<FakeHiggsfield> {
  const calls: HiggsfieldCall[] = [];
  const controls = initialControls();
  const app = Fastify({ logger: false });
  let url = "";
  const state: FakeState = {
    controls,
    requests: new Map(),
    files: new Map(),
    submitted: 0,
    maxPending: 0,
    baseUrl: () => url,
  };

  app.addHook("preHandler", async (request, reply) => {
    const call = callOf(request);
    calls.push(call);
    const failure = takeFailure(controls, call);
    if (failure) await sendHiggsfieldError(reply, failure.status, failure.detail);
  });

  registerEndpoints(app, state);

  app.setNotFoundHandler((request, reply) =>
    sendHiggsfieldError(
      reply,
      404,
      `The fake Higgsfield has no ${request.method} ${new URL(request.url, "http://fake-higgsfield").pathname}`,
    ),
  );

  await app.listen({ host: "127.0.0.1", port: 0 });
  const { port } = app.server.address() as AddressInfo;
  url = `http://127.0.0.1:${port}`;

  return {
    url,
    calls,
    controls,
    sequence: () => calls.map((call) => `${call.method} ${call.path}`),
    failNext: (failure) => {
      controls.failures.push(failure);
    },
    settleNext: (outcome, times = 1) => {
      for (let i = 0; i < times; i += 1) controls.outcomes.push(outcome);
    },
    requests: () => [...state.requests.values()],
    maxPending: () => state.maxPending,
    file: (fileUrl) => state.files.get(new URL(fileUrl).pathname)?.bytes,
    reset: () => {
      calls.length = 0;
      state.requests.clear();
      state.files.clear();
      state.submitted = 0;
      state.maxPending = 0;
      Object.assign(controls, initialControls());
    },
    close: () => app.close(),
  };
}
