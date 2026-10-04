import {
  HiggsfieldError,
  HiggsfieldProvider,
  createVisualProvider,
  downloadOutput,
  type VisualJobStatus,
  type VisualProvider,
  type VisualRequest,
} from "@enmo/providers";
import { AI_LOOK_NEGATIVE_TERMS, NO_LETTERING, defaultVisualStyle } from "@enmo/shared";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config";
import { visualProviderConfigFrom } from "../../src/deps";
import {
  FAKE_HIGGSFIELD,
  fakeHiggsfieldEnv,
  startFakeHiggsfield,
  type FakeHiggsfield,
} from "../fakes/higgsfield";

/*
 * The real HiggsfieldProvider (DESIGN §F "HiggsfieldProvider") against the fake Higgsfield, built
 * from the env exactly as the API builds it: the model inputs per model, the status lifecycle
 * (queued → in_progress → completed / failed / nsfw / canceled) as the provider reports it, the
 * CDN outputs it hands the render loop to download, cancellation, and which HTTP errors are worth
 * retrying.
 */

let higgsfield: FakeHiggsfield;

beforeAll(async () => {
  higgsfield = await startFakeHiggsfield();
});

afterAll(async () => {
  await higgsfield.close();
});

beforeEach(() => {
  higgsfield.reset();
});

/** The provider createDeps builds for fakeHiggsfieldEnv. */
function providerFromEnv(models: { video?: boolean } = {}): VisualProvider {
  const config = loadConfig({ NODE_ENV: "test", ...fakeHiggsfieldEnv(higgsfield.url, models) });
  return createVisualProvider(visualProviderConfigFrom(config), { fetch: globalThis.fetch });
}

function request(overrides: Partial<VisualRequest> = {}): VisualRequest {
  return {
    kind: "IMAGE",
    prompt: "Iced cold brew on dark marble after iftar, warm low light",
    negativePrompt: "text, watermarks, logos",
    aspectRatio: "9:16",
    durationSec: null,
    seed: 1234,
    referenceImageUrl: null,
    brand: {
      name: "Qahwa Co",
      tokens: { ...defaultVisualStyle(), keywords: ["cinematic", "intimate"] },
    },
    meta: { shotId: "s1", sceneText: "Iced, after iftar.", version: 1 },
    ...overrides,
  };
}

/** Polls until the request settles; returns every status seen. */
async function pollToEnd(provider: VisualProvider, jobId: string): Promise<VisualJobStatus[]> {
  const seen: VisualJobStatus[] = [];
  for (let i = 0; i < 20; i += 1) {
    const status = await provider.status(jobId);
    seen.push(status);
    if (status.state !== "queued" && status.state !== "running") return seen;
  }
  throw new Error(`${jobId} never settled`);
}

async function rejection(promise: Promise<unknown>): Promise<HiggsfieldError> {
  const error = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(HiggsfieldError);
  return error as HiggsfieldError;
}

const AUTH = `Key ${FAKE_HIGGSFIELD.keyId}:${FAKE_HIGGSFIELD.keySecret}`;

