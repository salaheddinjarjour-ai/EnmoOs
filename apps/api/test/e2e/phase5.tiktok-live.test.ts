import type { Client, SocialAccount } from "@enmo/db";
import { TIKTOK_INIT_MARKER, TikTokPublisher, type PublishPayload } from "@enmo/providers";
import {
  CopywriterOutput,
  publishedCaption,
  TIKTOK_SCOPES,
  TIKTOK_TOKEN_RULES,
  type AlertPayload,
  type PostType,
} from "@enmo/shared";
import { afterEach, describe, expect, it } from "vitest";
import { DAY_MS, FakeClock, HOUR_MS } from "../../src/lib/clock";
import { currentFramesOf } from "../../src/orchestrator/variant-frames";
import { loadPublishJob, payloadOf } from "../../src/publishing/context";
import { testDb } from "../helpers/db";
import { startHarness, type Harness } from "../helpers/harness";
import {
  FAKE_TIKTOK_USER,
  TIKTOK_ERRORS,
  startFakeTikTok,
  type FakeTikTok,
  type FakeTikTokPost,
} from "../fakes/tiktok";
import {
  apiFor,
  approvePost,
  eventsOfType,
  jobsOf,
  NOW,
  publisherNotes,
  runToApproval,
  seedMetaPlan,
  tickAt,
  waitForJobs,
  waitForPostStatus,
  type JobWithPlatform,
  type SeededMetaPlan,
} from "./phase4.fixtures";

/*
 * Phase 5 exit check (b), TikTok live (DESIGN "Phase 5", §F "TikTok"): posts approved through the
 * full pipeline (write → direct → adapt → qa) publish in PUBLISH_MODE=live through the real
 * TikTokPublisher against the fake TikTok, which asserts the exact Content Posting API sequence:
 *   - a video: creator_info → video/init (PULL_FROM_URL, is_aigc, SELF_ONLY while the app is
 *     unaudited, public once audited) → status/fetch until PUBLISH_COMPLETE → the live URL
 *     https://www.tiktok.com/@<username>/video/<id> (the profile for a SELF_ONLY post, which has
 *     no public id);
 *   - photo mode: content/init with media_type PHOTO, post_mode DIRECT_POST and photo_images the
 *     TikTok variant's frames in reading order → /photo/<id>;
 *   - the publish_id is the job's containerId: a token TikTok refuses mid-processing is renewed
 *     (the refresh grant) and the polling goes on; one TikTok won't refresh fails the job and
 *     expires the account, and the retry after reconnecting resumes the status polling instead of
 *     initialising again; a post TikTok gave up on (FAILED) spends its publish_id, so the retry
 *     initialises a new post;
 *   - the 24-hour access token: one that lapsed before the slot (tick.tokens missed it) is renewed
 *     at publish time, and with TikTok out of reach for that the attempt waits; neither costs the
 *     account;
 *   - a rate limit retries by itself; an unverified media domain fails with what to do;
 *   - a worker lost between an init and recording its publish_id leaves the init marker: the job
 *     stops for a person to check TikTok (never a second init on its own), and their retry
 *     initialises again;
 *   - a SELF_ONLY post's link opens the creator's profile, and the Publisher says why.
 */

const CREATOR_INFO = "POST /v2/post/publish/creator_info/query/";
const VIDEO_INIT = "POST /v2/post/publish/video/init/";
const CONTENT_INIT = "POST /v2/post/publish/content/init/";
const STATUS = "POST /v2/post/publish/status/fetch/";
const TOKEN = "POST /v2/oauth/token/";

let harness: Harness | undefined;
let tiktok: FakeTikTok | undefined;

afterEach(async () => {
  await harness?.stop();
  harness = undefined;
  await tiktok?.close();
  tiktok = undefined;
});

interface LiveRun {
  h: Harness;
  fake: FakeTikTok;
  seeded: SeededMetaPlan;
  account: SocialAccount;
  /** Post ids by ref ("p1", …). */
  posts: Record<string, string>;
}

/**
 * A TikTok-only client with its creator connected, and a plan of `types` run through the whole
 * pipeline to approval, approved and scheduled live.
 */
