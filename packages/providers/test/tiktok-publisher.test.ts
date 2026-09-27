import { describe, expect, it } from "vitest";
import {
  PublishError,
  TIKTOK_AUTH_DEFAULT_BASE_URL,
  TIKTOK_INIT_MARKER,
  TikTokPublisher,
  hasUnconfirmedPost,
  withoutPostingMarker,
  validatePublishPayload,
  type DecryptedAccount,
  type PublishMedia,
  type PublishPayload,
  type PublishResume,
  type TikTokConfig,
} from "../src";
import {
  creatorIssues,
  tiktokPayloadIssues,
  tiktokPhotoTitle,
  type CreatorInfo,
} from "../src/publish/tiktok-post";

/*
 * TikTokPublisher's request shapes and decisions against a scripted fetch (DESIGN §F "TikTok"):
 * creator_info → video/init or content/init (PULL_FROM_URL, is_aigc, SELF_ONLY until audited) →
 * status/fetch, resuming a publish_id instead of initialising again, the TikTok rules checked
 * before any call, and how each TikTok error becomes a PublishError.
 */

const BASE = "https://open.tiktokapis.test";
const config: TikTokConfig = {
  clientKey: "ck",
  clientSecret: "cs",
  baseUrl: BASE,
  authBaseUrl: TIKTOK_AUTH_DEFAULT_BASE_URL,
  redirectUri: "https://api.enmo.marketing/v1/oauth/tiktok/callback",
  audited: false,
};

const account: DecryptedAccount = {
  id: "acc_tt",
  platform: "TIKTOK",
  externalId: "open-1",
  handle: "qahwa.co",
  accessToken: "act.secret-token",
  meta: { openId: "open-1", username: "qahwa.co", source: "oauth" },
};

const video: PublishMedia = {
  kind: "VIDEO",
  url: "https://assets.enmo.marketing/clients/c1/v1.mp4",
  width: 1080,
  height: 1920,
  durationSec: 14,
  mimeType: "video/mp4",
};
const photo = (n: number): PublishMedia => ({
  kind: "IMAGE",
  url: `https://assets.enmo.marketing/clients/c1/frames/f${n}.jpg`,
  width: 1080,
  height: 1920,
  mimeType: "image/jpeg",
});

function payload(overrides: Partial<PublishPayload> = {}): PublishPayload {
  return {
    platform: "TIKTOK",
    postType: "TIKTOK",
    variantId: "var_tt",
    caption: "The first sip after iftar.\nCold brew, done properly.",
    altText: null,
    hashtags: ["#iced", "ramadan"],
    media: [video],
    ...overrides,
  } as PublishPayload;
}

const CREATOR = {
  creator_username: "qahwa.co",
  creator_nickname: "Qahwa Co",
  privacy_level_options: ["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "SELF_ONLY"],
  comment_disabled: false,
  duet_disabled: false,
  stitch_disabled: true,
  max_video_post_duration_sec: 300,
};

interface Answer {
  status?: number;
  body?: unknown;
  text?: string;
  error?: Error;
}

interface Sent {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

const ok = (data: unknown): Answer => ({
  body: { data, error: { code: "ok", message: "", log_id: "log-ok" } },
});
const refused = (status: number, code: string, message = `${code} happened`): Answer => ({
  status,
  body: { data: {}, error: { code, message, log_id: "log-err" } },
});

function urlOf(input: string | URL | Request): string {
  return input instanceof Request ? input.url : input.toString();
}

/** A fetch answering each call with the next scripted answer, recording what was sent. */
function scripted(...answers: Answer[]) {
  const sent: Sent[] = [];
  const fetch = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const raw = typeof init?.body === "string" ? init.body : null;
    sent.push({
      method: init?.method ?? "GET",
      url: urlOf(input),
      headers,
      body:
        raw && headers["content-type"]?.startsWith("application/json")
          ? (JSON.parse(raw) as unknown)
          : raw,
    });
    const answer = answers.shift();
    if (!answer) return Promise.reject(new Error(`Unscripted call to ${urlOf(input)}`));
    if (answer.error) return Promise.reject(answer.error);
    return Promise.resolve(
      new Response(answer.text ?? JSON.stringify(answer.body), {
        status: answer.status ?? 200,
        headers: { "content-type": "application/json" },
      }),
    );
  };
  return {
    fetch,
    sent,
    paths: () => sent.map((call) => `${call.method} ${new URL(call.url).pathname}`),
  };
}

function publisher(fetch: typeof globalThis.fetch, overrides: Partial<TikTokConfig> = {}) {
  return new TikTokPublisher({ ...config, ...overrides, fetch });
}

async function failure(promise: Promise<unknown>): Promise<PublishError> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(PublishError);
  return error as PublishError;
}