describe("HiggsfieldProvider against the fake Higgsfield", () => {
  it("renders a still: submit, queued → in_progress → completed, then a PNG on the CDN", async () => {
    const provider = providerFromEnv();
    expect(provider).toBeInstanceOf(HiggsfieldProvider);
    expect(provider.capabilities()).toEqual({ image: true, video: true, maxVideoSec: 10 });

    const submitted = await provider.submit(request());
    expect(submitted).toEqual({ jobId: "hf-req-1", model: FAKE_HIGGSFIELD.imageModel });
    const statuses = await pollToEnd(provider, submitted.jobId);
    expect(statuses.map((status) => status.state)).toEqual(["queued", "running", "succeeded"]);
    const outputs = statuses.at(-1)!.outputs!;
    expect(outputs).toEqual([{ url: `${higgsfield.url}/cdn/hf-req-1.png`, mimeType: "image/png" }]);

    // The exact exchange and the model input, with the brand's keywords the prompt lacked.
    expect(higgsfield.sequence()).toEqual([
      `POST /${FAKE_HIGGSFIELD.imageModel}`,
      "GET /requests/hf-req-1/status",
      "GET /requests/hf-req-1/status",
      "GET /requests/hf-req-1/status",
    ]);
    expect(higgsfield.calls.every((call) => call.headers.authorization === AUTH)).toBe(true);
    expect(higgsfield.calls[0]!.body).toEqual({
      prompt: `Iced cold brew on dark marble after iftar, warm low light. Style: cinematic, intimate. ${NO_LETTERING}`,
      aspect_ratio: "9:16",
      negative_prompt: ["text, watermarks, logos", ...AI_LOOK_NEGATIVE_TERMS].join(", "),
      // A seed Higgsfield takes (1..1,000,000) goes out as it is.
      seed: 1234,
    });

    // What the render loop downloads into Storage: the CDN's own bytes, a 1080×1920 PNG.
    const file = await downloadOutput(outputs[0]!, globalThis.fetch);
    expect(file.mimeType).toBe("image/png");
    expect(file.bytes.equals(higgsfield.file(outputs[0]!.url)!)).toBe(true);
    const meta = await sharp(file.bytes).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["png", 1080, 1920]);
    expect(higgsfield.sequence().at(-1)).toBe("GET /cdn/hf-req-1.png");
  });

  it("renders a clip on the video model: its length in whole seconds, the clip first, then its still", async () => {
    const provider = providerFromEnv();
    const submitted = await provider.submit(request({ kind: "VIDEO", durationSec: 3.2 }));
    expect(submitted.model).toBe(FAKE_HIGGSFIELD.videoModel);
    expect(higgsfield.calls[0]).toMatchObject({
      method: "POST",
      path: `/${FAKE_HIGGSFIELD.videoModel}`,
      body: { aspect_ratio: "9:16", seed: 1234, duration: 4 },
    });
    const outputs = (await pollToEnd(provider, submitted.jobId)).at(-1)!.outputs!;
    expect(outputs).toEqual([
      { url: `${higgsfield.url}/cdn/hf-req-1.mp4`, mimeType: "video/mp4" },
      { url: `${higgsfield.url}/cdn/hf-req-1.png`, mimeType: "image/png" },
    ]);
    const clip = await downloadOutput(outputs[0]!, globalThis.fetch);
    expect(clip.bytes.subarray(4, 8).toString("latin1")).toBe("ftyp");

    // A video model that returns no still: the clip alone.
    higgsfield.controls.videoStill = false;
    const bare = await provider.submit(request({ kind: "VIDEO", durationSec: 2 }));
    expect((await pollToEnd(provider, bare.jobId)).at(-1)!.outputs).toEqual([
      { url: `${higgsfield.url}/cdn/hf-req-2.mp4`, mimeType: "video/mp4" },
    ]);
  });

  it("reports failed, nsfw and canceled requests as the render loop acts on them", async () => {
    const provider = providerFromEnv();
    higgsfield.settleNext("failed");
    higgsfield.settleNext("nsfw");
    higgsfield.settleNext("canceled");
    const settled = [];
    for (let i = 0; i < 4; i += 1) {
      const { jobId } = await provider.submit(request());
      settled.push((await pollToEnd(provider, jobId)).at(-1));
    }
    expect(settled).toEqual([
      { state: "failed", error: "The model could not render this request" },
      { state: "rejected", error: "Higgsfield's content filter rejected the render (nsfw)" },
      { state: "failed", error: "The Higgsfield request was cancelled" },
      { state: "succeeded", outputs: [expect.objectContaining({ mimeType: "image/png" })] },
    ]);
    expect(higgsfield.requests().map((r) => r.state)).toEqual([
      "failed",
      "nsfw",
      "canceled",
      "completed",
    ]);
  });

  it("settles after as many pending polls as the controls say", async () => {
    const provider = providerFromEnv();
    higgsfield.controls.pollsBeforeSettled = 0;
    const quick = await provider.submit(request());
    expect((await pollToEnd(provider, quick.jobId)).map((s) => s.state)).toEqual(["succeeded"]);
    higgsfield.controls.pollsBeforeSettled = 5;
    const slow = await provider.submit(request());
    expect((await pollToEnd(provider, slow.jobId)).map((s) => s.state)).toEqual([
      "queued",
      "running",
      "running",
      "running",
      "running",
      "succeeded",
    ]);
  });

  it("cancels a queued request, and shrugs at one already rendering", async () => {
    const provider = providerFromEnv();
    const queued = await provider.submit(request());
    await provider.cancel!(queued.jobId);
    expect((await provider.status(queued.jobId)).state).toBe("failed");
    expect(higgsfield.requests()[0]!.state).toBe("canceled");

    const running = await provider.submit(request());
    await provider.status(running.jobId);
    await provider.status(running.jobId);
    await expect(provider.cancel!(running.jobId)).resolves.toBeUndefined();
    expect(higgsfield.requests()[1]!.state).toBe("in_progress");
    expect(higgsfield.sequence().filter((call) => call.endsWith("/cancel"))).toEqual([
      "POST /requests/hf-req-1/cancel",
      "POST /requests/hf-req-2/cancel",
    ]);
    // A request Higgsfield doesn't know fails rather than polling forever.
    expect(await provider.status("hf-req-99")).toEqual({
      state: "failed",
      error: "Higgsfield has no request hf-req-99",
    });
  });

  it("types HTTP errors: rate limits and outages retry, refusals don't", async () => {
    const provider = providerFromEnv();
    higgsfield.failNext({ match: /^POST \/higgsfield-ai\//, status: 429, detail: "Rate limited" });
    const throttled = await rejection(provider.submit(request()));
    expect(throttled).toMatchObject({ status: 429, retryable: true });
    expect(throttled.message).toBe('Higgsfield submit answered 429: {"detail":"Rate limited"}');

    const { jobId } = await provider.submit(request());
    higgsfield.failNext({ match: /\/status$/, status: 500, detail: "Internal error", times: 2 });
    expect(await rejection(provider.status(jobId))).toMatchObject({ status: 500, retryable: true });
    expect(await rejection(provider.status(jobId))).toMatchObject({ status: 500, retryable: true });
    expect((await pollToEnd(provider, jobId)).at(-1)!.state).toBe("succeeded");

    const wrongKey = createVisualProvider({
      provider: "higgsfield",
      higgsfield: {
        keyId: "someone-else",
        keySecret: "nope",
        baseUrl: higgsfield.url,
        imageModel: FAKE_HIGGSFIELD.imageModel,
        videoModel: null,
      },
    });
    const unauthorized = await rejection(wrongKey.submit(request()));
    expect(unauthorized).toMatchObject({ status: 401, retryable: false });
    expect(unauthorized.message).not.toContain("nope");

    const unknownModel = new HiggsfieldProvider({
      keyId: FAKE_HIGGSFIELD.keyId,
      keySecret: FAKE_HIGGSFIELD.keySecret,
      baseUrl: higgsfield.url,
      imageModel: "someone/else/model",
      videoModel: null,
      fetch: globalThis.fetch,
    });
    expect(await rejection(unknownModel.submit(request()))).toMatchObject({
      status: 404,
      retryable: false,
    });
  });

  it("holds the provider to the model input: 422 for a body outside it", async () => {
    const post = (model: string, body: unknown) =>
      fetch(`${higgsfield.url}/${model}`, {
        method: "POST",
        headers: { authorization: AUTH, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const base = { prompt: "A cup", aspect_ratio: "9:16" };
    expect((await post(FAKE_HIGGSFIELD.imageModel, base)).status).toBe(200);
    expect((await post(FAKE_HIGGSFIELD.imageModel, { ...base, prompt: "" })).status).toBe(422);
    expect((await post(FAKE_HIGGSFIELD.imageModel, { ...base, style: "x" })).status).toBe(422);
    expect((await post(FAKE_HIGGSFIELD.imageModel, { ...base, duration: 3 })).status).toBe(422);
    expect((await post(FAKE_HIGGSFIELD.videoModel, base)).status).toBe(422);
    expect((await post(FAKE_HIGGSFIELD.videoModel, { ...base, duration: 3.5 })).status).toBe(422);
    expect((await post(FAKE_HIGGSFIELD.videoModel, { ...base, duration: 3 })).status).toBe(200);
  });

  it("offers only stills without a video model", () => {
    expect(providerFromEnv({ video: false }).capabilities()).toEqual({
      image: true,
      video: false,
      maxVideoSec: 0,
    });
  });
});
