import { describe, expect, it } from "vitest";
import { AI_LOOK_NEGATIVE_TERMS, NO_LETTERING, defaultVisualStyle } from "@enmo/shared";
import {
  HIGGSFIELD_DEFAULT_MAX_VIDEO_SEC,
  HiggsfieldError,
  HiggsfieldProvider,
  createVisualProvider,
  isPermanentVisualError,
  type HiggsfieldProviderOptions,
  type VisualRequest,
} from "../src";

const BASE_URL = "https://hf.fake.test";

interface Recorded {
  method: string;
  url: string;
  headers: Headers;
  body: unknown;
}

type Route = (request: Recorded) => Response | Promise<Response>;

/** A fetch that records every call and answers with `route`. */
function fakeFetch(route: Route) {
  const calls: Recorded[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const recorded: Recorded = {
      method: init?.method ?? "GET",
      url: input instanceof Request ? input.url : String(input),
      headers: new Headers(init?.headers),
      body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
    };
    calls.push(recorded);
    return route(recorded);
  };
  return { fetch, calls };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function provider(
  route: Route,
  overrides: Partial<HiggsfieldProviderOptions> = {},
): { higgsfield: HiggsfieldProvider; calls: Recorded[] } {
  const { fetch, calls } = fakeFetch(route);
  const higgsfield = new HiggsfieldProvider({
    keyId: "kid",
    keySecret: "ksecret",
    baseUrl: BASE_URL,
    imageModel: "higgsfield-ai/soul/standard",
    videoModel: "higgsfield-ai/dop/standard",
    fetch,
    ...overrides,
  });
  return { higgsfield, calls };
}

function request(overrides: Partial<VisualRequest> = {}): VisualRequest {
  return {
    kind: "IMAGE",
    prompt: "Cold brew on dark marble, golden hour",
    negativePrompt: "text, watermark",
    aspectRatio: "4:5",
    durationSec: null,
    seed: 42,
    referenceImageUrl: null,
    brand: { name: "Qahwa House", tokens: defaultVisualStyle() },
    meta: { shotId: "s1", sceneText: "Iftar, iced.", version: 1 },
    ...overrides,
  };
}

async function rejection(promise: Promise<unknown>): Promise<HiggsfieldError> {
  const error = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(HiggsfieldError);
  return error as HiggsfieldError;
}

describe("HiggsfieldProvider.capabilities", () => {
  it("offers what its configured models render", () => {
    const route = () => json({});
    expect(provider(route).higgsfield.capabilities()).toEqual({
      image: true,
      video: true,
      maxVideoSec: HIGGSFIELD_DEFAULT_MAX_VIDEO_SEC,
    });
    expect(provider(route, { videoModel: null, maxVideoSec: 5 }).higgsfield.capabilities()).toEqual(
      { image: true, video: false, maxVideoSec: 0 },
    );
    expect(provider(route, { maxVideoSec: 5 }).higgsfield.capabilities().maxVideoSec).toBe(5);
  });

  it("offers nothing without credentials, since every call would be refused", () => {
    const route = () => json({});
    for (const missing of [{ keyId: null }, { keySecret: null }, { keyId: "" }]) {
      expect(provider(route, missing).higgsfield.capabilities()).toEqual({
        image: false,
        video: false,
        maxVideoSec: 0,
      });
    }
  });

  it("tells the render loop the account's concurrency limit, none unless configured", () => {
    const route = () => json({});
    expect(provider(route).higgsfield.maxInFlight).toBeUndefined();
    expect(provider(route, { maxInFlight: null }).higgsfield.maxInFlight).toBeUndefined();
    expect(provider(route, { maxInFlight: 10 }).higgsfield.maxInFlight).toBe(10);
  });

  it("is what createVisualProvider builds for VISUAL_PROVIDER=higgsfield, with its fetch", async () => {
    const { fetch, calls } = fakeFetch(() => json({ request_id: "r1", status: "queued" }));
    const higgsfield = createVisualProvider(
      {
        provider: "higgsfield",
        higgsfield: {
          keyId: "kid",
          keySecret: "ksecret",
          baseUrl: `${BASE_URL}/`,
          imageModel: "img-model",
          videoModel: null,
        },
      },
      { fetch },
    );
    expect(higgsfield).toBeInstanceOf(HiggsfieldProvider);
    await higgsfield.submit(request());
    expect(calls[0]!.url).toBe(`${BASE_URL}/img-model`);
  });
});

describe("HiggsfieldProvider.submit", () => {
  it("POSTs the model input to {baseUrl}/{model} with the Key credentials", async () => {
    const { higgsfield, calls } = provider(() =>
      json({ request_id: "req-1", status: "queued", status_url: "…", cancel_url: "…" }),
    );

    expect(await higgsfield.submit(request())).toEqual({
      jobId: "req-1",
      model: "higgsfield-ai/soul/standard",
    });

    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call!.method).toBe("POST");
    expect(call!.url).toBe(`${BASE_URL}/higgsfield-ai/soul/standard`);
    expect(call!.headers.get("authorization")).toBe("Key kid:ksecret");
    expect(call!.headers.get("content-type")).toBe("application/json");
    expect(call!.body).toEqual({
      prompt: `Cold brew on dark marble, golden hour. ${NO_LETTERING}`,
      // Higgsfield has no 4:5: the shot renders at 3:4 and the Adapter crops it.
      aspect_ratio: "3:4",
      negative_prompt: ["text, watermark", ...AI_LOOK_NEGATIVE_TERMS].join(", "),
      seed: 42,
    });
  });

  it("fits the aspect ratio and seed to what Higgsfield accepts", async () => {
    const { higgsfield, calls } = provider(() => json({ request_id: "req-9", status: "queued" }));
    for (const seed of [0, 42, 1_000_000, 1_000_001, 4_294_967_295]) {
      await higgsfield.submit(request({ aspectRatio: "9:16", seed }));
    }
    await higgsfield.submit(request({ aspectRatio: "1:1" }));
    await higgsfield.submit(request({ aspectRatio: "4:5" }));

    const bodies = calls.map((call) => call.body as { aspect_ratio: string; seed: number });
    // SOUL V2 takes seeds 1..1,000,000: those go out as they are (the seed a take shows is the
    // one it rendered with), 0 becomes the largest, and larger seeds fold into range.
    expect(bodies.slice(0, 5).map((body) => body.seed)).toEqual([
      1_000_000, 42, 1_000_000, 1, 967_295,
    ]);
    expect(bodies.map((body) => body.aspect_ratio)).toEqual([
      "9:16",
      "9:16",
      "9:16",
      "9:16",
      "9:16",
      "1:1",
      "3:4",
    ]);
  });

  it("sends a video shot to the video model with its length and source image", async () => {
    const { higgsfield, calls } = provider(() => json({ request_id: "req-2", status: "queued" }));
    const submitted = await higgsfield.submit(
      request({
        kind: "VIDEO",
        aspectRatio: "9:16",
        durationSec: 4.5,
        seed: null,
        negativePrompt: null,
        referenceImageUrl: "https://assets.enmo.marketing/clients/c1/assets/a1.png",
      }),
    );
    expect(submitted.model).toBe("higgsfield-ai/dop/standard");
    expect(calls[0]!.url).toBe(`${BASE_URL}/higgsfield-ai/dop/standard`);
    expect(calls[0]!.body).toEqual({
      prompt: `Cold brew on dark marble, golden hour. ${NO_LETTERING}`,
      aspect_ratio: "9:16",
      negative_prompt: AI_LOOK_NEGATIVE_TERMS.join(", "),
      duration: 5,
      input_images: [
        {
          type: "image_url",
          image_url: "https://assets.enmo.marketing/clients/c1/assets/a1.png",
        },
      ],
    });
  });

  it("carries the brand's style keywords and avoid list where the shot's prompts left them out", async () => {
    const { higgsfield, calls } = provider(() => json({ request_id: "req-3", status: "queued" }));
    const tokens = {
      ...defaultVisualStyle(),
      keywords: ["Cinematic", "golden hour", "grain", "grain", " "],
      avoid: ["watermark", "logos", "plastic cups"],
    };
    await higgsfield.submit(
      request({
        kind: "VIDEO",
        aspectRatio: "9:16",
        durationSec: 3.2,
        brand: { name: "Qahwa House", tokens },
      }),
    );
    expect(calls[0]!.body).toEqual({
      // "golden hour" is in the prompt already; the rest is appended once, in the brand's order.
      prompt: `Cold brew on dark marble, golden hour. Style: Cinematic, grain. ${NO_LETTERING}`,
      aspect_ratio: "9:16",
      negative_prompt: ["text, watermark, logos, plastic cups", ...AI_LOOK_NEGATIVE_TERMS].join(
        ", ",
      ),
      seed: 42,
      duration: 4,
    });

    // A prompt that already names every keyword goes out as the Visual Director wrote it; only
    // the terms for the generated look are always asked for.
    await higgsfield.submit(
      request({
        prompt: "Grain, cinematic, golden hour light.",
        negativePrompt: "",
        brand: { name: "Qahwa House", tokens: { ...tokens, avoid: [] } },
      }),
    );
    expect(calls[1]!.body).toEqual({
      prompt: `Grain, cinematic, golden hour light. ${NO_LETTERING}`,
      aspect_ratio: "3:4",
      negative_prompt: AI_LOOK_NEGATIVE_TERMS.join(", "),
      seed: 42,
    });
  });

  it("always asks to avoid the generated look, without repeating a term the shot already names", async () => {
    const { higgsfield, calls } = provider(() => json({ request_id: "req-5", status: "queued" }));
    await higgsfield.submit(request({ negativePrompt: "text, Plastic Skin" }));
    const negative = (calls[0]!.body as { negative_prompt: string }).negative_prompt;
    expect(negative.startsWith("text, Plastic Skin, garbled text")).toBe(true);
    expect(negative.match(/plastic skin/gi)).toHaveLength(1);
    for (const term of AI_LOOK_NEGATIVE_TERMS)
      expect(negative.toLowerCase()).toContain(term.toLowerCase());

    // The words go over the image later: every prompt says so, once.
    await higgsfield.submit(request({ prompt: `A cup on marble. ${NO_LETTERING}` }));
    expect((calls[1]!.body as { prompt: string }).prompt).toBe(`A cup on marble. ${NO_LETTERING}`);
  });

  it("asks for whole seconds of video, never past the model's longest clip", async () => {
    const { higgsfield, calls } = provider(() => json({ request_id: "req-4", status: "queued" }), {
      maxVideoSec: 5,
    });
    for (const durationSec of [0.4, 2, 4.01, 5, 7.5]) {
      await higgsfield.submit(request({ kind: "VIDEO", durationSec }));
    }
    expect(calls.map((call) => (call.body as { duration: number }).duration)).toEqual([
      1, 2, 5, 5, 5,
    ]);
  });

  it("refuses to call Higgsfield without credentials or a model for the kind", async () => {
    const noKeys = provider(() => json({}), { keyId: null });
    const missingKeys = await rejection(noKeys.higgsfield.submit(request()));
    expect(missingKeys.message).toMatch(/HIGGSFIELD_CREDENTIALS/);
    expect(missingKeys.retryable).toBe(false);
    expect(noKeys.calls).toHaveLength(0);

    const noVideo = provider(() => json({}), { videoModel: null });
    const missingModel = await rejection(
      noVideo.higgsfield.submit(request({ kind: "VIDEO", durationSec: 3 })),
    );
    expect(missingModel.message).toMatch(/HIGGSFIELD_VIDEO_MODEL/);
    expect(noVideo.calls).toHaveLength(0);
  });

  it("explains HTTP errors, never echoing the secret, and says which are worth retrying", async () => {
    const unauthorized = await rejection(
      provider(() => new Response("invalid key", { status: 401 })).higgsfield.submit(request()),
    );
    expect(unauthorized.message).toBe("Higgsfield submit answered 401: invalid key");
    expect(unauthorized.message).not.toContain("ksecret");
    expect([unauthorized.status, unauthorized.retryable]).toEqual([401, false]);

    const throttled = await rejection(
      provider(() => new Response("slow down", { status: 429 })).higgsfield.submit(request()),
    );
    expect([throttled.status, throttled.retryable]).toEqual([429, true]);

    const down = await rejection(
      provider(() => new Response(null, { status: 503 })).higgsfield.submit(request()),
    );
    expect(down.message).toBe("Higgsfield submit answered 503");
    expect(down.retryable).toBe(true);

    // What the render loop reads without knowing the provider: fail the take now, or retry.
    expect(isPermanentVisualError(unauthorized)).toBe(true);
    expect(isPermanentVisualError(throttled)).toBe(false);
    expect(isPermanentVisualError(new Error("socket hang up"))).toBe(false);
  });

  it("rejects a success body without a request id", async () => {
    const error = await rejection(
      provider(() => json({ status: "queued" })).higgsfield.submit(request()),
    );
    expect(error.message).toMatch(/unexpected body/);
    const notJson = await rejection(
      provider(() => new Response("<html>", { status: 200 })).higgsfield.submit(request()),
    );
    expect(notJson.message).toMatch(/invalid JSON/);
  });
});