/** What the publisher hands the job's containerId, in order (null: it was cleared). */
function resume(containerId: string | null = null) {
  const saved: (string | null)[] = [];
  const value: PublishResume = {
    containerId,
    onContainer: (id) => {
      saved.push(id);
      return Promise.resolve();
    },
    onContainerCleared: () => {
      saved.push(null);
      return Promise.resolve();
    },
  };
  return { value, saved };
}

const CREATOR_INFO = "POST /v2/post/publish/creator_info/query/";
const VIDEO_INIT = "POST /v2/post/publish/video/init/";
const CONTENT_INIT = "POST /v2/post/publish/content/init/";
const STATUS = "POST /v2/post/publish/status/fetch/";

describe("TikTokPublisher.publish", () => {
  it("asks creator_info, pulls the video with SELF_ONLY while unaudited, and hands the publish_id over", async () => {
    const http = scripted(ok(CREATOR), ok({ publish_id: "v_pub_url~v2.1" }));
    const { value, saved } = resume();
    const outcome = await publisher(http.fetch).publish(payload(), account, value);

    expect(outcome).toEqual({ status: "processing", containerId: "v_pub_url~v2.1" });
    // The marker goes on record before the init, the publish_id as soon as TikTok answers it.
    expect(saved).toEqual([TIKTOK_INIT_MARKER, "v_pub_url~v2.1"]);
    expect(http.paths()).toEqual([CREATOR_INFO, VIDEO_INIT]);
    for (const call of http.sent) {
      expect(call.headers.authorization).toBe("Bearer act.secret-token");
      expect(call.headers["content-type"]).toBe("application/json; charset=UTF-8");
      expect(call.url.startsWith(BASE)).toBe(true);
    }
    expect(http.sent[0]!.body).toEqual({});
    expect(http.sent[1]!.body).toEqual({
      post_info: {
        title: "The first sip after iftar.\nCold brew, done properly.\n\n#iced #ramadan",
        privacy_level: "SELF_ONLY",
        disable_duet: false,
        disable_comment: false,
        disable_stitch: true,
        video_cover_timestamp_ms: 1000,
        is_aigc: true,
      },
      source_info: { source: "PULL_FROM_URL", video_url: video.url },
    });
  });

  it("posts stills in photo mode: content/init with every image in order", async () => {
    const http = scripted(ok(CREATOR), ok({ publish_id: "p_pub_url~v2.9" }));
    const carousel = payload({ postType: "CAROUSEL", media: [photo(1), photo(2), photo(3)] });
    const outcome = await publisher(http.fetch).publish(carousel, account, resume().value);

    expect(outcome).toEqual({ status: "processing", containerId: "p_pub_url~v2.9" });
    expect(http.paths()).toEqual([CREATOR_INFO, CONTENT_INIT]);
    expect(http.sent[1]!.body).toEqual({
      post_info: {
        title: "The first sip after iftar.",
        description: "The first sip after iftar.\nCold brew, done properly.\n\n#iced #ramadan",
        privacy_level: "SELF_ONLY",
        disable_comment: false,
        auto_add_music: true,
        is_aigc: true,
      },
      source_info: {
        source: "PULL_FROM_URL",
        photo_images: [photo(1).url, photo(2).url, photo(3).url],
        photo_cover_index: 0,
      },
      post_mode: "DIRECT_POST",
      media_type: "PHOTO",
    });
  });

  it("posts publicly once the app is audited, or at the creator's first option", async () => {
    const publicHttp = scripted(ok(CREATOR), ok({ publish_id: "v_1" }));
    await publisher(publicHttp.fetch, { audited: true }).publish(
      payload(),
      account,
      resume().value,
    );
    expect(publicHttp.sent[1]!.body).toMatchObject({
      post_info: { privacy_level: "PUBLIC_TO_EVERYONE" },
    });

    const friendsOnly = { ...CREATOR, privacy_level_options: ["FOLLOWER_OF_CREATOR", "SELF_ONLY"] };
    const firstHttp = scripted(ok(friendsOnly), ok({ publish_id: "v_2" }));
    await publisher(firstHttp.fetch, { audited: true }).publish(payload(), account, resume().value);
    expect(firstHttp.sent[1]!.body).toMatchObject({
      post_info: { privacy_level: "FOLLOWER_OF_CREATOR" },
    });
  });

  it("keeps comments, duets and stitches on unless the creator turned them off", async () => {
    const creator = {
      ...CREATOR,
      comment_disabled: true,
      duet_disabled: true,
      stitch_disabled: false,
    };
    const http = scripted(ok(creator), ok({ publish_id: "v_3" }));
    await publisher(http.fetch).publish(payload(), account, resume().value);
    expect(http.sent[1]!.body).toMatchObject({
      post_info: { disable_comment: true, disable_duet: true, disable_stitch: false },
    });
  });

  it("resumes a publish_id with a status check and never initialises again", async () => {
    const http = scripted(ok({ status: "PROCESSING_DOWNLOAD" }));
    const { value, saved } = resume("v_pub_url~v2.1");
    const outcome = await publisher(http.fetch).publish(payload(), account, value);
    expect(outcome).toEqual({ status: "processing", containerId: "v_pub_url~v2.1" });
    expect(http.paths()).toEqual([STATUS]);
    expect(http.sent[0]!.body).toEqual({ publish_id: "v_pub_url~v2.1" });
    expect(saved).toEqual([]);

    const refusedResume = await failure(
      publisher(scripted().fetch).publish(payload(), account, resume("IG_IMAGE;items=1").value),
    );
    expect(refusedResume.code).toBe("REJECTED");
  });

  it("refuses the post before any call when TikTok couldn't take it", async () => {
    const cases: PublishPayload[] = [
      // Photo mode takes 1 to 35 images, JPEG or WebP.
      payload({ postType: "CAROUSEL", media: Array.from({ length: 36 }, (_, i) => photo(i)) }),
      payload({ postType: "STATIC", media: [{ ...photo(1), mimeType: "image/png" }] }),
      // A video's title is its caption with the hashtags: 2200 characters at most.
      payload({ caption: "x".repeat(2190), hashtags: ["#iced", "#ramadan"] }),
      // TikTok pulls media itself: a live publish needs public https URLs.
      payload({ media: [{ ...video, url: "http://localhost:4000/files/v1.mp4" }] }),
    ];
    for (const value of cases) {
      const http = scripted();
      const error = await failure(publisher(http.fetch).publish(value, account, resume().value));
      expect(error.code, JSON.stringify(error.issues)).toBe("INVALID_PAYLOAD");
      expect(http.sent).toEqual([]);
    }
  });

  it("refuses a video longer than the creator may post, after creator_info and before the init", async () => {
    const http = scripted(ok({ ...CREATOR, max_video_post_duration_sec: 10 }));
    const error = await failure(publisher(http.fetch).publish(payload(), account, resume().value));
    expect(error.code).toBe("INVALID_PAYLOAD");
    expect(error.issues).toEqual([
      {
        path: "media[0].durationSec",
        message: "TikTok lets @qahwa.co post videos of up to 10s; this one runs 14s.",
      },
    ]);
    expect(http.paths()).toEqual([CREATOR_INFO]);
  });

  it("refuses a privacy level the creator doesn't offer, without an init", async () => {
    const http = scripted(ok({ ...CREATOR, privacy_level_options: ["PUBLIC_TO_EVERYONE"] }));
    const error = await failure(publisher(http.fetch).publish(payload(), account, resume().value));
    expect(error).toMatchObject({ code: "REJECTED", retryable: false });
    expect(error.message).toContain("doesn't offer SELF_ONLY");
    expect(http.paths()).toEqual([CREATOR_INFO]);
  });

  it("needs the app's credentials and a TikTok account", async () => {
    const http = scripted();
    const noApp = await failure(
      publisher(http.fetch, { clientKey: null }).publish(payload(), account, resume().value),
    );
    expect(noApp.code).toBe("NOT_CONFIGURED");
    expect(
      (await failure(publisher(http.fetch).publish(payload(), null, resume().value))).code,
    ).toBe("NOT_CONFIGURED");
    const instagram = { ...account, platform: "INSTAGRAM" as const };
    expect(
      (await failure(publisher(http.fetch).publish(payload(), instagram, resume().value))).code,
    ).toBe("NOT_CONFIGURED");
    expect(http.sent).toEqual([]);
  });

  it("stops for a person when the init may have gone through unanswered", async () => {
    const lost = scripted(ok(CREATOR), { error: new TypeError("socket hang up") });
    const dropped = await failure(
      publisher(lost.fetch).publish(payload(), account, resume().value),
    );
    expect(dropped).toMatchObject({ code: "UNCONFIRMED", retryable: false });
    expect(dropped.message).toContain("check the creator's TikTok profile");

    const garbled = scripted(ok(CREATOR), { text: "<html>gateway</html>" });
    expect(
      (await failure(publisher(garbled.fetch).publish(payload(), account, resume().value))).code,
    ).toBe("UNCONFIRMED");

    const noId = scripted(ok(CREATOR), ok({}));
    expect(
      (await failure(publisher(noId.fetch).publish(payload(), account, resume().value))).code,
    ).toBe("UNCONFIRMED");

    // Accepted, but the publish_id couldn't be stored: a retry would post a second copy.
    const stored = scripted(ok(CREATOR), ok({ publish_id: "v_4" }));
    const unsaved = await failure(
      publisher(stored.fetch).publish(payload(), account, {
        containerId: null,
        onContainer: (id) =>
          id === TIKTOK_INIT_MARKER
            ? Promise.resolve()
            : Promise.reject(new Error("database down")),
      }),
    );
    expect(unsaved.code).toBe("UNCONFIRMED");
    expect(unsaved.message).toContain("v_4");
  });

  it("sends no init while the marker can't be recorded: that failure is simply retried", async () => {
    const http = scripted(ok(CREATOR));
    const down = new Error("database down");
    await expect(
      publisher(http.fetch).publish(payload(), account, {
        containerId: null,
        onContainer: () => Promise.reject(down),
      }),
    ).rejects.toBe(down);
    expect(http.paths()).toEqual([CREATOR_INFO]);
  });

  it("clears the marker when TikTok refuses the init outright, and keeps it when the answer was lost", async () => {
    const refusedInit = scripted(ok(CREATOR), refused(429, "rate_limit_exceeded"));
    const cleared = resume();
    const error = await failure(
      publisher(refusedInit.fetch).publish(payload(), account, cleared.value),
    );
    expect(error).toMatchObject({ code: "RATE_LIMITED", retryable: true });
    expect(cleared.saved).toEqual([TIKTOK_INIT_MARKER, null]);

    const lost = scripted(ok(CREATOR), { error: new TypeError("socket hang up") });
    const kept = resume();
    expect(
      (await failure(publisher(lost.fetch).publish(payload(), account, kept.value))).code,
    ).toBe("UNCONFIRMED");
    expect(kept.saved).toEqual([TIKTOK_INIT_MARKER]);
  });

  it("stops at a marker left by a worker that died before recording the publish_id", async () => {
    const http = scripted();
    const error = await failure(
      publisher(http.fetch).publish(payload(), account, resume(TIKTOK_INIT_MARKER).value),
    );
    expect(error).toMatchObject({ code: "UNCONFIRMED", retryable: false });
    expect(error.message).toContain("check the creator's TikTok profile");
    expect(http.sent).toEqual([]);
    expect(
      (await failure(publisher(http.fetch).poll(TIKTOK_INIT_MARKER, account, payload()))).code,
    ).toBe("UNCONFIRMED");

    // The publish service words the stalled job's alert with it; a person's retry clears it.
    expect(hasUnconfirmedPost(TIKTOK_INIT_MARKER)).toBe(true);
    expect(withoutPostingMarker(TIKTOK_INIT_MARKER)).toBeNull();
    expect(hasUnconfirmedPost("v_pub_url~v2.1")).toBe(false);
    expect(withoutPostingMarker("v_pub_url~v2.1")).toBe("v_pub_url~v2.1");
  });
});

