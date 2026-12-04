import type { Client } from "@enmo/db";
import { MockProvider } from "@enmo/providers";
import {
  QUICK_IMAGE_LIMITS,
  QUICK_IMAGE_LOGO_NOTE,
  QUICK_IMAGE_MODESTY_RULE,
  QUICK_IMAGE_NOT_MODEST_NOTE,
  type AssetDetailDto,
  type AssetListResponse,
  type ChatMessageDto,
  type ChooseIntentResponse,
  type ConversationDto,
  type ConversationListResponse,
  type StartConversationResponse,
  type ThreadMessagesResponse,
} from "@enmo/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ImageRenderJob, ManagerAnswerJob } from "../../src/jobs/queues";
import { runManagerAnswer } from "../../src/orchestrator/answer";
import { runImageRender } from "../../src/orchestrator/quick-image";
import { sweep } from "../../src/orchestrator/sweeper";
import { utcDayStart } from "../../src/services/budget";
import { buildTestApp, type TestApp } from "../helpers/app";
import { testDb } from "../helpers/db";
import { createClient } from "../helpers/factories";
import {
  createTeam,
  obliterateQueues,
  queuedJobs,
  sender,
  type Team,
} from "../helpers/route-fixtures";

/*
 * A client's conversations (services/conversations.ts): one picture made at once, a question
 * answered, a campaign sent through its plan, and one question asked when the words could mean
 * either. A campaign's own chat is untouched by any of it.
 */

let t: TestApp;
let team: Team;
let client: Client;
let failing: string | null = null;
const send = sender(() => t.app);
const LAST = { isLast: true };

beforeAll(async () => {
  t = await buildTestApp({
    visual: new MockProvider({
      pollsBeforeSuccess: 0,
      outcome: () => (failing ? { state: "failed", error: failing } : null),
    }),
  });
});

afterAll(async () => {
  await obliterateQueues(t.deps);
  await t.close();
});