describe("HiggsfieldProvider.status", () => {
  const statusOf = async (body: unknown, status = 200) => {
    const { higgsfield, calls } = provider(() => json(body, status));
    const result = await higgsfield.status("req/1");
    expect(calls[0]!.method).toBe("GET");
    expect(calls[0]!.url).toBe(`${BASE_URL}/requests/req%2F1/status`);
    expect(calls[0]!.headers.get("authorization")).toBe("Key kid:ksecret");
    return result;
  };

  it("maps queued and in_progress to queued and running", async () => {
    expect(await statusOf({ status: "queued", request_id: "req/1" })).toEqual({ state: "queued" });
    expect(await statusOf({ status: "in_progress" })).toEqual({ state: "running" });
  });

  it("returns a completed image request's outputs with their types", async () => {
    expect(
      await statusOf({
        status: "completed",
        images: [
          { url: "https://cdn.higgsfield.ai/out/a.webp" },
          { url: "https://cdn.higgsfield.ai/out/b" },
        ],
        video: null,
      }),
    ).toEqual({
      state: "succeeded",
      outputs: [
        { url: "https://cdn.higgsfield.ai/out/a.webp", mimeType: "image/webp" },
        { url: "https://cdn.higgsfield.ai/out/b", mimeType: "image/png" },
      ],
    });
  });

  it("puts a completed video first and its still frames after it", async () => {
    expect(
      await statusOf({
        status: "completed",
        video: { url: "https://cdn.higgsfield.ai/out/clip.mp4?sig=1" },
        images: [{ url: "https://cdn.higgsfield.ai/out/poster.jpg" }],
      }),
    ).toEqual({
      state: "succeeded",
      outputs: [
        { url: "https://cdn.higgsfield.ai/out/clip.mp4?sig=1", mimeType: "video/mp4" },
        { url: "https://cdn.higgsfield.ai/out/poster.jpg", mimeType: "image/jpeg" },
      ],
    });
  });

  it("maps failed, nsfw and cancelled, and a completion without output", async () => {
    expect(await statusOf({ status: "failed", error: "model crashed" })).toEqual({
      state: "failed",
      error: "model crashed",
    });
    expect(await statusOf({ status: "failed" })).toMatchObject({ state: "failed" });
    expect(await statusOf({ status: "nsfw" })).toEqual({
      state: "rejected",
      error: "Higgsfield's content filter rejected the render (nsfw)",
    });
    expect(await statusOf({ status: "canceled" })).toMatchObject({ state: "failed" });
    expect(await statusOf({ status: "completed", images: [] })).toEqual({
      state: "failed",
      error: "Higgsfield completed the request without any output",
    });
  });

  it("never hands on an output that isn't https, so nothing internal is fetched into Storage", async () => {
    for (const url of [
      "http://169.254.169.254/latest/meta-data/iam",
      "http://cdn.higgsfield.ai/out/a.png",
      "file:///etc/passwd",
    ]) {
      expect(await statusOf({ status: "completed", images: [{ url }] })).toEqual({
        state: "failed",
        error: `Higgsfield answered with an output that isn't an https URL: ${url}`,
      });
    }
    // A plain-http stand-in (the tests' fake) serves its outputs from its own origin only.
    const local = "http://127.0.0.1:4010";
    const stand = (url: string) =>
      provider(() => json({ status: "completed", images: [{ url }] }), {
        baseUrl: local,
      }).higgsfield.status("r");
    expect(await stand(`${local}/cdn/a.png`)).toMatchObject({ state: "succeeded" });
    expect(await stand("http://10.0.0.7/admin.png")).toMatchObject({ state: "failed" });
  });

  it("fails a request Higgsfield doesn't know, and throws on errors and unknown statuses", async () => {
    expect(await statusOf({ detail: "Not found" }, 404)).toEqual({
      state: "failed",
      error: "Higgsfield has no request req/1",
    });

    const unknown = await rejection(
      provider(() => json({ status: "levitating" })).higgsfield.status("r"),
    );
    expect(unknown.message).toMatch(/unknown status "levitating"/);

    const down = await rejection(
      provider(() => new Response("bad gateway", { status: 502 })).higgsfield.status("r"),
    );
    expect([down.status, down.retryable]).toEqual([502, true]);
  });
});

