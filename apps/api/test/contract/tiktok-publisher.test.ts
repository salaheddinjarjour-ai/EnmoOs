import {
  PublishError,
  TIKTOK_INIT_MARKER,
  TikTokPublisher,
  createPublisher,
  type DecryptedAccount,
  type PublishMedia,
  type PublishOutcome,
  type PublishPayload,
  type PublishResume,
} from "@enmo/providers";
import { publishedCaption } from "@enmo/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadConfig, type EnvSource } from "../../src/config";
import { publisherConfigFrom } from "../../src/deps";
import {
  FAKE_TIKTOK_USER,
  TIKTOK_ERRORS,
  fakeTikTokEnv,
  startFakeTikTok,
  type FakeTikTok,
} from "../fakes/tiktok";

/*
 * The real TikTokPublisher (DESIGN §F "TikTok") against the fake TikTok: the exact Content Posting
 * API sequence of a pulled video and of a photo post, SELF_ONLY until the app is audited, the
 * publish_id kept as the job's container so a retry resumes the status polling, and how TikTok's
 * refusals become PublishErrors the publish service can act on.
 */

let tiktok: FakeTikTok;

beforeAll(async () => {
  tiktok = await startFakeTikTok();
});

afterAll(async () => {
  await tiktok.close();
});

beforeEach(() => {
  tiktok.reset();
});

const CREATOR_INFO = "POST /v2/post/publish/creator_info/query/";
const VIDEO_INIT = "POST /v2/post/publish/video/init/";
const CONTENT_INIT = "POST /v2/post/publish/content/init/";
const STATUS = "POST /v2/post/publish/status/fetch/";
const TOKEN = "act.seeded-token";

const account: DecryptedAccount = {
  id: "acc_tt",
  platform: "TIKTOK",
  externalId: FAKE_TIKTOK_USER.openId,
  handle: FAKE_TIKTOK_USER.username,
  accessToken: TOKEN,
  meta: { openId: FAKE_TIKTOK_USER.openId, username: FAKE_TIKTOK_USER.username, source: "oauth" },
};

const ASSETS = "https://assets.enmo.marketing/clients/c1";
const video: PublishMedia = {
  kind: "VIDEO",
  url: `${ASSETS}/variants/reel.mp4`,
  width: 1080,
  height: 1920,
  durationSec: 15,
  mimeType: "video/mp4",
};
const frame = (n: number): PublishMedia => ({
  kind: "IMAGE",
  url: `${ASSETS}/variants/frame-${n}.jpg`,
  width: 1080,
  height: 1920,
  mimeType: "image/jpeg",
});

function payload(overrides: Partial<PublishPayload> = {}): PublishPayload {
  return {
    platform: "TIKTOK",
    postType: "TIKTOK",
    variantId: "var_tt",
    caption: "The first sip after iftar.",
    altText: null,
    hashtags: ["#iced"],
    media: [video],
    ...overrides,
  } as PublishPayload;
}

function publisherFor(env: EnvSource = {}): TikTokPublisher {
  const config = loadConfig({
    NODE_ENV: "test",
    PUBLISH_MODE: "live",
    ...fakeTikTokEnv(tiktok.url),
    ...env,
  });
  const publisher = createPublisher("TIKTOK", publisherConfigFrom(config));
  expect(publisher).toBeInstanceOf(TikTokPublisher);
  return publisher as TikTokPublisher;
}

function resume(containerId: string | null = null) {
  const saved: string[] = [];
  const value: PublishResume = {
    containerId,
    onContainer: (id) => {
      saved.push(id);
      return Promise.resolve();
    },
  };
  return { value, saved };
}

/** publish(), then poll() until TikTok is done: the outcome and every container handed over. */
async function publishToEnd(publisher: TikTokPublisher, value: PublishPayload) {
  const { value: resumeWith, saved } = resume();
  let outcome: PublishOutcome = await publisher.publish(value, account, resumeWith);
  for (let polls = 0; outcome.status === "processing" && polls < 10; polls += 1) {
    outcome = await publisher.poll(outcome.containerId, account, value);
  }
  return { outcome, saved };
}

async function failure(promise: Promise<unknown>): Promise<PublishError> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(PublishError);
  return error as PublishError;
}