describe("TikTokPublisher.poll", () => {
  it("reports processing until PUBLISH_COMPLETE, then the post's live URL", async () => {
    const http = scripted(
      ok({ status: "PROCESSING_UPLOAD" }),
      // As TikTok sends it: an int64 JSON number, past what a double holds.
      {
        text: '{"data":{"status":"PUBLISH_COMPLETE","publicaly_available_post_id":[7300000000000000001]},"error":{"code":"ok","message":"","log_id":"l"}}',
      },
    );
    const tiktok = publisher(http.fetch, { audited: true });
    expect(await tiktok.poll("v_pub_url~v2.1", account, payload())).toEqual({
      status: "processing",
      containerId: "v_pub_url~v2.1",
    });
    // Every digit of the id survives.
    expect(await tiktok.poll("v_pub_url~v2.1", account, payload())).toEqual({
      status: "published",
      externalId: "7300000000000000001",
      liveUrl: "https://www.tiktok.com/@qahwa.co/video/7300000000000000001",
      note: null,
    });
    expect(http.paths()).toEqual([STATUS, STATUS]);
  });

  it("links a photo post under /photo/", async () => {
    const http = scripted(ok({ status: "PUBLISH_COMPLETE", publicaly_available_post_id: ["42"] }));
    const outcome = await publisher(http.fetch).poll(
      "p_pub_url~v2.1",
      account,
      payload({ postType: "STATIC", media: [photo(1)] }),
    );
    expect(outcome).toMatchObject({ liveUrl: "https://www.tiktok.com/@qahwa.co/photo/42" });
  });

  it("links a SELF_ONLY post, which has no public id, to the creator's profile and says so", async () => {
    const http = scripted(ok({ status: "PUBLISH_COMPLETE", publicaly_available_post_id: [] }));
    const outcome = await publisher(http.fetch).poll("v_pub_url~v2.1", account, payload());
    expect(outcome).toEqual({
      status: "published",
      externalId: "v_pub_url~v2.1",
      liveUrl: "https://www.tiktok.com/@qahwa.co",
      note: expect.stringContaining("SELF_ONLY") as string,
    });
  });

  it("asks creator_info for the username when the account doesn't store one", async () => {
    const http = scripted(
      ok({ status: "PUBLISH_COMPLETE", publicaly_available_post_id: ["7"] }),
      ok({ ...CREATOR, creator_username: "qahwa.coffee" }),
    );
    const bare = { ...account, meta: {} };
    const outcome = await publisher(http.fetch).poll("v_1", bare, payload());
    expect(outcome).toMatchObject({ liveUrl: "https://www.tiktok.com/@qahwa.coffee/video/7" });
    expect(http.paths()).toEqual([STATUS, CREATOR_INFO]);
  });

  it("turns FAILED and inbox deliveries into permanent errors that spend the publish_id", async () => {
    const pulled = scripted(ok({ status: "FAILED", fail_reason: "video_pull_failed" }));
    const error = await failure(publisher(pulled.fetch).poll("v_1", account, payload()));
    expect(error).toMatchObject({ code: "MEDIA_FAILED", retryable: false, containerSpent: true });
    expect(error.message).toContain("couldn't download the video");

    const removed = scripted(ok({ status: "FAILED", fail_reason: "auth_removed" }));
    expect(await failure(publisher(removed.fetch).poll("v_1", account, payload()))).toMatchObject({
      code: "AUTH",
      containerSpent: true,
    });

    const unknown = scripted(ok({ status: "FAILED" }));
    expect(await failure(publisher(unknown.fetch).poll("v_1", account, payload()))).toMatchObject({
      code: "MEDIA_FAILED",
      containerSpent: true,
    });

    const inbox = scripted(ok({ status: "SEND_TO_USER_INBOX" }));
    expect(await failure(publisher(inbox.fetch).poll("v_1", account, payload()))).toMatchObject({
      code: "REJECTED",
      retryable: false,
      containerSpent: true,
    });

    // A refusal of the call itself leaves the post as it is: its publish_id still holds.
    const refusedToken = scripted(refused(401, "access_token_invalid"));
    expect(
      await failure(publisher(refusedToken.fetch).poll("v_1", account, payload())),
    ).toMatchObject({ code: "AUTH", containerSpent: false });
  });
});