describe("HiggsfieldProvider.cancel", () => {
  it("POSTs /requests/{id}/cancel and shrugs at requests past cancelling", async () => {
    const { higgsfield, calls } = provider(() => new Response(null, { status: 202 }));
    await higgsfield.cancel("req-1");
    expect(calls[0]!.method).toBe("POST");
    expect(calls[0]!.url).toBe(`${BASE_URL}/requests/req-1/cancel`);
    expect(calls[0]!.headers.get("authorization")).toBe("Key kid:ksecret");

    await expect(
      provider(() => json({ detail: "already processing" }, 400)).higgsfield.cancel("req-1"),
    ).resolves.toBeUndefined();

    const error = await rejection(
      provider(() => new Response(null, { status: 500 })).higgsfield.cancel("req-1"),
    );
    expect(error.status).toBe(500);
  });
});

describe("HiggsfieldProvider transport", () => {
  it("times out a call that hangs", async () => {
    const hang: typeof globalThis.fetch = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal!.reason as Error));
      });
    const higgsfield = new HiggsfieldProvider({
      keyId: "kid",
      keySecret: "ksecret",
      baseUrl: BASE_URL,
      imageModel: "m",
      videoModel: null,
      fetch: hang,
      timeoutMs: 25,
    });
    const error = await rejection(higgsfield.status("req-1"));
    expect(error.message).toBe("Higgsfield status timed out after 25 ms");
    expect(error.retryable).toBe(true);
  });

  it("wraps network failures as retryable errors", async () => {
    const offline: typeof globalThis.fetch = () => Promise.reject(new TypeError("fetch failed"));
    const higgsfield = new HiggsfieldProvider({
      keyId: "kid",
      keySecret: "ksecret",
      baseUrl: BASE_URL,
      imageModel: "m",
      videoModel: null,
      fetch: offline,
    });
    const error = await rejection(higgsfield.submit(request()));
    expect(error.message).toBe("Higgsfield submit failed: fetch failed");
    expect(error.retryable).toBe(true);
    expect(error.cause).toBeInstanceOf(TypeError);
  });
});

