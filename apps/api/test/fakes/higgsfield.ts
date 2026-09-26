import type { AddressInfo } from "node:net";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import type { EnvSource } from "../../src/config";

/*
 * A fake Higgsfield (DESIGN §H "Contract fakes", §F "HiggsfieldProvider"): a small Fastify server
 * that the real HiggsfieldProvider talks to once HIGGSFIELD_BASE_URL points at its `url`
 * (fakeHiggsfieldEnv, which also selects VISUAL_PROVIDER=higgsfield), and that serves the rendered
 * files from its own CDN path, so the pipeline downloads them into Storage as it would from
 * Higgsfield's. It records every call, so a test can assert the request shapes per model, and
 * `controls` scripts the answers. Owned by Phase 5 U3, who adds the endpoints:
 *   - POST /{model}                     → {request_id, status: "queued"} (Authorization: Key id:secret)
 *   - GET  /requests/{id}/status        → queued → in_progress → completed (images/video urls),
 *                                         or failed / nsfw
 *   - POST /requests/{id}/cancel
 *   - GET  /cdn/{file}                  the rendered stills (PNG at the requested aspect ratio)
 *                                         and clips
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

/** What the fake answers; tests change it between calls. */
export interface FakeHiggsfieldControls {
  /** Scripted failures, taken in order by the calls they match. */
  failures: HiggsfieldFailure[];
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
  /** Forgets the calls and restores the initial controls. */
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
  return { failures: [] };
}

/** Higgsfield's error body. */
export function sendHiggsfieldError(
  reply: FastifyReply,
  status: number,
  detail: string,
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

/** The Higgsfield endpoints and CDN the fake serves. */
function registerEndpoints(_app: FastifyInstance, _controls: FakeHiggsfieldControls): void {}

export async function startFakeHiggsfield(): Promise<FakeHiggsfield> {
  const calls: HiggsfieldCall[] = [];
  const controls = initialControls();
  const app = Fastify({ logger: false });

  app.addHook("preHandler", async (request, reply) => {
    const call = callOf(request);
    calls.push(call);
    const failure = takeFailure(controls, call);
    if (failure) await sendHiggsfieldError(reply, failure.status, failure.detail);
  });

  registerEndpoints(app, controls);

  app.setNotFoundHandler((request, reply) =>
    sendHiggsfieldError(
      reply,
      404,
      `The fake Higgsfield has no ${request.method} ${new URL(request.url, "http://fake-higgsfield").pathname}`,
    ),
  );

  await app.listen({ host: "127.0.0.1", port: 0 });
  const { port } = app.server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}`,
    calls,
    controls,
    sequence: () => calls.map((call) => `${call.method} ${call.path}`),
    failNext: (failure) => {
      controls.failures.push(failure);
    },
    reset: () => {
      calls.length = 0;
      Object.assign(controls, initialControls());
    },
    close: () => app.close(),
  };
}