async function liveRun(
  types: PostType[],
  env: Record<string, string> = {},
  tokens: ConnectedTokens = {},
): Promise<LiveRun> {
  const fake = (tiktok = await startFakeTikTok());
  const h = (harness = await startHarness({
    clock: new FakeClock(NOW),
    publishMode: "live",
    tiktokBaseUrl: fake.url,
    env: { PUBLISH_POLL_INTERVAL_SEC: "1", ...env },
  }));
  expect(h.deps.publishers.TIKTOK).toBeInstanceOf(TikTokPublisher);
  expect(h.deps.config.PIPELINE_ACTIONS).toContain("adapt");
  const seeded = await seedMetaPlan(h, { platforms: ["TIKTOK"], types });
  const account = await connectTikTok(h, seeded.client, tokens);
  const approved = await runToApproval(h, seeded);
  for (const post of approved) await approvePost(h, seeded, post.id);
  for (const post of approved) await waitForPostStatus(h, post.id, "SCHEDULED");
  // Scheduling never talks to TikTok.
  expect(fake.calls).toEqual([]);
  // The optimizer may give a later post an earlier slot (TikTok's Tuesday and Thursday peaks):
  // each post gets a day of its own, in ref order, so each tick publishes exactly one.
  for (const [index, post] of approved.entries()) {
    const job = await tiktokJob(post.id);
    const day = new Date(Date.parse(NOW) + (index + 1) * DAY_MS).toISOString().slice(0, 10);
    await testDb().publishJob.update({
      where: { id: job.id },
      data: { scheduledFor: new Date(`${day}T19:00:00+03:00`) },
    });
  }
  return {
    h,
    fake,
    seeded,
    account,
    posts: Object.fromEntries(approved.map((post) => [post.ref, post.id])),
  };
}

interface ConnectedTokens {
  /** When the access token lapses; long enough for the test's week unless a test says otherwise. */
  tokenExpiresAt?: Date;
}

/** The fake creator, connected as the client's TikTok account (its only one: it publishes). */
function connectTikTok(
  h: Harness,
  client: Client,
  tokens: ConnectedTokens = {},
): Promise<SocialAccount> {
  const now = h.clock.now().getTime();
  return testDb().socialAccount.create({
    data: {
      clientId: client.id,
      platform: "TIKTOK",
      externalId: FAKE_TIKTOK_USER.openId,
      handle: FAKE_TIKTOK_USER.username,
      displayName: FAKE_TIKTOK_USER.displayName,
      accessTokenEnc: h.deps.tokenCipher.encrypt("act.connected-creator"),
      refreshTokenEnc: h.deps.tokenCipher.encrypt("rft.connected-creator"),
      tokenExpiresAt: tokens.tokenExpiresAt ?? new Date(now + 14 * DAY_MS),
      refreshExpiresAt: new Date(now + 300 * DAY_MS),
      scopes: [...TIKTOK_SCOPES],
      status: "ACTIVE",
      isPrimary: true,
      meta: {
        openId: FAKE_TIKTOK_USER.openId,
        username: FAKE_TIKTOK_USER.username,
        source: "oauth",
      },
    },
  });
}

async function tiktokJob(postId: string): Promise<JobWithPlatform> {
  const job = (await jobsOf(postId)).TIKTOK;
  expect(job).toBeDefined();
  return job!;
}

/** What the variant publishes, as the publish service builds it. */
async function payloadOfJob(h: Harness, jobId: string): Promise<PublishPayload> {
  const job = await loadPublishJob(testDb(), jobId);
  const prepared = payloadOf(h.deps, job!);
  expect(prepared.ok, JSON.stringify(prepared)).toBe(true);
  return (prepared as Extract<typeof prepared, { ok: true }>).payload;
}

/** The FakeClock at the job's slot, then tick.publish (as the minutely scheduler would). */
async function publishAtSlot(run: LiveRun, postId: string): Promise<JobWithPlatform> {
  const job = await tiktokJob(postId);
  expect(job).toMatchObject({
    status: "SCHEDULED",
    dryRun: false,
    socialAccountId: run.account.id,
  });
  await tickAt(run.h, job.scheduledFor.toISOString());
  return job;
}

function onlyPost(fake: FakeTikTok): FakeTikTokPost {
  const posts = [...fake.state.posts.values()];
  expect(posts).toHaveLength(1);
  return posts[0]!;
}

async function slideCount(postId: string): Promise<number> {
  const post = await testDb().post.findUniqueOrThrow({ where: { id: postId } });
  return CopywriterOutput.parse(post.copy).slides?.length ?? 0;
}