describe("HiggsfieldProvider model inputs (docs.higgsfield.ai, 30 Nov 2026)", () => {
  it("asks SOUL V2 for its 1080p tier and sends only the fields it reads", async () => {
    const { higgsfield, calls } = provider(() => json({ request_id: "r1" }), {
      imageModel: "higgsfield-ai/soul/v2/standard",
    });
    await higgsfield.submit(request({ prompt: "A clear PET roll on a pallet." }));
    expect(calls[0]!.body).toEqual({
      prompt: "A clear PET roll on a pallet.",
      aspect_ratio: "3:4",
      resolution: "1080p",
      enhance_prompt: false,
      batch_size: 1,
      seed: 42,
    });
  });

  it("sends Marketing Studio a 2k render at the quality set, with the reference pictures", async () => {
    const { higgsfield, calls } = provider(() => json({ request_id: "r1" }), {
      imageModel: "marketing-studio/image/flare",
      imageQuality: "xhigh",
    });
    await higgsfield.submit(
      request({
        prompt: "Stacked clear trays on a steel table.",
        aspectRatio: "9:16",
        referenceImageUrls: ["https://cdn.test/roll.jpg"],
      }),
    );
    expect(calls[0]!.url).toBe(`${BASE_URL}/marketing-studio/image/flare`);
    expect(calls[0]!.body).toEqual({
      prompt: "Stacked clear trays on a steel table.",
      aspect_ratio: "9:16",
      resolution: "2k",
      quality: "xhigh",
      enhance_prompt: false,
      image_urls: ["https://cdn.test/roll.jpg"],
    });
    // Neither model reads a negative prompt, and naming lettering draws it.
    expect(JSON.stringify(calls[0]!.body)).not.toContain(NO_LETTERING);
  });

  it("animates a video take: the still first, then the still through the image-to-video model", async () => {
    let stillDone = false;
    const { higgsfield, calls } = provider(
      (call) => {
        if (call.url.endsWith("/marketing-studio/image/flare"))
          return json({ request_id: "still-1" });
        if (call.url.endsWith("/kling-video/v3.0/pro/image-to-video"))
          return json({ request_id: "clip-1" });
        if (call.url.endsWith("/requests/still-1/status"))
          return json(
            stillDone
              ? { status: "completed", images: [{ url: "https://cdn.test/still.png" }] }
              : { status: "in_progress" },
          );
        if (call.url.endsWith("/requests/clip-1/status"))
          return json({ status: "completed", video: { url: "https://cdn.test/clip.mp4" } });
        return json({}, 404);
      },
      {
        imageModel: "marketing-studio/image/flare",
        videoModel: "kling-video/v3.0/pro/image-to-video",
      },
    );
    expect(higgsfield.capabilities()).toEqual({ image: true, video: true, maxVideoSec: 15 });

    const submitted = await higgsfield.submit(
      request({ kind: "VIDEO", durationSec: 3.5, motionNote: "Slow push in on the roll" }),
    );
    expect(submitted.model).toBe("kling-video/v3.0/pro/image-to-video");
    expect(calls[0]!.url).toBe(`${BASE_URL}/marketing-studio/image/flare`);

    expect(await higgsfield.status(submitted.jobId)).toEqual({ state: "running" });
    stillDone = true;
    const moved = await higgsfield.status(submitted.jobId);
    expect(moved.state).toBe("running");
    expect(moved.continueAs).toBeTruthy();
    const animate = calls.find((call) => call.url.endsWith("/image-to-video"))!;
    expect(animate.headers.get("idempotency-key")).toBe("enmo-animate-still-1");
    expect(animate.body).toMatchObject({
      image_url: "https://cdn.test/still.png",
      duration: 4,
      sound: "off",
    });
    expect((animate.body as { prompt: string }).prompt).toContain("Slow push in on the roll");

    expect(await higgsfield.status(moved.continueAs!)).toEqual({
      state: "succeeded",
      outputs: [
        { url: "https://cdn.test/clip.mp4", mimeType: "video/mp4" },
        { url: "https://cdn.test/still.png", mimeType: "image/png" },
      ],
    });
  });
});