describe("TikTok errors", () => {
  const cases: [Answer, string, boolean, string?][] = [
    [refused(401, "access_token_invalid"), "AUTH", false],
    [refused(401, "scope_not_authorized"), "AUTH", false, "video.publish"],
    [refused(429, "rate_limit_exceeded"), "RATE_LIMITED", true],
    [refused(403, "spam_risk_too_many_posts"), "REJECTED", false, "daily limit"],
    [refused(403, "spam_risk_user_banned_from_posting"), "REJECTED", false, "blocked"],
    [
      refused(403, "url_ownership_unverified"),
      "REJECTED",
      false,
      "verify the asset domain in the TikTok developer portal",
    ],
    [refused(403, "privacy_level_option_mismatch"), "REJECTED", false, "privacy level"],
    [
      refused(403, "unaudited_client_can_only_post_to_private_accounts"),
      "REJECTED",
      false,
      "private accounts",
    ],
    [refused(403, "reached_active_user_cap"), "RATE_LIMITED", true],
    [refused(500, "internal_error"), "UNAVAILABLE", true],
    [refused(400, "invalid_params", "photo_images is empty"), "REJECTED", false, "photo_images"],
  ];

  it.each(cases)("maps %j at init", async (answer, code, retryable, text) => {
    const http = scripted(ok(CREATOR), answer);
    const error = await failure(publisher(http.fetch).publish(payload(), account, resume().value));
    expect(error).toMatchObject({ code, retryable });
    if (text) expect(error.message).toContain(text);
    expect(error.message).not.toContain("act.secret-token");
  });

  it("maps creator_info and status/fetch refusals the same way", async () => {
    const creator = scripted(refused(401, "access_token_invalid"));
    expect(
      (await failure(publisher(creator.fetch).publish(payload(), account, resume().value))).code,
    ).toBe("AUTH");
    const status = scripted(refused(429, "rate_limit_exceeded"));
    expect(await failure(publisher(status.fetch).poll("v_1", account, payload()))).toMatchObject({
      code: "RATE_LIMITED",
      retryable: true,
    });
    const outage = scripted({ error: new TypeError("fetch failed") });
    expect(await failure(publisher(outage.fetch).poll("v_1", account, payload()))).toMatchObject({
      code: "UNAVAILABLE",
      retryable: true,
    });
  });
});