describe("phase5.tiktok-live", () => {
  it("(b) video: creator_info → video/init → status/fetch, SELF_ONLY while unaudited; a token refused mid-processing is renewed and the polling goes on", async () => {
    const run = await liveRun(["TIKTOK"]);
    const { h, fake, posts } = run;
    const db = testDb();

    // TikTok refuses the token on the first status check, while the video is processing.
    fake.controls.statusPolls = 1;
    fake.failNext({ match: /status\/fetch/, ...TIKTOK_ERRORS.accessTokenInvalid });
    const job = await publishAtSlot(run, posts.p1!);
    const payload = await payloadOfJob(h, job.id);
    await waitForPostStatus(h, posts.p1!, "LIVE");
    const post = onlyPost(fake);
    // One refresh (the refresh grant), then the same publish_id's status with the new token.
    expect(fake.sequence()).toEqual([CREATOR_INFO, VIDEO_INIT, STATUS, TOKEN, STATUS, STATUS]);
    expect(fake.calls[3]!.body).toMatchObject({
      grant_type: "refresh_token",
      refresh_token: "rft.connected-creator",
    });
    const account = await db.socialAccount.findUniqueOrThrow({ where: { id: run.account.id } });
    const renewed = h.deps.tokenCipher.decrypt(account.accessTokenEnc);
    expect(renewed).not.toBe("act.connected-creator");
    expect(fake.calls.map((call) => call.headers.authorization)).toEqual([
      "Bearer act.connected-creator",
      "Bearer act.connected-creator",
      "Bearer act.connected-creator",
      undefined,
      `Bearer ${renewed}`,
      `Bearer ${renewed}`,
    ]);
    expect(fake.calls.slice(4).map((call) => call.body)).toEqual([
      { publish_id: post.publishId },
      { publish_id: post.publishId },
    ]);
    expect(fake.calls[1]!.body).toEqual({
      post_info: {
        title: publishedCaption(payload.caption, payload.hashtags),
        privacy_level: "SELF_ONLY",
        disable_duet: false,
        disable_comment: false,
        disable_stitch: false,
        video_cover_timestamp_ms: 1000,
        is_aigc: true,
      },
      source_info: { source: "PULL_FROM_URL", video_url: payload.media[0]!.url },
    });
    // The variant's assembled 9:16 video.
    expect(payload.media).toEqual([
      expect.objectContaining({ kind: "VIDEO", width: 1080, height: 1920 }),
    ]);
    // A token the refresh renews costs the account nothing: ACTIVE, on a fresh 24 hours.
    expect(account).toMatchObject({ status: "ACTIVE" });
    expect(account.tokenExpiresAt).toEqual(
      new Date(h.clock.now().getTime() + TIKTOK_TOKEN_RULES.accessTokenTtlSec * 1_000),
    );
    expect(
      (await eventsOfType<AlertPayload>("alert")).filter(
        (alert) => alert.kind === "token_expiring",
      ),
    ).toEqual([]);
    // SELF_ONLY: TikTok completes it without a public id, so the link opens the creator's profile.
    expect((await jobsOf(posts.p1!)).TIKTOK).toMatchObject({
      status: "PUBLISHED",
      attempts: 1,
      containerId: post.publishId,
      externalId: post.publishId,
      liveUrl: `https://www.tiktok.com/@${FAKE_TIKTOK_USER.username}`,
    });
    expect((await publisherNotes(run.seeded.threadId)).slice(-2)).toEqual([
      "p1 on TikTok: Posted SELF_ONLY (only the creator can see it) until TikTok audits the app, so the link opens the creator's profile.",
      ["p1 is live.", `TikTok: https://www.tiktok.com/@${FAKE_TIKTOK_USER.username}`].join("\n"),
    ]);
  }, 120_000);

  it("(b) a token TikTok refuses and won't refresh expires the account; the retry after reconnecting resumes the publish_id", async () => {
    const run = await liveRun(["TIKTOK"]);
    const { h, fake, posts } = run;
    const db = testDb();

    fake.controls.statusPolls = 1;
    fake.controls.refuseRefresh = true;
    fake.failNext({ match: /status\/fetch/, ...TIKTOK_ERRORS.accessTokenInvalid });
    const job = await publishAtSlot(run, posts.p1!);
    const failed = await waitForJobs(h, posts.p1!, "FAILED", ["TIKTOK"]);
    const post = onlyPost(fake);
    expect(fake.sequence()).toEqual([CREATOR_INFO, VIDEO_INIT, STATUS, TOKEN]);
    // The publish_id was kept as the job's container the moment TikTok handed it out.
    expect(failed.TIKTOK).toMatchObject({ containerId: post.publishId, attempts: 1 });
    expect(failed.TIKTOK!.lastError).toContain("reconnect the TikTok account");
    // The refresh TikTok refused marks the account, with an alert.
    expect(
      await db.socialAccount.findUniqueOrThrow({ where: { id: run.account.id } }),
    ).toMatchObject({ status: "EXPIRED" });
    // Realtime rows are written once the failure has committed.
    const expired = await h.waitFor(async () =>
      (await eventsOfType<AlertPayload>("alert")).filter(
        (alert) => alert.kind === "token_expiring" && alert.entityId === run.account.id,
      ),
    );
    expect(expired).toEqual([
      expect.objectContaining({
        message: expect.stringContaining("TikTok refused to refresh its token") as string,
      }),
    ]);

    // Reconnected, then retried: the retry resumes the publish_id, never a second init.
    fake.controls.refuseRefresh = false;
    await db.socialAccount.update({ where: { id: run.account.id }, data: { status: "ACTIVE" } });
    await apiFor(h, run.seeded.cookie)("POST", `/v1/publish-jobs/${job.id}/retry`, {});
    await waitForPostStatus(h, posts.p1!, "LIVE");
    expect(fake.sequence()).toEqual([CREATOR_INFO, VIDEO_INIT, STATUS, TOKEN, STATUS, STATUS]);
    expect(fake.calls.slice(4).map((call) => call.body)).toEqual([
      { publish_id: post.publishId },
      { publish_id: post.publishId },
    ]);
    expect(fake.state.posts.size).toBe(1);
    expect((await jobsOf(posts.p1!)).TIKTOK).toMatchObject({
      status: "PUBLISHED",
      attempts: 2,
      containerId: post.publishId,
    });
  }, 120_000);

  it("(b) a token TikTok refuses before the init is renewed and the attempt retried; the account stays ACTIVE", async () => {
    const run = await liveRun(["STATIC"]);
    const { h, fake, posts } = run;
    const db = testDb();

    // creator_info refuses the stored token: the attempt renews it (the refresh grant) and the
    // next attempt initialises the post with the new one.
    fake.failNext({ match: /creator_info/, ...TIKTOK_ERRORS.accessTokenInvalid });
    await publishAtSlot(run, posts.p1!);
    await waitForPostStatus(h, posts.p1!, "LIVE");
    expect(fake.sequence()).toEqual([CREATOR_INFO, TOKEN, CREATOR_INFO, CONTENT_INIT, STATUS]);
    expect(fake.calls[1]!.body).toMatchObject({
      grant_type: "refresh_token",
      refresh_token: "rft.connected-creator",
    });
    const account = await db.socialAccount.findUniqueOrThrow({ where: { id: run.account.id } });
    const renewed = h.deps.tokenCipher.decrypt(account.accessTokenEnc);
    expect(renewed).not.toBe("act.connected-creator");
    expect(fake.calls.map((call) => call.headers.authorization)).toEqual([
      "Bearer act.connected-creator",
      undefined,
      `Bearer ${renewed}`,
      `Bearer ${renewed}`,
      `Bearer ${renewed}`,
    ]);
    expect(account.status).toBe("ACTIVE");
    expect(fake.state.posts.size).toBe(1);
    expect((await jobsOf(posts.p1!)).TIKTOK).toMatchObject({
      status: "PUBLISHED",
      attempts: 2,
      lastError: null,
    });
    expect(
      (await eventsOfType<AlertPayload>("alert")).filter(
        (alert) => alert.kind === "token_expiring",
      ),
    ).toEqual([]);
  }, 120_000);

  it("(b) a token TikTok refuses on every attempt, renewals and all, fails the job and expires the account", async () => {
    const run = await liveRun(["STATIC"]);
    const { h, fake, posts } = run;
    const db = testDb();
    const attempts = h.deps.config.PUBLISH_MAX_ATTEMPTS;
    expect(attempts).toBeGreaterThan(1);

    fake.failNext({
      match: /creator_info/,
      ...TIKTOK_ERRORS.accessTokenInvalid,
      times: attempts,
    });
    await publishAtSlot(run, posts.p1!);
    const failed = await waitForJobs(h, posts.p1!, "FAILED", ["TIKTOK"]);
    // Each attempt renewed the token (TikTok granted every refresh) and was refused again.
    expect(fake.sequence()).toEqual(
      Array.from({ length: attempts }, () => [CREATOR_INFO, TOKEN]).flat(),
    );
    expect(fake.state.posts.size).toBe(0);
    expect(failed.TIKTOK).toMatchObject({ attempts, containerId: null });
    expect(failed.TIKTOK!.lastError).toContain("TikTok refused the account's token");
    // A token refused however often it is renewed means the account needs reconnecting.
    expect(
      await db.socialAccount.findUniqueOrThrow({ where: { id: run.account.id } }),
    ).toMatchObject({ status: "EXPIRED" });
    const alerts = await h.waitFor(async () => {
      const expiring = (await eventsOfType<AlertPayload>("alert")).filter(
        (alert) => alert.kind === "token_expiring" && alert.entityId === run.account.id,
      );
      return expiring.length > 0 ? expiring : null;
    });
    expect(alerts).toEqual([
      expect.objectContaining({ message: expect.stringContaining("reconnect it") as string }),
    ]);
    expect(await testDb().post.findUniqueOrThrow({ where: { id: posts.p1! } })).toMatchObject({
      status: "FAILED",
      needsAttention: true,
    });
  }, 120_000);

  it("(b) a post TikTok gave up on because the creator removed the app's access spends its publish_id; the account follows its renewal", async () => {
    const run = await liveRun(["STATIC", "STATIC"]);
    const { h, fake, posts } = run;
    const db = testDb();
    const expiringAlerts = async () =>
      (await eventsOfType<AlertPayload>("alert")).filter(
        (alert) => alert.kind === "token_expiring" && alert.entityId === run.account.id,
      );

    // p1: status/fetch says FAILED (auth_removed), but the refresh grant still works: the token
    // is renewed, so the account stays ACTIVE, while the spent publish_id fails the job.
    fake.controls.outcome = { status: "FAILED", failReason: "auth_removed" };
    const first = await publishAtSlot(run, posts.p1!);
    const spent = await waitForJobs(h, posts.p1!, "FAILED", ["TIKTOK"]);
    expect(fake.sequence()).toEqual([CREATOR_INFO, CONTENT_INIT, STATUS, TOKEN]);
    expect(spent.TIKTOK).toMatchObject({ attempts: 1, containerId: null });
    expect(spent.TIKTOK!.lastError).toContain("removed the app's access");
    const renewedAccount = await db.socialAccount.findUniqueOrThrow({
      where: { id: run.account.id },
    });
    expect(renewedAccount.status).toBe("ACTIVE");
    expect(h.deps.tokenCipher.decrypt(renewedAccount.accessTokenEnc)).not.toBe(
      "act.connected-creator",
    );
    expect(await expiringAlerts()).toEqual([]);
    // A person's retry initialises a new post.
    fake.controls.outcome = { status: "PUBLISH_COMPLETE" };
    await apiFor(h, run.seeded.cookie)("POST", `/v1/publish-jobs/${first.id}/retry`, {});
    await waitForPostStatus(h, posts.p1!, "LIVE");
    expect(fake.state.posts.size).toBe(2);
    expect((await jobsOf(posts.p1!)).TIKTOK).toMatchObject({ status: "PUBLISHED", attempts: 2 });

    // p2: the same, and TikTok refuses the refresh too (the access really is gone): the renewal
    // expires the account with its alert, and the job fails with the publish_id forgotten.
    fake.reset();
    fake.controls.outcome = { status: "FAILED", failReason: "auth_removed" };
    fake.controls.refuseRefresh = true;
    // p2's slot is days later: its token is still good then, so nothing renews it beforehand.
    const second = await tiktokJob(posts.p2!);
    await db.socialAccount.update({
      where: { id: run.account.id },
      data: { tokenExpiresAt: new Date(second.scheduledFor.getTime() + 14 * DAY_MS) },
    });
    await publishAtSlot(run, posts.p2!);
    const removed = await waitForJobs(h, posts.p2!, "FAILED", ["TIKTOK"]);
    expect(fake.sequence()).toEqual([CREATOR_INFO, CONTENT_INIT, STATUS, TOKEN]);
    expect(removed.TIKTOK).toMatchObject({ attempts: 1, containerId: null });
    expect(
      await db.socialAccount.findUniqueOrThrow({ where: { id: run.account.id } }),
    ).toMatchObject({ status: "EXPIRED" });
    const expired = await h.waitFor(async () => {
      const alerts = await expiringAlerts();
      return alerts.length > 0 ? alerts : null;
    });
    expect(expired).toEqual([
      expect.objectContaining({
        message: expect.stringContaining("TikTok refused to refresh its token") as string,
      }),
    ]);
  }, 120_000);

  it("(b) a 24-hour token that lapsed before the slot (tick.tokens missed it) is renewed at publish time; the account stays ACTIVE", async () => {
    // Connected the day before: the access token lapses at 06:00 on the slot's day.
    const lapsesAt = new Date(Date.parse(NOW) + TIKTOK_TOKEN_RULES.accessTokenTtlSec * 1_000);
    const run = await liveRun(["STATIC"], {}, { tokenExpiresAt: lapsesAt });
    const { h, fake, posts } = run;
    const db = testDb();
    const job = await tiktokJob(posts.p1!);
    expect(job.scheduledFor.getTime()).toBeGreaterThan(lapsesAt.getTime());

    // tick.tokens ran inside the 2-hour window while TikTok's token endpoint was down.
    fake.failNext({ match: /oauth\/token/, ...TIKTOK_ERRORS.internalError });
    h.clock.set(lapsesAt.getTime() - HOUR_MS);
    await h.runTick("tick.tokens");
    expect(fake.sequence()).toEqual([TOKEN]);
    expect(
      await db.socialAccount.findUniqueOrThrow({ where: { id: run.account.id } }),
    ).toMatchObject({ status: "ACTIVE", accessTokenEnc: run.account.accessTokenEnc });

    // The slot comes hours after the lapse: the token is renewed first, then the post goes out.
    await publishAtSlot(run, posts.p1!);
    await waitForPostStatus(h, posts.p1!, "LIVE");
    expect(fake.sequence()).toEqual([TOKEN, TOKEN, CREATOR_INFO, CONTENT_INIT, STATUS]);
    const account = await db.socialAccount.findUniqueOrThrow({ where: { id: run.account.id } });
    const renewed = h.deps.tokenCipher.decrypt(account.accessTokenEnc);
    expect(fake.calls.slice(2).map((call) => call.headers.authorization)).toEqual([
      `Bearer ${renewed}`,
      `Bearer ${renewed}`,
      `Bearer ${renewed}`,
    ]);
    expect(account.status).toBe("ACTIVE");
    expect(account.tokenExpiresAt).toEqual(
      new Date(job.scheduledFor.getTime() + TIKTOK_TOKEN_RULES.accessTokenTtlSec * 1_000),
    );
    expect((await jobsOf(posts.p1!)).TIKTOK).toMatchObject({ status: "PUBLISHED", attempts: 1 });
  }, 120_000);

  it("(b) with TikTok out of reach for the renewal, the attempt waits instead of expiring the account", async () => {
    const lapsesAt = new Date(Date.parse(NOW) + TIKTOK_TOKEN_RULES.accessTokenTtlSec * 1_000);
    const run = await liveRun(["STATIC"], {}, { tokenExpiresAt: lapsesAt });
    const { h, fake, posts } = run;
    const db = testDb();

    // The renewal before the first attempt fails; the guard holds the job back and it tries again.
    fake.failNext({ match: /oauth\/token/, ...TIKTOK_ERRORS.internalError });
    await publishAtSlot(run, posts.p1!);
    await waitForPostStatus(h, posts.p1!, "LIVE");
    expect(fake.sequence()).toEqual([TOKEN, TOKEN, CREATOR_INFO, CONTENT_INIT, STATUS]);
    expect((await jobsOf(posts.p1!)).TIKTOK).toMatchObject({
      status: "PUBLISHED",
      attempts: 2,
      lastError: null,
    });
    // The first attempt sent TikTok nothing but the refresh: it waited, QUEUED, for the next one.
    const updates = await eventsOfType<{ status: string }>("publish.updated");
    expect(updates.map((update) => update.status)).toEqual([
      "SCHEDULED",
      "QUEUED",
      "QUEUED",
      "PUBLISHING",
      "PUBLISHED",
    ]);
    const account = await db.socialAccount.findUniqueOrThrow({ where: { id: run.account.id } });
    expect(account.status).toBe("ACTIVE");
    expect(
      (await eventsOfType<AlertPayload>("alert")).filter(
        (alert) => alert.kind === "token_expiring",
      ),
    ).toEqual([]);
  }, 120_000);

  it("(b) video once the app is audited: PUBLIC_TO_EVERYONE, polled until complete, live under /video/<id>", async () => {
    const run = await liveRun(["TIKTOK"], { TIKTOK_APP_AUDITED: "true" });
    const { h, fake, posts } = run;

    fake.controls.statusPolls = 2;
    await publishAtSlot(run, posts.p1!);
    await waitForPostStatus(h, posts.p1!, "LIVE");
    const video = onlyPost(fake);
    expect(fake.sequence()).toEqual([CREATOR_INFO, VIDEO_INIT, STATUS, STATUS, STATUS]);
    expect(video.postInfo).toMatchObject({ privacy_level: "PUBLIC_TO_EVERYONE", is_aigc: true });
    expect(video.sourceInfo).toMatchObject({ source: "PULL_FROM_URL" });
    const liveUrl = `https://www.tiktok.com/@${FAKE_TIKTOK_USER.username}/video/${video.postId}`;
    expect((await jobsOf(posts.p1!)).TIKTOK).toMatchObject({
      status: "PUBLISHED",
      attempts: 1,
      containerId: video.publishId,
      externalId: video.postId,
      liveUrl,
    });
    expect((await publisherNotes(run.seeded.threadId)).at(-1)).toBe(
      ["p1 is live.", `TikTok: ${liveUrl}`].join("\n"),
    );
  }, 120_000);

  it("(b) photo mode: content/init with the carousel's TikTok frames in order, live under /photo/<id>", async () => {
    const run = await liveRun(["CAROUSEL"], { TIKTOK_APP_AUDITED: "true" });
    const { h, fake, posts } = run;

    const variant = await testDb().postVariant.findUniqueOrThrow({
      where: { postId_platform: { postId: posts.p1!, platform: "TIKTOK" } },
    });
    expect(variant.format).toBe("VERTICAL_9_16");
    const frames = await currentFramesOf(testDb(), variant.id);
    const slides = await slideCount(posts.p1!);
    expect(slides).toBeGreaterThanOrEqual(3);
    expect(frames).toHaveLength(slides);
    const job = await publishAtSlot(run, posts.p1!);
    const payload = await payloadOfJob(h, job.id);
    await waitForPostStatus(h, posts.p1!, "LIVE");
    const photo = onlyPost(fake);
    expect(fake.sequence()).toEqual([CREATOR_INFO, CONTENT_INIT, STATUS]);
    expect(fake.calls[1]!.body).toEqual({
      post_info: {
        title: expect.any(String) as string,
        description: publishedCaption(payload.caption, payload.hashtags),
        privacy_level: "PUBLIC_TO_EVERYONE",
        disable_comment: false,
        auto_add_music: true,
        is_aigc: true,
      },
      source_info: {
        source: "PULL_FROM_URL",
        photo_images: payload.media.map((media) => media.url),
        photo_cover_index: 0,
      },
      post_mode: "DIRECT_POST",
      media_type: "PHOTO",
    });
    // Those are the frames themselves, in reading order: 9:16 JPEGs at TikTok's native size.
    const base = `${h.deps.config.PUBLIC_ASSET_BASE_URL.replace(/\/+$/, "")}/`;
    expect(payload.media.map((media) => media.url)).toEqual(
      frames.map((frame) => new URL(frame.url!, base).toString()),
    );
    expect(frames.map((frame) => [frame.mimeType, frame.width, frame.height])).toEqual(
      frames.map(() => ["image/jpeg", 1080, 1920]),
    );
    expect((photo.postInfo.title as string).length).toBeLessThanOrEqual(90);
    const liveUrl = `https://www.tiktok.com/@${FAKE_TIKTOK_USER.username}/photo/${photo.postId}`;
    expect((await jobsOf(posts.p1!)).TIKTOK).toMatchObject({
      status: "PUBLISHED",
      externalId: photo.postId,
      liveUrl,
    });
    expect((await publisherNotes(run.seeded.threadId)).at(-1)).toBe(
      ["p1 is live.", `TikTok: ${liveUrl}`].join("\n"),
    );
  }, 120_000);

  it("(b) refusals: a rate-limited init retries by itself; an unverified media domain fails with what to do", async () => {
    const run = await liveRun(["STATIC", "STATIC"]);
    const { h, fake, posts } = run;

    // p1: TikTok rate-limits the init once; the automatic retry posts it.
    fake.failNext({ match: /content\/init/, ...TIKTOK_ERRORS.rateLimited });
    await publishAtSlot(run, posts.p1!);
    await waitForPostStatus(h, posts.p1!, "LIVE");
    expect(fake.sequence()).toEqual([
      CREATOR_INFO,
      CONTENT_INIT,
      CREATOR_INFO,
      CONTENT_INIT,
      STATUS,
    ]);
    expect(fake.calls[3]!.body).toMatchObject({
      media_type: "PHOTO",
      post_mode: "DIRECT_POST",
      post_info: { privacy_level: "SELF_ONLY", is_aigc: true },
    });
    expect(fake.state.posts.size).toBe(1);
    expect((await jobsOf(posts.p1!)).TIKTOK).toMatchObject({ status: "PUBLISHED", attempts: 2 });

    // p2: its asset domain isn't verified for the app: permanent, and says what to do.
    fake.reset();
    fake.controls.verifiedUrlPrefixes = ["https://assets.enmo.marketing/"];
    await publishAtSlot(run, posts.p2!);
    const refused = await waitForJobs(h, posts.p2!, "FAILED", ["TIKTOK"]);
    expect(fake.sequence()).toEqual([CREATOR_INFO, CONTENT_INIT]);
    expect(fake.state.posts.size).toBe(0);
    expect(refused.TIKTOK).toMatchObject({ attempts: 1, containerId: null });
    expect(refused.TIKTOK!.lastError).toContain(
      "verify the asset domain in the TikTok developer portal",
    );
    expect(await testDb().post.findUniqueOrThrow({ where: { id: posts.p2! } })).toMatchObject({
      status: "FAILED",
      needsAttention: true,
    });
  }, 120_000);

  it("(b) a post TikTok gave up on spends its publish_id: the retry initialises a new post", async () => {
    const run = await liveRun(["STATIC"]);
    const { h, fake, posts } = run;

    fake.controls.outcome = { status: "FAILED", failReason: "photo_pull_failed" };
    const job = await publishAtSlot(run, posts.p1!);
    const failed = await waitForJobs(h, posts.p1!, "FAILED", ["TIKTOK"]);
    expect(fake.sequence()).toEqual([CREATOR_INFO, CONTENT_INIT, STATUS]);
    const spent = onlyPost(fake);
    // TikTok never answers anything but FAILED for it again: the job forgets it.
    expect(failed.TIKTOK).toMatchObject({ attempts: 1, containerId: null });
    expect(failed.TIKTOK!.lastError).toContain(`TikTok gave up on post ${spent.publishId}`);
    expect(failed.TIKTOK!.lastError).toContain("couldn't download the photos");

    fake.controls.outcome = { status: "PUBLISH_COMPLETE" };
    await apiFor(h, run.seeded.cookie)("POST", `/v1/publish-jobs/${job.id}/retry`, {});
    await waitForPostStatus(h, posts.p1!, "LIVE");
    expect(fake.sequence()).toEqual([
      CREATOR_INFO,
      CONTENT_INIT,
      STATUS,
      CREATOR_INFO,
      CONTENT_INIT,
      STATUS,
    ]);
    const second = [...fake.state.posts.values()].find((post) => post !== spent)!;
    expect(fake.calls[5]!.body).toEqual({ publish_id: second.publishId });
    expect((await jobsOf(posts.p1!)).TIKTOK).toMatchObject({
      status: "PUBLISHED",
      attempts: 2,
      containerId: second.publishId,
    });
  }, 120_000);

  it("(b) an init whose publish_id was never recorded stops for a person; their retry initialises again", async () => {
    const run = await liveRun(["STATIC"]);
    const { h, fake, posts } = run;
    const db = testDb();

    // A worker died after sending the init and before recording TikTok's answer: the job is left
    // PUBLISHING with the marker the publisher records before every init, and nothing runs it.
    const job = await tiktokJob(posts.p1!);
    await db.publishJob.update({
      where: { id: job.id },
      data: { status: "PUBLISHING", attempts: 1, containerId: TIKTOK_INIT_MARKER },
    });
    await tickAt(h, job.scheduledFor.toISOString());
    const stalled = await waitForJobs(h, posts.p1!, "FAILED", ["TIKTOK"]);
    // TikTok may be posting it already: nothing is sent again until a person has looked.
    expect(fake.calls).toEqual([]);
    expect(stalled.TIKTOK).toMatchObject({ containerId: TIKTOK_INIT_MARKER });
    expect(stalled.TIKTOK!.lastError).toContain("may be live already: check TikTok");

    // They checked the creator's profile and retried: the marker goes, and the post is initialised.
    await apiFor(h, run.seeded.cookie)("POST", `/v1/publish-jobs/${job.id}/retry`, {});
    await waitForPostStatus(h, posts.p1!, "LIVE");
    expect(fake.sequence()).toEqual([CREATOR_INFO, CONTENT_INIT, STATUS]);
    const post = onlyPost(fake);
    expect((await jobsOf(posts.p1!)).TIKTOK).toMatchObject({
      status: "PUBLISHED",
      attempts: 2,
      containerId: post.publishId,
    });
  }, 120_000);
});