describe("HiggsfieldProvider reference photos", () => {
  it("uploads the client's photos to Higgsfield's storage and passes their public URLs", async () => {
    const { higgsfield, calls } = provider(
      (call) => {
        if (call.url.endsWith("/files/generate-upload-url"))
          return json({
            public_url: "https://cdn.test/input/roll.jpeg",
            upload_url: "https://storage.test/presigned",
            content_type: "image/jpeg",
            upload_headers: {
              "Content-Type": "image/jpeg",
              "x-amz-tagging": "retention=temporary",
            },
          });
        if (call.url === "https://storage.test/presigned")
          return new Response(null, { status: 200 });
        return json({ request_id: "r1" });
      },
      { imageModel: "marketing-studio/image/flare" },
    );
    await higgsfield.submit(
      request({ referenceImages: [{ bytes: new Uint8Array([1, 2, 3]), mimeType: "image/jpeg" }] }),
    );
    const put = calls.find((call) => call.url === "https://storage.test/presigned")!;
    expect(put.method).toBe("PUT");
    // The presigned URL never gets our credentials.
    expect(put.headers.get("authorization")).toBeNull();
    expect(put.headers.get("x-amz-tagging")).toBe("retention=temporary");
    const submit = calls.find((call) => call.url.endsWith("/marketing-studio/image/flare"))!;
    expect((submit.body as { image_urls: string[] }).image_urls).toEqual([
      "https://cdn.test/input/roll.jpeg",
    ]);
  });

  it("sends no photos to a model that takes none", async () => {
    const { higgsfield, calls } = provider(() => json({ request_id: "r1" }), {
      imageModel: "higgsfield-ai/soul/v2/standard",
    });
    await higgsfield.submit(
      request({ referenceImages: [{ bytes: new Uint8Array([1]), mimeType: "image/jpeg" }] }),
    );
    expect(calls).toHaveLength(1);
  });
});