describe("TikTok video", () => {
  it("creator_info → video/init pulling the URL, SELF_ONLY and is_aigc → status/fetch until complete", async () => {
    tiktok.controls.statusPolls = 2;
    const publisher = publisherFor();
    const { outcome, saved } = await publishToEnd(publisher, payload());
    const [post] = [...tiktok.state.posts.values()];

    expect(tiktok.sequence()).toEqual([CREATOR_INFO, VIDEO_INIT, STATUS, STATUS, STATUS]);
    for (const call of tiktok.calls) {
      expect(call.headers.authorization).toBe(`Bearer ${TOKEN}`);
      expect(call.headers["content-type"]).toContain("application/json");
    }
    expect(tiktok.calls[1]!.body).toEqual({
      post_info: {
        title: publishedCaption("The first sip after iftar.", ["#iced"]),
        privacy_level: "SELF_ONLY",
        disable_duet: false,
        disable_comment: false,
        disable_stitch: false,
        video_cover_timestamp_ms: 1000,
        is_aigc: true,
      },
      source_info: { source: "PULL_FROM_URL", video_url: video.url },
    });
    // The init marker first, then TikTok's publish_id in its place the moment the init answers.
    expect(saved).toEqual([TIKTOK_INIT_MARKER, post!.publishId]);
    expect(tiktok.calls.slice(2).map((call) => call.body)).toEqual([
      { publish_id: post!.publishId },
      { publish_id: post!.publishId },
      { publish_id: post!.publishId },
    ]);
    // SELF_ONLY: TikTok completes the post without a public id.
    expect(outcome).toEqual({
      status: "published",
      externalId: post!.publishId,
      liveUrl: `https://www.tiktok.com/@${FAKE_TIKTOK_USER.username}`,
      note: expect.stringContaining("SELF_ONLY") as string,
    });
  });

  it("posts publicly once the app is audited, and links the video", async () => {
    const publisher = publisherFor({ TIKTOK_APP_AUDITED: "true" });
    const { outcome } = await publishToEnd(publisher, payload());
    const [post] = [...tiktok.state.posts.values()];
    expect(post!.postInfo.privacy_level).toBe("PUBLIC_TO_EVERYONE");
    expect(outcome).toEqual({
      status: "published",
      externalId: post!.postId,
      liveUrl: `https://www.tiktok.com/@${FAKE_TIKTOK_USER.username}/video/${post!.postId}`,
      note: null,
    });
    // An int64 id past 2^53, every digit kept.
    expect(post!.postId).toMatch(/^73\d{17}$/);
  });

  it("resumes a publish_id from an earlier attempt: status checks only, never a second init", async () => {
    tiktok.controls.statusPolls = 1;
    const publisher = publisherFor();
    const first = await publisher.publish(payload(), account, resume().value);
    expect(first.status).toBe("processing");
    const containerId = first.status === "processing" ? first.containerId : "";
    tiktok.calls.length = 0;

    const again = await publisher.publish(payload(), account, resume(containerId).value);
    expect(again).toEqual({ status: "processing", containerId });
    const done = await publisher.publish(payload(), account, resume(containerId).value);
    expect(done.status).toBe("published");
    expect(tiktok.sequence()).toEqual([STATUS, STATUS]);
    expect(tiktok.state.posts.size).toBe(1);
  });

  it("refuses a video longer than the creator may post before initialising it", async () => {
    tiktok.controls.creator.max_video_post_duration_sec = 10;
    const error = await failure(publisherFor().publish(payload(), account, resume().value));
    expect(error.code).toBe("INVALID_PAYLOAD");
    expect(tiktok.sequence()).toEqual([CREATOR_INFO]);
  });
});