beforeEach(async () => {
  await obliterateQueues(t.deps);
  team = await createTeam();
  client = await createClient({ name: "Layla Bakery", brandVoice: "Warm and plain." });
  failing = null;
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function start(
  message: string,
  extra: object = {},
  cookie = team.cookies.editor,
): Promise<StartConversationResponse> {
  const response = await send("POST", "/v1/conversations", cookie, {
    clientId: client.id,
    message,
    ...extra,
  });
  expect([200, 201]).toContain(response.statusCode);
  const body = response.json<StartConversationResponse>();
  expect(response.statusCode).toBe(body.conversation ? 201 : 200);
  return body;
}

async function started(message: string, extra: object = {}): Promise<ConversationDto> {
  const { conversation } = await start(message, extra);
  if (!conversation) throw new Error(`"${message}" started no conversation`);
  return conversation;
}

function say(threadId: string, content: string, extra: object = {}) {
  return send("POST", `/v1/threads/${threadId}/messages`, team.cookies.editor, {
    content,
    ...extra,
  });
}

async function messages(threadId: string): Promise<ChatMessageDto[]> {
  const response = await send("GET", `/v1/threads/${threadId}/messages`, team.cookies.editor);
  expect(response.statusCode).toBe(200);
  return response.json<ThreadMessagesResponse>().items;
}

async function jobsNamed(queue: "agents" | "media", name: string) {
  return (await queuedJobs(t.deps, queue)).filter((job) => job.name === name);
}

/** Runs the thread's queued picture renders until nothing more is queued for them. */
async function runRenders(threadId: string): Promise<void> {
  const done = new Set<string>();
  for (let round = 0; round < 12; round += 1) {
    const requests = await testDb().imageRequest.findMany({
      where: { threadId },
      select: { id: true },
    });
    const ids = new Set(requests.map((request) => request.id));
    const jobs = (await jobsNamed("media", "image.render")).filter(
      (job) => ids.has((job.data as ImageRenderJob).requestId) && !done.has(String(job.id)),
    );
    if (jobs.length === 0) return;
    for (const job of jobs) {
      done.add(String(job.id));
      await runImageRender(t.deps, job.data as ImageRenderJob, LAST);
    }
  }
}

function imageOf(message: ChatMessageDto | undefined) {
  if (message?.kind !== "IMAGE") throw new Error(`not a picture: ${message?.kind}`);
  return message.payload;
}

async function pictures(query = ""): Promise<AssetListResponse["items"]> {
  const response = await send(
    "GET",
    `/v1/assets?clientId=${client.id}&role=STANDALONE${query}`,
    team.cookies.editor,
  );
  expect(response.statusCode).toBe(200);
  return response.json<AssetListResponse>().items;
}

describe("one picture, made at once", () => {
  it("starts the picture the moment it is asked for, with no plan and no agent", async () => {
    const conversation = await started("Make a picture of a latte on a marble table");
    expect(conversation.kind).toBe("QUICK");
    expect(conversation.campaign).toBeNull();
    expect(conversation.client).toEqual({ id: client.id, name: "Layla Bakery" });
    expect(conversation.title).toBe("Make a picture of a latte on a marble table");

    expect(await jobsNamed("media", "image.render")).toHaveLength(1);
    expect(await queuedJobs(t.deps, "agents")).toHaveLength(0);
    expect(await testDb().campaign.count({ where: { clientId: client.id } })).toBe(0);

    const [asked, making] = await messages(conversation.threadId);
    expect(asked?.role).toBe("USER");
    expect(asked?.content).toBe("Make a picture of a latte on a marble table");
    const before = imageOf(making);
    expect(before).toMatchObject({ state: "making", url: null, assetId: null, change: false });
    // Nothing is in EnmoLab until the file exists.
    expect(await pictures()).toHaveLength(0);

    await runRenders(conversation.threadId);
    const after = imageOf((await messages(conversation.threadId))[1]);
    expect(after).toMatchObject({ state: "ready", version: 1, standIn: true, aspectRatio: "1:1" });
    expect(after.url).toMatch(/^https?:\/\//);

    const [picture] = await pictures();
    expect(picture).toMatchObject({
      id: after.assetId,
      role: "STANDALONE",
      status: "READY",
      version: 1,
      isCurrent: true,
      threadId: conversation.threadId,
      campaign: null,
      post: null,
      createdBy: { id: team.editor.id },
    });
    expect(picture?.rootAssetId).toBe(picture?.id);
    expect(picture?.prompt).toContain(QUICK_IMAGE_MODESTY_RULE);
    expect(picture?.negativePrompt).toContain("women with uncovered hair");
    // The Lab's default view is posts' takes: a conversation's picture is not mixed into it.
    const takes = await send("GET", `/v1/assets?clientId=${client.id}`, team.cookies.editor);
    expect(takes.json<AssetListResponse>().items).toHaveLength(0);
  });

  it("makes a change the next version of the same picture, keeping the words as typed", async () => {
    const conversation = await started("A picture of a latte on a marble table");
    await runRenders(conversation.threadId);
    const first = imageOf((await messages(conversation.threadId))[1]);

    const response = await say(conversation.threadId, "  make it warmer, vertical  ");
    expect(response.statusCode).toBe(201);
    expect(response.json<ChatMessageDto>().content).toBe("make it warmer, vertical");
    const making = imageOf((await messages(conversation.threadId))[3]);
    expect(making).toMatchObject({ state: "making", change: true, version: 2 });
    // The picture in hand stays the current one until the new version exists.
    expect((await pictures())[0]?.id).toBe(first.assetId);

    await runRenders(conversation.threadId);
    const second = imageOf((await messages(conversation.threadId))[3]);
    expect(second).toMatchObject({ state: "ready", version: 2, aspectRatio: "9:16", change: true });

    const current = await pictures();
    expect(current.map((asset) => asset.id)).toEqual([second.assetId]);
    const detail = await send("GET", `/v1/assets/${second.assetId}`, team.cookies.editor);
    const lineage = detail.json<AssetDetailDto>().lineage;
    expect(lineage.versions.map((asset) => [asset.version, asset.isCurrent])).toEqual([
      [1, false],
      [2, true],
    ]);
    expect(lineage.versions[1]?.parentAssetId).toBe(first.assetId);
    expect(lineage.versions[1]?.params.instruction).toBe("make it warmer, vertical");
    const request = await testDb().imageRequest.findFirstOrThrow({
      where: { assetId: second.assetId },
    });
    expect(request.subject).toBe(
      "A picture of a latte on a marble table\nThen changed: make it warmer, vertical",
    );
  });

  it("changes exactly the picture a message names, and never forks an older version", async () => {
    const conversation = await started("A picture of a latte on a marble table");
    await runRenders(conversation.threadId);
    const first = imageOf((await messages(conversation.threadId))[1]);
    expect((await say(conversation.threadId, "another image of the shop front")).statusCode).toBe(
      201,
    );
    await runRenders(conversation.threadId);
    expect(await pictures()).toHaveLength(2);

    // Plain words would change the newest picture; naming the first changes the first.
    const named = await say(conversation.threadId, "add steam", { assetId: first.assetId });
    expect(named.statusCode).toBe(201);
    await runRenders(conversation.threadId);
    const request = await testDb().imageRequest.findFirstOrThrow({
      where: { threadId: conversation.threadId },
      orderBy: { createdAt: "desc" },
    });
    expect(request.parentAssetId).toBe(first.assetId);
    expect(request.version).toBe(2);

    const stale = await say(conversation.threadId, "more steam", { assetId: first.assetId });
    expect(stale.statusCode).toBe(409);
    const other = await started("A photo of a croissant on a plate");
    await runRenders(other.threadId);
    const foreign = await say(other.threadId, "darker", { assetId: first.assetId });
    expect(foreign.statusCode).toBe(404);
    // Neither refused message was stored.
    expect((await messages(other.threadId)).map((message) => message.content)).not.toContain(
      "darker",
    );
  });

  it("starts one conversation and one picture for a double click", async () => {
    const [one, two] = await Promise.all([
      start("A picture of a latte on a marble table"),
      start("A picture of a latte on a marble table"),
    ]);
    expect(one.conversation?.threadId).toBe(two.conversation?.threadId);
    expect(await testDb().imageRequest.count({ where: { clientId: client.id } })).toBe(1);
    expect(await jobsNamed("media", "image.render")).toHaveLength(1);
  });

  it("refuses a second picture while the conversation's last one is being made", async () => {
    const conversation = await started("A picture of a latte on a marble table");
    const response = await say(conversation.threadId, "another image of the shop front");
    expect(response.statusCode).toBe(409);
    expect(response.json<{ error: { message: string } }>().error.message).toContain(
      "still being made",
    );
    expect(await messages(conversation.threadId)).toHaveLength(2);
    expect(await testDb().imageRequest.count({ where: { threadId: conversation.threadId } })).toBe(
      1,
    );
  });

  it("stops one person at the hourly cap, in plain words, and not their teammate", async () => {
    const earlier = await started("A picture of a latte on a marble table");
    await runRenders(earlier.threadId);
    const [template] = await testDb().imageRequest.findMany({
      where: { threadId: earlier.threadId },
    });
    if (!template) throw new Error("no request");
    const { id: _id, assetId: _assetId, messageId: _messageId, ...copy } = template;
    await testDb().imageRequest.createMany({
      data: Array.from({ length: QUICK_IMAGE_LIMITS.perPersonHourly - 1 }, () => ({
        ...copy,
        status: "FAILED",
      })),
    });
    const response = await send("POST", "/v1/conversations", team.cookies.editor, {
      clientId: client.id,
      message: "A photo of a croissant on a plate",
    });
    expect(response.statusCode).toBe(429);
    expect(response.json<{ error: { message: string } }>().error.message).toContain("this hour");
    // Refused before anything was written.
    expect(await testDb().chatThread.count({ where: { clientId: client.id } })).toBe(1);
    const teammate = await start("A photo of a croissant on a plate", {}, team.cookies.manager);
    expect(teammate.conversation?.kind).toBe("QUICK");
  });

  it("makes nothing for a thank-you or a remark about the picture", async () => {
    const conversation = await started("A picture of a latte on a marble table");
    await runRenders(conversation.threadId);
    for (const said of ["thanks!", "perfect", "nice picture, thanks", "شكرا"]) {
      expect((await say(conversation.threadId, said)).statusCode).toBe(201);
    }
    // Stored, and nothing else: no request, no job, no reply.
    expect(await testDb().imageRequest.count({ where: { threadId: conversation.threadId } })).toBe(
      1,
    );
    // Every render job in the queue belongs to that one request.
    const renders = await jobsNamed("media", "image.render");
    expect(new Set(renders.map((job) => (job.data as ImageRenderJob).requestId)).size).toBe(1);
    expect(await queuedJobs(t.deps, "agents")).toHaveLength(0);
    expect(await messages(conversation.threadId)).toHaveLength(6);

    // Words about the picture that ask for no change are asked about, and still cost nothing.
    await say(conversation.threadId, "send the picture to the client");
    expect((await messages(conversation.threadId)).at(-1)?.kind).toBe("INTENT");
    expect(await testDb().imageRequest.count({ where: { threadId: conversation.threadId } })).toBe(
      1,
    );
    expect(await testDb().campaign.count({ where: { clientId: client.id } })).toBe(0);
  });

  it("lets two teammates in one conversation start one picture, not two", async () => {
    const conversation = await started("A picture of a latte on a marble table");
    await runRenders(conversation.threadId);
    const post = (cookie: typeof team.cookies.editor, content: string) =>
      send("POST", `/v1/threads/${conversation.threadId}/messages`, cookie, { content });
    const [one, two] = await Promise.all([
      post(team.cookies.editor, "make it warmer"),
      post(team.cookies.manager, "make it darker"),
    ]);
    expect([one.statusCode, two.statusCode].sort()).toEqual([201, 409]);
    expect(await testDb().imageRequest.count({ where: { threadId: conversation.threadId } })).toBe(
      2,
    );
  });

  it("refuses what the modest-visuals rule forbids, and renders nothing", async () => {
    const conversation = await started("A picture of a woman in a bikini on the beach");
    const [, reply] = await messages(conversation.threadId);
    expect(reply).toMatchObject({ kind: "TEXT", agent: "MANAGER" });
    expect(reply?.content).toBe(QUICK_IMAGE_NOT_MODEST_NOTE);
    expect(await testDb().imageRequest.count({ where: { clientId: client.id } })).toBe(0);
    expect(await jobsNamed("media", "image.render")).toHaveLength(0);

    // The person's own choice of "image" doesn't get around it.
    const chosen = await started("girl in a short dress", { intent: "image" });
    expect((await messages(chosen.threadId))[1]?.content).toBe(QUICK_IMAGE_NOT_MODEST_NOTE);
    expect(await testDb().imageRequest.count({ where: { clientId: client.id } })).toBe(0);

    // Nor does a change to a picture that exists, named or not.
    const picture = await started("A picture of a family at the dinner table");
    await runRenders(picture.threadId);
    const made = imageOf((await messages(picture.threadId))[1]);
    for (const [said, extra] of [
      ["remove her headscarf", { assetId: made.assetId }],
      ["make the dress shorter", {}],
      ["خليها بدون حجاب", {}],
    ] as const) {
      expect((await say(picture.threadId, said, extra)).statusCode).toBe(201);
      expect((await messages(picture.threadId)).at(-1)?.content).toBe(QUICK_IMAGE_NOT_MODEST_NOTE);
    }
    expect(await testDb().imageRequest.count({ where: { threadId: picture.threadId } })).toBe(1);

    // Nor the answer to the one question.
    await say(picture.threadId, "3 pictures of a woman in a bikini");
    const question = (await messages(picture.threadId)).at(-1);
    expect(question?.kind).toBe("INTENT");
    const answered = await send(
      "POST",
      `/v1/threads/${picture.threadId}/intent`,
      team.cookies.editor,
      { messageId: question?.id, intent: "image" },
    );
    expect(answered.statusCode).toBe(200);
    expect((await messages(picture.threadId)).at(-1)?.content).toBe(QUICK_IMAGE_NOT_MODEST_NOTE);
    expect(await testDb().imageRequest.count({ where: { threadId: picture.threadId } })).toBe(1);
  });

  it("sends a logo to Logo ideas", async () => {
    const conversation = await started("I need a logo for my bakery");
    expect((await messages(conversation.threadId))[1]?.content).toBe(QUICK_IMAGE_LOGO_NOTE);
    expect(await jobsNamed("media", "image.render")).toHaveLength(0);
  });
});

describe("what a picture may cost", () => {
  async function queued() {
    const conversation = await started("A picture of a latte on a marble table");
    const request = await testDb().imageRequest.findFirstOrThrow({
      where: { threadId: conversation.threadId },
    });
    return { conversation, request, job: { requestId: request.id, attempt: 1, waited: 0 } };
  }

  it("claims the request before the paid call, so a retry can't pay again", async () => {
    const { conversation, job } = await queued();
    const submit = vi.spyOn(t.deps.visual, "submit").mockRejectedValue(new Error("502 from them"));
    await runImageRender(t.deps, job, { isLast: false });
    await runImageRender(t.deps, job, { isLast: false });
    expect(submit).toHaveBeenCalledTimes(1);
    const shown = imageOf((await messages(conversation.threadId))[1]);
    expect(shown.state).toBe("failed");
    expect(shown.error).toContain("couldn't make this one");
    expect(await pictures()).toHaveLength(0);
  });

  it("never submits a request an earlier attempt claimed", async () => {
    const { conversation, request, job } = await queued();
    // An earlier run claimed it and was cut off before the provider answered.
    await testDb().imageRequest.update({
      where: { id: request.id },
      data: { status: "SUBMITTING" },
    });
    const submit = vi.spyOn(t.deps.visual, "submit");
    await runImageRender(t.deps, job, { isLast: false });
    await runImageRender(t.deps, job, LAST);
    expect(submit).not.toHaveBeenCalled();
    expect(imageOf((await messages(conversation.threadId))[1]).state).toBe("making");
  });

  it("fails a stuck request from the scheduled sweep, with nobody opening its conversation", async () => {
    const { request } = await queued();
    await testDb().imageRequest.update({
      where: { id: request.id },
      data: { status: "SUBMITTING", updatedAt: new Date(t.clock.now().getTime() - 31 * 60_000) },
    });
    await sweep(t.deps);
    const after = await testDb().imageRequest.findUniqueOrThrow({ where: { id: request.id } });
    expect(after.status).toBe("FAILED");
    // It no longer holds its person back in another conversation.
    const next = await start("A photo of a croissant on a plate");
    expect(next.conversation?.kind).toBe("QUICK");
  });

  it("doesn't start a render once the day's allowance has run out", async () => {
    const { conversation, job } = await queued();
    const submit = vi.spyOn(t.deps.visual, "submit");
    const day = utcDayStart(t.clock.now());
    const spent = BigInt(t.deps.config.DAILY_TOKEN_CAP);
    await testDb().tokenUsage.upsert({
      where: { day },
      create: { day, inputTokens: spent },
      update: { inputTokens: spent },
    });
    try {
      await runImageRender(t.deps, job, LAST);
    } finally {
      await testDb().tokenUsage.delete({ where: { day } });
    }
    expect(submit).not.toHaveBeenCalled();
    const shown = imageOf((await messages(conversation.threadId))[1]);
    expect(shown).toMatchObject({ state: "failed", url: null, assetId: null });
    expect(shown.error).toContain("allowance");
  });

  it("says so in plain words when the provider fails, and keeps the provider's words out", async () => {
    const { conversation } = await queued();
    failing = "NSFW_FILTER internal code 7731";
    await runRenders(conversation.threadId);
    const shown = imageOf((await messages(conversation.threadId))[1]);
    expect(shown.state).toBe("failed");
    expect(shown.error).not.toContain("7731");
    expect(await pictures()).toHaveLength(0);
    // A failed picture doesn't block the next one.
    failing = null;
    expect(
      (await say(conversation.threadId, "A picture of a latte on a marble table")).statusCode,
    ).toBe(201);
  });

  it("fails a request nothing has moved for, where its conversation is read, and keeps it failed", async () => {
    const { conversation, request, job } = await queued();
    await runImageRender(t.deps, job, { isLast: false });
    await testDb().imageRequest.update({
      where: { id: request.id },
      data: { updatedAt: new Date(t.clock.now().getTime() - 31 * 60_000) },
    });
    const shown = imageOf((await messages(conversation.threadId))[1]);
    expect(shown.state).toBe("failed");
    // The render finishing late changes nothing.
    await runImageRender(t.deps, { requestId: request.id, attempt: 2, waited: 0 }, LAST);
    expect(imageOf((await messages(conversation.threadId))[1]).state).toBe("failed");
    expect(await pictures()).toHaveLength(0);
  });

  it("leaves nothing behind when the job can't be queued", async () => {
    vi.spyOn(t.deps.queues, "add").mockRejectedValue(new Error("redis is down"));
    const response = await send("POST", "/v1/conversations", team.cookies.editor, {
      clientId: client.id,
      message: "A picture of a latte on a marble table",
    });
    expect(response.statusCode).toBe(500);
    expect(await testDb().chatThread.count({ where: { clientId: client.id } })).toBe(0);
    expect(await testDb().imageRequest.count({ where: { clientId: client.id } })).toBe(0);
  });
});

describe("words that could mean either", () => {
  it("asks one question and creates nothing", async () => {
    const answer = await start("Ramadan offer");
    expect(answer.conversation).toBeNull();
    expect(answer.ask?.options).toEqual(["image", "campaign", "question"]);
    expect(await testDb().chatThread.count({ where: { clientId: client.id } })).toBe(0);
    expect(await testDb().campaign.count({ where: { clientId: client.id } })).toBe(0);
    expect(await queuedJobs(t.deps, "agents")).toHaveLength(0);
    expect(await queuedJobs(t.deps, "media")).toHaveLength(0);

    // The answer comes back with the same words and the choice.
    const chosen = await started("Ramadan offer", { intent: "image" });
    expect(chosen.kind).toBe("QUICK");
    expect(await jobsNamed("media", "image.render")).toHaveLength(1);
  });

  it("asks inside a conversation, acts on the answer once, and stores the words once", async () => {
    const conversation = await started("What is their tone?");
    const response = await say(conversation.threadId, "Make 3 images of the new cups");
    expect(response.statusCode).toBe(201);
    const question = (await messages(conversation.threadId)).at(-1);
    if (question?.kind !== "INTENT") throw new Error("no question");
    expect(question.payload.chosen).toBeNull();
    expect(await jobsNamed("media", "image.render")).toHaveLength(0);

    const choose = () =>
      send("POST", `/v1/threads/${conversation.threadId}/intent`, team.cookies.editor, {
        messageId: question.id,
        intent: "image",
      });
    const [one, two] = await Promise.all([choose(), choose()]);
    expect([one.statusCode, two.statusCode].sort()).toEqual([200, 409]);
    expect(await jobsNamed("media", "image.render")).toHaveLength(1);
    const after = await messages(conversation.threadId);
    expect(
      after.filter((message) => message.content === "Make 3 images of the new cups"),
    ).toHaveLength(1);
    const answered = after.find((message) => message.id === question.id);
    expect(answered?.kind === "INTENT" && answered.payload.chosen).toBe("image");
    expect(imageOf(after.at(-1)).state).toBe("making");
  });

  it("starts a campaign with its own conversation when a campaign is the answer", async () => {
    const conversation = await started("What is their tone?");
    await say(conversation.threadId, "Make an image for our Instagram story");
    const question = (await messages(conversation.threadId)).at(-1);
    const response = await send(
      "POST",
      `/v1/threads/${conversation.threadId}/intent`,
      team.cookies.editor,
      { messageId: question?.id, intent: "campaign" },
    );
    expect(response.statusCode).toBe(200);
    const moved = response.json<ChooseIntentResponse>().threadId;
    expect(moved).not.toBe(conversation.threadId);

    const campaign = await testDb().campaign.findFirstOrThrow({
      where: { clientId: client.id },
      include: { thread: true },
    });
    expect(campaign.thread?.id).toBe(moved);
    expect(campaign.status).toBe("BRIEFING");
    expect((await messages(moved))[0]?.content).toBe("Make an image for our Instagram story");
    const note = (await messages(conversation.threadId)).at(-1);
    expect(note).toMatchObject({
      kind: "MOVED",
      payload: { threadId: moved, campaignId: campaign.id },
    });
    expect(await jobsNamed("agents", "manager.intake")).toHaveLength(1);
    expect(await queuedJobs(t.deps, "media")).toHaveLength(0);
  });
});

describe("a campaign still goes through its plan", () => {
  it("renders nothing for five videos before the plan is approved", async () => {
    const conversation = await started("Make five videos for the new branch opening");
    expect(conversation.kind).toBe("CAMPAIGN");
    expect(conversation.campaign?.status).toBe("BRIEFING");
    expect(conversation.title).toBe("Make five videos for the new branch opening");

    const intake = await jobsNamed("agents", "manager.intake");
    expect(intake).toHaveLength(1);
    expect(await queuedJobs(t.deps, "media")).toHaveLength(0);
    expect(await testDb().asset.count({ where: { clientId: client.id } })).toBe(0);
    expect(await testDb().imageRequest.count({ where: { clientId: client.id } })).toBe(0);

    // Its chat is the campaign's: words about a picture there are a turn of the brief.
    const turn = await say(conversation.threadId, "and make a picture of the shop front");
    expect(turn.statusCode).toBe(201);
    expect(await jobsNamed("agents", "manager.intake")).toHaveLength(2);
    expect(await queuedJobs(t.deps, "media")).toHaveLength(0);
    expect(await testDb().imageRequest.count({ where: { clientId: client.id } })).toBe(0);
    // Nor do the fields a quick conversation reads: a campaign's chat ignores both.
    const withFields = await say(conversation.threadId, "one more thing", {
      intent: "image",
      assetId: "nope",
    });
    expect(withFields.statusCode).toBe(201);
    expect(await jobsNamed("agents", "manager.intake")).toHaveLength(3);
    expect(await queuedJobs(t.deps, "media")).toHaveLength(0);
    expect(await testDb().imageRequest.count({ where: { clientId: client.id } })).toBe(0);
    // And the one question can't be answered there.
    const intent = await send(
      "POST",
      `/v1/threads/${conversation.threadId}/intent`,
      team.cookies.editor,
      { messageId: turn.json<ChatMessageDto>().id, intent: "image" },
    );
    expect(intent.statusCode).toBe(409);
  });

  it("starts one campaign for a double click inside a quick conversation", async () => {
    const conversation = await started("What is their tone?");
    const [one, two] = await Promise.all([
      say(conversation.threadId, "Plan a campaign for Eid"),
      say(conversation.threadId, "Plan a campaign for Eid"),
    ]);
    expect([one.statusCode, two.statusCode]).toEqual([201, 201]);
    expect(await testDb().campaign.count({ where: { clientId: client.id } })).toBeLessThanOrEqual(
      2,
    );
    // One after the other, as a slow double click arrives: the second finds the first.
    await say(conversation.threadId, "Plan a campaign for Ramadan");
    await say(conversation.threadId, "Plan a campaign for Ramadan");
    expect(
      await testDb().campaign.count({
        where: { clientId: client.id, name: "Plan a campaign for Ramadan" },
      }),
    ).toBe(1);
    const notes = (await messages(conversation.threadId)).filter(
      (message) => message.kind === "MOVED",
    );
    expect(
      new Set(notes.slice(-2).map((note) => note.kind === "MOVED" && note.payload.campaignId)).size,
    ).toBe(1);
  });

  it("starts one campaign for a double click", async () => {
    const first = await started("Plan a Ramadan campaign for the bakery");
    const second = await started("Plan a Ramadan campaign for the bakery");
    expect(second.threadId).toBe(first.threadId);
    expect(await testDb().campaign.count({ where: { clientId: client.id } })).toBe(1);
  });
});

describe("a question about the client", () => {
  it("is answered once, from the profile, with where the answer comes from", async () => {
    const conversation = await started("What is their tone of voice?");
    expect(conversation.kind).toBe("QUICK");
    const [job] = await jobsNamed("agents", "manager.answer");
    expect(await queuedJobs(t.deps, "media")).toHaveLength(0);
    if (!job) throw new Error("no answer job");

    await runManagerAnswer(t.deps, job.data as ManagerAnswerJob, LAST);
    await runManagerAnswer(t.deps, job.data as ManagerAnswerJob, LAST);
    const all = await messages(conversation.threadId);
    expect(all).toHaveLength(2);
    const answer = all[1];
    if (answer?.kind !== "ANSWER") throw new Error(`not an answer: ${answer?.kind}`);
    expect(answer.agent).toBe("MANAGER");
    expect(answer.content).toContain("Warm and plain.");
    expect(answer.payload).toEqual({ basis: ["brand_voice"], questionId: all[0]?.id });
    const run = await testDb().agentRun.findFirstOrThrow({
      where: { clientId: client.id, agent: "MANAGER", action: "answer" },
    });
    expect(run.campaignId).toBeNull();
  });
});

describe("reading what was typed", () => {
  it("keeps what was understood with the picture, and what each message was read as", async () => {
    const conversation = await started("A picture of a latte on a marble table");
    await runRenders(conversation.threadId);
    expect((await say(conversation.threadId, "What is their tone?")).statusCode).toBe(201);
    const [asked, picture, question] = await messages(conversation.threadId);
    expect(asked).toMatchObject({ role: "USER", payload: { readAs: "image" } });
    expect(imageOf(picture).understood).toBe("A picture: A picture of a latte on a marble table");
    expect(question).toMatchObject({ role: "USER", payload: { readAs: "question" } });
  });

  it("goes by the word rules when the day's allowance has run out", async () => {
    await testDb().tokenUsage.create({
      data: { day: utcDayStart(t.deps.clock.now()), inputTokens: 10_000_000, outputTokens: 0 },
    });
    const { conversation } = await start("A picture of a latte on a marble table");
    const [, picture] = await messages(conversation!.threadId);
    expect(imageOf(picture)).toMatchObject({ understood: null });
    expect((await start("latte")).ask).not.toBeNull();
  });

  it("makes a rough note clear without storing or making anything", async () => {
    const response = await send("POST", "/v1/conversations/improve", team.cookies.editor, {
      clientId: client.id,
      text: "  reel for   the new branch ",
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      text: "Request: reel for the new branch",
      missing: ["When should it go out?"],
    });
    expect(await testDb().chatThread.count({ where: { clientId: client.id } })).toBe(0);
    const unknown = await send("POST", "/v1/conversations/improve", team.cookies.editor, {
      clientId: "nobody",
      text: "a reel",
    });
    expect(unknown.statusCode).toBe(404);
  });
});

describe("a client's list of conversations", () => {
  it("holds its quick conversations and its campaigns, the one written in last first", async () => {
    const picture = await started("A picture of a latte on a marble table");
    const campaign = await started("Plan a Ramadan campaign for the bakery");
    const question = await started("What is their tone?");
    const other = await createClient({ name: "Other" });
    await send("POST", "/v1/conversations", team.cookies.editor, {
      clientId: other.id,
      message: "What is their tone?",
    });

    const list = async () => {
      const response = await send(
        "GET",
        `/v1/conversations?clientId=${client.id}`,
        team.cookies.editor,
      );
      expect(response.statusCode).toBe(200);
      return response.json<ConversationListResponse>().items;
    };
    expect((await list()).map((item) => item.threadId).sort()).toEqual(
      [picture.threadId, campaign.threadId, question.threadId].sort(),
    );

    await runRenders(picture.threadId);
    await say(picture.threadId, "make it warmer");
    expect((await list())[0]?.threadId).toBe(picture.threadId);

    const one = await send("GET", `/v1/conversations/${campaign.threadId}`, team.cookies.editor);
    expect(one.json<ConversationDto>()).toMatchObject({
      kind: "CAMPAIGN",
      title: "Plan a Ramadan campaign for the bakery",
      client: { id: client.id },
      createdBy: { id: team.editor.id },
    });

    // An archived campaign leaves the list; its chat stays readable.
    const archived = await send(
      "POST",
      `/v1/campaigns/${campaign.campaign?.id}/archive`,
      team.cookies.manager,
    );
    expect(archived.statusCode).toBe(200);
    expect((await list()).map((item) => item.threadId)).not.toContain(campaign.threadId);
    expect(await messages(campaign.threadId)).not.toHaveLength(0);
    const missing = await send("GET", "/v1/conversations?clientId=nope", team.cookies.editor);
    expect(missing.statusCode).toBe(404);
  });

  it("starts nothing for a client that is archived or still in setup", async () => {
    const archived = await createClient({ name: "Gone", archivedAt: new Date() });
    const gone = await send("POST", "/v1/conversations", team.cookies.editor, {
      clientId: archived.id,
      message: "A picture of a latte on a marble table",
    });
    expect(gone.statusCode).toBe(404);

    const conversation = await started("What is their tone?");
    await testDb().client.update({ where: { id: client.id }, data: { inSetup: true } });
    const setup = await send("POST", "/v1/conversations", team.cookies.editor, {
      clientId: client.id,
      message: "A picture of a latte on a marble table",
    });
    expect(setup.statusCode).toBe(409);
    await testDb().client.update({
      where: { id: client.id },
      data: { inSetup: false, archivedAt: new Date() },
    });
    const late = await say(conversation.threadId, "A picture of a latte on a marble table");
    expect(late.statusCode).toBe(409);
    expect(await testDb().imageRequest.count({ where: { clientId: client.id } })).toBe(0);
  });
});

describe("the database's rule for a conversation", () => {
  it("keeps a campaign's chat with its campaign and a quick one with its client", async () => {
    await expect(testDb().chatThread.create({ data: { kind: "QUICK" } })).rejects.toThrow();
    await expect(testDb().chatThread.create({ data: { kind: "CAMPAIGN" } })).rejects.toThrow();
    await expect(
      testDb().chatThread.create({ data: { kind: "CAMPAIGN", clientId: client.id } }),
    ).rejects.toThrow();
  });
});