describe("TikTok payload rules", () => {
  const creator = (max?: number): CreatorInfo => ({
    creator_username: "qahwa.co",
    privacy_level_options: ["SELF_ONLY"],
    ...(max === undefined ? {} : { max_video_post_duration_sec: max }),
  });

  it("takes photo posts of 1 to 35 JPEG or WebP images, and a single still for STATIC", () => {
    const paths = (value: PublishPayload) =>
      validatePublishPayload(value).map((issue) => issue.path);
    expect(paths(payload({ postType: "CAROUSEL", media: [photo(1)] }))).toEqual([]);
    expect(
      paths(
        payload({ postType: "CAROUSEL", media: Array.from({ length: 35 }, (_, i) => photo(i)) }),
      ),
    ).toEqual([]);
    expect(
      paths(
        payload({ postType: "CAROUSEL", media: Array.from({ length: 36 }, (_, i) => photo(i)) }),
      ),
    ).toEqual(["media"]);
    expect(paths(payload({ postType: "STATIC", media: [photo(1), photo(2)] }))).toEqual(["media"]);
    expect(paths(payload({ postType: "STATIC", media: [video] }))).toEqual(["media[0].kind"]);
    expect(paths(payload({ postType: "TIKTOK", media: [photo(1)] }))).toEqual(["media[0].kind"]);
  });

  it("holds the published text to 2200 characters and a video to 3–600 seconds", () => {
    const paths = (value: PublishPayload) =>
      validatePublishPayload(value).map((issue) => issue.path);
    expect(paths(payload({ caption: "x".repeat(2200), hashtags: [] }))).toEqual([]);
    expect(paths(payload({ caption: "x".repeat(2201), hashtags: [] }))).toEqual(["caption"]);
    expect(paths(payload({ media: [{ ...video, durationSec: 601 }] }))).toEqual([
      "media[0].durationSec",
    ]);
  });

  it("keeps a video within the creator's own limit", () => {
    expect(creatorIssues(payload(), creator(300))).toEqual([]);
    expect(creatorIssues(payload(), creator(14))).toEqual([]);
    expect(creatorIssues(payload(), creator(13)).map((issue) => issue.path)).toEqual([
      "media[0].durationSec",
    ]);
    // Unknown on either side: nothing to hold against it.
    expect(creatorIssues(payload(), creator())).toEqual([]);
    expect(
      creatorIssues(payload({ media: [{ ...video, durationSec: undefined }] }), creator(5)),
    ).toEqual([]);
    expect(creatorIssues(payload({ postType: "STATIC", media: [photo(1)] }), creator(1))).toEqual(
      [],
    );
  });

  it("gives a photo post a title of at most 90 characters from the caption's first line", () => {
    expect(tiktokPhotoTitle("Cold brew, done properly.\nSecond line")).toBe(
      "Cold brew, done properly.",
    );
    expect(tiktokPhotoTitle("\n\n  Leading blank lines  \nrest")).toBe("Leading blank lines");
    const long = `${"word ".repeat(30)}end`;
    const title = tiktokPhotoTitle(long);
    expect(title.length).toBeLessThanOrEqual(90);
    expect(title.endsWith("word…")).toBe(true);
    // Never half an emoji.
    const emoji = tiktokPhotoTitle("🧊".repeat(50));
    expect(emoji.length).toBeLessThanOrEqual(90);
    expect(emoji).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
    expect(
      tiktokPayloadIssues(payload({ postType: "STATIC", media: [photo(1)], caption: long })),
    ).toEqual([]);
  });
});