describe("TikTok photo mode", () => {
  it("creator_info → content/init with the frames in order → status/fetch → /photo/<id>", async () => {
    const publisher = publisherFor({ TIKTOK_APP_AUDITED: "true" });
    const frames = [frame(1), frame(2), frame(3)];
    const value = payload({ postType: "CAROUSEL", media: frames });
    const { outcome } = await publishToEnd(publisher, value);
    const [post] = [...tiktok.state.posts.values()];

    expect(tiktok.sequence()).toEqual([CREATOR_INFO, CONTENT_INIT, STATUS]);
    expect(tiktok.calls[1]!.body).toEqual({
      post_info: {
        title: "The first sip after iftar.",
        description: publishedCaption("The first sip after iftar.", ["#iced"]),
        privacy_level: "PUBLIC_TO_EVERYONE",
        disable_comment: false,
        auto_add_music: true,
        is_aigc: true,
      },
      source_info: {
        source: "PULL_FROM_URL",
        photo_images: frames.map((item) => item.url),
        photo_cover_index: 0,
      },
      post_mode: "DIRECT_POST",
      media_type: "PHOTO",
    });
    expect(post!.mediaType).toBe("PHOTO");
    expect(outcome).toMatchObject({
      status: "published",
      externalId: post!.postId,
      liveUrl: `https://www.tiktok.com/@${FAKE_TIKTOK_USER.username}/photo/${post!.postId}`,
    });
  });

  it("posts a single still as a one-photo post", async () => {
    await publishToEnd(publisherFor(), payload({ postType: "STATIC", media: [frame(1)] }));
    expect(tiktok.sequence()).toEqual([CREATOR_INFO, CONTENT_INIT, STATUS]);
    expect(tiktok.calls[1]!.body).toMatchObject({
      source_info: { photo_images: [frame(1).url] },
      post_info: { privacy_level: "SELF_ONLY" },
    });
  });
});

describe("TikTok refusals", () => {
  it("a token TikTok no longer accepts is AUTH, so the account is marked", async () => {
    tiktok.failNext({ match: /creator_info/, ...TIKTOK_ERRORS.accessTokenInvalid });
    const error = await failure(publisherFor().publish(payload(), account, resume().value));
    expect(error).toMatchObject({ code: "AUTH", retryable: false, status: 401 });
    expect(tiktok.sequence()).toEqual([CREATOR_INFO]);
  });

  it("a rate limit is retryable, and nothing was created", async () => {
    tiktok.failNext({ match: /video\/init/, ...TIKTOK_ERRORS.rateLimited });
    const error = await failure(publisherFor().publish(payload(), account, resume().value));
    expect(error).toMatchObject({ code: "RATE_LIMITED", retryable: true });
    expect(tiktok.state.posts.size).toBe(0);
  });

  it("an unverified media domain is permanent and says what to do", async () => {
    tiktok.controls.verifiedUrlPrefixes = ["https://cdn.example-verified.com/"];
    const error = await failure(publisherFor().publish(payload(), account, resume().value));
    expect(error).toMatchObject({ code: "REJECTED", retryable: false });
    expect(error.message).toContain("verify the asset domain in the TikTok developer portal");
    expect(error.message).toContain("url_ownership_unverified");
  });

  it("the creator's daily cap is permanent with a clear message", async () => {
    tiktok.failNext({ match: /content\/init/, ...TIKTOK_ERRORS.tooManyPosts });
    const error = await failure(
      publisherFor().publish(
        payload({ postType: "STATIC", media: [frame(1)] }),
        account,
        resume().value,
      ),
    );
    expect(error).toMatchObject({ code: "REJECTED", retryable: false });
    expect(error.message).toContain("daily limit");
  });

  it("a privacy level the creator doesn't offer stops before the init", async () => {
    tiktok.controls.creator.privacy_level_options = ["PUBLIC_TO_EVERYONE"];
    const error = await failure(publisherFor().publish(payload(), account, resume().value));
    expect(error.code).toBe("REJECTED");
    expect(tiktok.sequence()).toEqual([CREATOR_INFO]);
  });

  it("a post TikTok gives up on fails with its reason", async () => {
    tiktok.controls.outcome = { status: "FAILED", failReason: "video_pull_failed" };
    const error = await failure(publishToEnd(publisherFor(), payload()));
    expect(error).toMatchObject({ code: "MEDIA_FAILED", retryable: false });
    expect(error.message).toContain("video_pull_failed");
  });

  it("an unknown publish_id is refused, not initialised again", async () => {
    const error = await failure(publisherFor().poll("v_pub_url~v2.404", account, payload()));
    expect(error.code).toBe("REJECTED");
    expect(tiktok.sequence()).toEqual([STATUS]);
  });
});
