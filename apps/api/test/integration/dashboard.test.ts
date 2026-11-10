import type { Campaign, Client, Post, TaskGraph } from "@enmo/db";
import {
  defaultApprovalChain,
  GROWTH_WEEKS,
  KanbanColumn,
  LEARNINGS_PAGE_DEFAULT,
  missingPublishScopes,
  PIPELINE_CARDS_PER_COLUMN,
  variantFormat,
  type AgentName,
  type AlertListResponse,
  type AnalyzeClientResponse,
  type ApprovalStatus,
  type CampaignStatus,
  type GrowthDto,
  type LearningListResponse,
  type PipelineDto,
  type Platform,
  type PostStatus,
  type PostType,
  type PublishStatus,
  type Role,
  type TaskStatus,
} from "@enmo/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Deps } from "../../src/deps";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "../../src/lib/clock";
import { PUBLISH_CANCEL_REASONS } from "../../src/orchestrator/publishing";
import { STALL_REQUEUE_NOTE, sweep } from "../../src/orchestrator/sweeper";
import { toServiceUser } from "../../src/services/actor";
import { listAlerts } from "../../src/services/dashboard/alerts";
import { getGrowth } from "../../src/services/dashboard/growth";
import { listLearnings } from "../../src/services/dashboard/learnings";
import { getPipeline } from "../../src/services/dashboard/pipeline";
import { buildTestApp, type TestApp } from "../helpers/app";
import { sessionCookieFor, type CookieHeader } from "../helpers/auth";
import { testDb } from "../helpers/db";
import { createClient, createUser, type TestUser } from "../helpers/factories";
import { obliterateQueues, seedPipeline, sender, testCopy } from "../helpers/route-fixtures";

/*
 * The Command Center's reads (DESIGN §E "dashboard", §F "Growth dashboard v1"): the kanban, the
 * open alerts, the learnings feed and the growth tiles, over one client or every active one, plus
 * POST /clients/:id/analyze. Rows are seeded straight through Prisma as the pipeline would have
 * left them.
 */

const CAP = 50_000;
/** Wednesday 24 March 2027, 12:00 UTC (15:00 in Riyadh). */
const NOW = new Date("2027-03-24T12:00:00.000Z");
const RIYADH = "Asia/Riyadh";

let t: TestApp;
const send = sender(() => t.app);
let admin: TestUser;
let refs = 0;

beforeAll(async () => {
  t = await buildTestApp({ env: { DAILY_TOKEN_CAP: String(CAP) } });
});

afterAll(async () => {
  await t.close();
});

beforeEach(async () => {
  t.clock.set(NOW);
  admin = await createUser({ role: "ADMIN" });
});

const ago = (ms: number) => new Date(NOW.getTime() - ms);
const at = (iso: string) => new Date(iso);

async function cookieFor(role: Role): Promise<CookieHeader> {
  return sessionCookieFor(await createUser({ role }), { now: t.clock.now() });
}

async function get<T>(url: string, cookie: CookieHeader): Promise<T> {
  const response = await send("GET", url, cookie);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<T>();
}

/* ─── seeding ───────────────────────────────────────────────────────────────────────────────── */

async function campaignOf(
  client: Client,
  input: { status?: CampaignStatus; briefAt?: Date; name?: string } = {},
): Promise<Campaign> {
  return testDb().campaign.create({
    data: {
      clientId: client.id,
      name: input.name ?? "Iced line",
      status: input.status ?? "PRODUCING",
      briefAt: input.briefAt ?? NOW,
      briefLockedAt: input.briefAt ?? NOW,
      createdById: admin.id,
      thread: { create: {} },
    },
  });
}

interface VariantSeed {
  platform: Platform;
  job?: PublishStatus;
  scheduledFor?: Date;
  publishedAt?: Date;
  lastError?: string;
  jobUpdatedAt?: Date;
  /** When the job was put on its slot. */
  slottedAt?: Date;
  score?: number;
  engagementRate?: number;
  baselineRate?: number;
}

interface PostSeed {
  type?: PostType;
  status?: PostStatus;
  /** false: no copy yet. */
  copy?: boolean;
  approvedAt?: Date;
  liveAt?: Date;
  needsAttention?: boolean;
  attentionReason?: string;
  humanEditCount?: number;
  targetDate?: string;
  /** One ApprovalRequest per entry, rounds 1, 2, … */
  rounds?: readonly ApprovalStatus[];
  variants?: readonly VariantSeed[];
  updatedAt?: Date;
}

async function postIn(campaign: Campaign, seed: PostSeed = {}): Promise<Post> {
  const db = testDb();
  const type = seed.type ?? "STATIC";
  const variants = seed.variants ?? [];
  const post = await db.post.create({
    data: {
      campaignId: campaign.id,
      clientId: campaign.clientId!,
      ref: `p${++refs}`,
      type,
      platforms: variants.length > 0 ? variants.map((variant) => variant.platform) : ["INSTAGRAM"],
      status: seed.status ?? "DRAFTING",
      ...(seed.copy === false ? {} : { copy: testCopy() }),
      approvedAt: seed.approvedAt ?? null,
      liveAt: seed.liveAt ?? null,
      needsAttention: seed.needsAttention ?? false,
      attentionReason: seed.attentionReason ?? null,
      humanEditCount: seed.humanEditCount ?? 0,
      targetDate: seed.targetDate ? at(`${seed.targetDate}T00:00:00.000Z`) : null,
      ...(seed.updatedAt ? { updatedAt: seed.updatedAt } : {}),
    },
  });
  for (const [index, status] of (seed.rounds ?? []).entries()) {
    await db.approvalRequest.create({
      data: {
        postId: post.id,
        round: index + 1,
        status,
        chain: defaultApprovalChain(),
        contentHash: `fixture-${post.id}-${index + 1}`,
        resolvedAt: status === "PENDING" ? null : NOW,
      },
    });
  }
  for (const seeded of variants) {
    const variant = await db.postVariant.create({
      data: {
        postId: post.id,
        platform: seeded.platform,
        format: variantFormat(type, seeded.platform)!,
        caption: "Cold brew, warm evenings.",
        hashtags: ["#Iced"],
        score: seeded.score ?? null,
        engagementRate: seeded.engagementRate ?? null,
        baselineRate: seeded.baselineRate ?? null,
        scoredAt: seeded.score === undefined ? null : NOW,
      },
    });
    if (!seeded.job) continue;
    await db.publishJob.create({
      data: {
        variantId: variant.id,
        platform: seeded.platform,
        status: seeded.job,
        scheduledFor: seeded.scheduledFor ?? seeded.publishedAt ?? NOW,
        slotSource: "publisher",
        dryRun: true,
        publishedAt: seeded.publishedAt ?? null,
        liveUrl:
          seeded.job === "PUBLISHED" ? `https://dryrun.enmo.marketing/x/${variant.id}` : null,
        lastError: seeded.lastError ?? null,
        slottedAt: seeded.slottedAt ?? null,
        ...(seeded.jobUpdatedAt ? { updatedAt: seeded.jobUpdatedAt } : {}),
      },
    });
  }
  return post;
}

function graphOf(campaign: Campaign): Promise<TaskGraph> {
  return testDb().taskGraph.create({
    data: {
      campaignId: campaign.id,
      version: 1,
      status: "APPROVED",
      summary: "Seeded plan",
      graph: {},
      estimate: {},
      approvedById: admin.id,
      approvedAt: NOW,
    },
  });
}

let nodes = 0;

function taskIn(
  graph: TaskGraph,
  task: {
    agent: AgentName;
    action: string;
    status: TaskStatus;
    post?: Post;
    error?: string;
    queuedAt?: Date;
    startedAt?: Date;
    finishedAt?: Date;
    updatedAt?: Date;
  },
) {
  return testDb().agentTask.create({
    data: {
      graphId: graph.id,
      nodeKey: `n${++nodes}`,
      agent: task.agent,
      action: task.action,
      postId: task.post?.id ?? null,
      status: task.status,
      error: task.error ?? null,
      queuedAt: task.queuedAt ?? null,
      startedAt: task.startedAt ?? null,
      finishedAt: task.finishedAt ?? null,
      ...(task.updatedAt ? { updatedAt: task.updatedAt } : {}),
    },
  });
}

let externalIds = 0;

function accountOf(
  client: Client,
  account: {
    platform: Platform;
    handle: string;
    status?: "ACTIVE" | "EXPIRED" | "REVOKED" | "ERROR";
    scopes?: string[];
    tokenExpiresAt?: Date;
    refreshExpiresAt?: Date;
    lastCheckedAt?: Date;
  },
) {
  return testDb().socialAccount.create({
    data: {
      clientId: client.id,
      platform: account.platform,
      externalId: `ext-${++externalIds}`,
      handle: account.handle,
      accessTokenEnc: "v1:fixture:not:a-real-token",
      status: account.status ?? "ACTIVE",
      scopes: account.scopes ?? [],
      tokenExpiresAt: account.tokenExpiresAt ?? null,
      refreshExpiresAt: account.refreshExpiresAt ?? null,
      lastCheckedAt: account.lastCheckedAt ?? null,
    },
  });
}

/* ─── pipeline ──────────────────────────────────────────────────────────────────────────────── */

describe("GET /v1/dashboard/pipeline", () => {
  it("places every post of the active clients in its column, newest cards first", async () => {
    const alpha = await createClient({ name: "Alpha" });
    const beta = await createClient({ name: "Beta" });
    const gone = await createClient({ name: "Gone", archivedAt: ago(DAY_MS) });
    const campaign = await campaignOf(alpha);
    const shelved = await campaignOf(alpha, { status: "ARCHIVED" });
    const betaCampaign = await campaignOf(beta);

    // Created oldest first: each post was updated a minute after the one before it.
    let minute = 0;
    const next = (seed: PostSeed, into: Campaign = campaign) =>
      postIn(into, { ...seed, updatedAt: ago(HOUR_MS - ++minute * MINUTE_MS) });
    const idea = await next({ status: "IDEA", copy: false });
    const drafting = await next({ status: "DRAFTING", copy: false });
    const changes = await next({ status: "CHANGES_REQUESTED" });
    const visualizing = await next({ status: "VISUALIZING" });
    const qa = await next({ status: "QA" });
    const betaPending = await next(
      { status: "PENDING_APPROVAL", rounds: ["PENDING"] },
      betaCampaign,
    );
    const pending = await next({
      status: "PENDING_APPROVAL",
      rounds: ["PENDING"],
      needsAttention: true,
      attentionReason: "Held back: the caption uses a banned word",
    });
    const scheduled = await next({ status: "SCHEDULED", approvedAt: ago(DAY_MS) });
    const live = await next({ status: "LIVE", approvedAt: ago(DAY_MS), liveAt: ago(HOUR_MS) });
    const scored = await next({ status: "SCORED", approvedAt: ago(DAY_MS), liveAt: ago(HOUR_MS) });
    // A FAILED post stays where it failed: publishing, live, drafted, or before any copy.
    const failedPublishing = await next({ status: "FAILED", approvedAt: ago(DAY_MS) });
    const failedLive = await next({
      status: "FAILED",
      approvedAt: ago(DAY_MS),
      liveAt: ago(HOUR_MS),
    });
    const failedDraft = await next({ status: "FAILED", copy: false });
    const failedVisual = await next({ status: "FAILED" });
    // Left out: an archived campaign's post and an archived client's.
    await next({ status: "DRAFTING" }, shelved);
    await next({ status: "DRAFTING" }, await campaignOf(gone));

    const cookie = await cookieFor("MANAGER");
    const board = await get<PipelineDto>("/v1/dashboard/pipeline", cookie);
    const ids = (column: PipelineDto["columns"][number]) => column.cards.map((card) => card.id);
    expect(
      board.columns.map((column) => ({
        column: column.column,
        label: column.label,
        count: column.count,
        cards: ids(column),
      })),
    ).toEqual([
      { column: "IDEA", label: "Idea", count: 1, cards: [idea.id] },
      {
        column: "DRAFT",
        label: "Draft",
        count: 3,
        cards: [failedDraft.id, changes.id, drafting.id],
      },
      {
        column: "VISUAL",
        label: "Visual",
        count: 3,
        cards: [failedVisual.id, qa.id, visualizing.id],
      },
      { column: "APPROVAL", label: "Approval", count: 2, cards: [pending.id, betaPending.id] },
      {
        column: "SCHEDULED",
        label: "Scheduled",
        count: 2,
        cards: [failedPublishing.id, scheduled.id],
      },
      { column: "LIVE", label: "Live", count: 2, cards: [failedLive.id, live.id] },
      { column: "SCORED", label: "Scored", count: 1, cards: [scored.id] },
    ]);
    expect(board.total).toBe(14);
    // The four FAILED posts plus the one flagged.
    expect(board.needsAttention).toBe(5);

    // Cards are whole PostDtos, placed like the post itself says and decided per viewer.
    const cards = board.columns.flatMap((column) => column.cards);
    expect(cards.find((card) => card.id === failedDraft.id)).toMatchObject({
      status: "FAILED",
      column: "DRAFT",
      failed: true,
      copy: null,
    });
    expect(cards.find((card) => card.id === pending.id)).toMatchObject({
      column: "APPROVAL",
      pill: "PENDING_APPROVAL",
      needsAttention: true,
      copy: testCopy(),
      currentApproval: { round: 1, status: "PENDING", canDecide: true },
    });
    const asEditor = await get<PipelineDto>("/v1/dashboard/pipeline", await cookieFor("EDITOR"));
    const editorCard = asEditor.columns
      .flatMap((column) => column.cards)
      .find((card) => card.id === pending.id);
    expect(editorCard?.currentApproval?.canDecide).toBe(false);

    const betaBoard = await get<PipelineDto>(`/v1/dashboard/pipeline?clientId=${beta.id}`, cookie);
    expect(betaBoard.columns.map((column) => [column.column, column.count])).toEqual(
      KanbanColumn.options.map((column) => [column, column === "APPROVAL" ? 1 : 0]),
    );
    expect(betaBoard).toMatchObject({ total: 1, needsAttention: 0 });
    expect(betaBoard.columns[3]!.cards.map((card) => card.id)).toEqual([betaPending.id]);

    // An archived client shows nothing, even when asked for by id.
    const goneBoard = await get<PipelineDto>(`/v1/dashboard/pipeline?clientId=${gone.id}`, cookie);
    expect(goneBoard.total).toBe(0);
  });

  it("counts every post of a column but returns only its newest cards", async () => {
    const campaign = await campaignOf(await createClient());
    const posts: Post[] = [];
    for (let index = 0; index < PIPELINE_CARDS_PER_COLUMN + 2; index++) {
      posts.push(
        await postIn(campaign, {
          status: "IDEA",
          copy: false,
          updatedAt: ago(DAY_MS - index * MINUTE_MS),
        }),
      );
    }
    const board = await get<PipelineDto>("/v1/dashboard/pipeline", await cookieFor("EDITOR"));
    const [ideas] = board.columns;
    expect(ideas!.count).toBe(PIPELINE_CARDS_PER_COLUMN + 2);
    expect(ideas!.cards.map((card) => card.id)).toEqual(
      posts
        .slice(2)
        .reverse()
        .map((post) => post.id),
    );
    expect(board.total).toBe(PIPELINE_CARDS_PER_COLUMN + 2);
  });

  it("is an empty board with no posts", async () => {
    const board = await get<PipelineDto>("/v1/dashboard/pipeline", await cookieFor("EDITOR"));
    expect(board).toEqual({
      columns: KanbanColumn.options.map((column) => ({
        column,
        label: expect.any(String) as string,
        count: 0,
        cards: [],
      })),
      total: 0,
      needsAttention: 0,
    });
  });
});

/* ─── alerts ────────────────────────────────────────────────────────────────────────────────── */

describe("GET /v1/dashboard/alerts", () => {
  it("lists what needs a person now from each source, newest first", async () => {
    const alpha = await createClient({ name: "Alpha" });
    const beta = await createClient({ name: "Beta" });
    const gone = await createClient({ name: "Gone", archivedAt: ago(DAY_MS) });
    const campaign = await campaignOf(alpha);
    const graph = await graphOf(campaign);

    const drafting = await postIn(campaign, {
      status: "DRAFTING",
      needsAttention: true,
      attentionReason: "Copywriter (write, p1) kept returning output that breaks its contract.",
    });
    const escalated = await taskIn(graph, {
      agent: "COPYWRITER",
      action: "write",
      status: "ESCALATED",
      post: drafting,
      error: "Copywriter (write, p1) kept returning output that breaks its contract.",
      finishedAt: ago(3 * HOUR_MS),
    });
    const failedTask = await taskIn(graph, {
      agent: "MANAGER",
      action: "qa",
      status: "FAILED",
      error: "Manager (qa) had its request rejected by the model provider.",
      finishedAt: ago(2 * HOUR_MS),
    });
    const stalled = await postIn(campaign, { status: "ADAPTING" });
    const stuck = await taskIn(graph, {
      agent: "ADAPTER",
      action: "adapt",
      status: "QUEUED",
      post: stalled,
      error: STALL_REQUEUE_NOTE,
      queuedAt: ago(10 * MINUTE_MS),
    });
    // Working normally, done, or waiting on the budget: no task alert of their own.
    await taskIn(graph, {
      agent: "COPYWRITER",
      action: "write",
      status: "RUNNING",
      startedAt: ago(MINUTE_MS),
    });
    await taskIn(graph, { agent: "COPYWRITER", action: "write", status: "SUCCEEDED" });
    await taskIn(graph, {
      agent: "COPYWRITER",
      action: "write",
      status: "BLOCKED_BUDGET",
      updatedAt: ago(50 * MINUTE_MS),
    });
    await taskIn(graph, {
      agent: "VISUAL_DIRECTOR",
      action: "direct",
      status: "BLOCKED_BUDGET",
      updatedAt: ago(40 * MINUTE_MS),
    });

    // The failed job explains its FAILED post, so the post raises nothing of its own.
    const unpublished = await postIn(campaign, {
      status: "FAILED",
      approvedAt: ago(DAY_MS),
      needsAttention: true,
      attentionReason: "Instagram rejected the media",
      variants: [
        {
          platform: "INSTAGRAM",
          job: "FAILED",
          scheduledFor: at("2027-03-20T16:00:00.000Z"),
          lastError: "Instagram rejected the media.",
          jobUpdatedAt: ago(90 * MINUTE_MS),
        },
      ],
    });
    const unscheduled = await postIn(campaign, {
      status: "APPROVED",
      approvedAt: ago(DAY_MS),
      targetDate: "2027-04-02",
      needsAttention: true,
      attentionReason: "The Publisher couldn't schedule it on Instagram: no free slot is left",
      updatedAt: ago(20 * MINUTE_MS),
    });
    const heldBack = await postIn(campaign, {
      status: "PENDING_APPROVAL",
      needsAttention: true,
      attentionReason: "Held back: the caption uses a banned word",
      updatedAt: ago(15 * MINUTE_MS),
    });

    const expired = await accountOf(alpha, {
      platform: "INSTAGRAM",
      handle: "alpha.cafe",
      status: "EXPIRED",
      lastCheckedAt: ago(DAY_MS),
    });
    const expiring = await accountOf(alpha, {
      platform: "FACEBOOK",
      handle: "Alpha Cafe",
      tokenExpiresAt: new Date(NOW.getTime() + 3 * DAY_MS - HOUR_MS),
      lastCheckedAt: ago(25 * MINUTE_MS),
    });
    const underScoped = await accountOf(alpha, {
      platform: "INSTAGRAM",
      handle: "alpha.two",
      scopes: ["instagram_basic"],
      tokenExpiresAt: new Date(NOW.getTime() + 50 * DAY_MS),
      lastCheckedAt: ago(35 * MINUTE_MS),
    });
    // Fine: a TikTok access token renews itself, and this Facebook token has weeks left.
    await accountOf(alpha, {
      platform: "TIKTOK",
      handle: "alpha.tok",
      tokenExpiresAt: new Date(NOW.getTime() + HOUR_MS),
      refreshExpiresAt: new Date(NOW.getTime() + 300 * DAY_MS),
      lastCheckedAt: ago(MINUTE_MS),
    });
    await accountOf(alpha, {
      platform: "FACEBOOK",
      handle: "Alpha Two",
      tokenExpiresAt: new Date(NOW.getTime() + 30 * DAY_MS),
    });
    const betaTok = await accountOf(beta, {
      platform: "TIKTOK",
      handle: "beta.tok",
      tokenExpiresAt: new Date(NOW.getTime() + HOUR_MS),
      refreshExpiresAt: new Date(NOW.getTime() + 2 * DAY_MS),
      lastCheckedAt: ago(5 * MINUTE_MS),
    });

    // Nothing from an archived campaign or client.
    const shelved = await campaignOf(alpha, { status: "ARCHIVED" });
    const shelvedPost = await postIn(shelved, { status: "FAILED", needsAttention: true });
    await taskIn(await graphOf(shelved), {
      agent: "COPYWRITER",
      action: "write",
      status: "ESCALATED",
      post: shelvedPost,
      finishedAt: ago(MINUTE_MS),
    });
    await postIn(await campaignOf(gone), { status: "FAILED", needsAttention: true });
    await accountOf(gone, { platform: "INSTAGRAM", handle: "gone", status: "EXPIRED" });

    const cookie = await cookieFor("EDITOR");
    const { items } = await get<AlertListResponse>("/v1/dashboard/alerts", cookie);
    const brief = `/brief/${campaign.id}`;
    const base = { clientId: alpha.id, campaignId: campaign.id };
    const account = { entityType: "SocialAccount", campaignId: null, postId: null };
    expect(items).toEqual([
      {
        ...account,
        id: `social-account:${betaTok.id}`,
        kind: "token_expiring",
        entityId: betaTok.id,
        message:
          "TikTok account beta.tok: its sign-in runs out in 2 days; reconnect it before then.",
        clientId: beta.id,
        href: `/clients/${beta.id}?tab=accounts`,
        action: null,
        createdAt: ago(5 * MINUTE_MS).toISOString(),
      },
      {
        ...base,
        id: `agent-task:${stuck.id}`,
        kind: "stuck",
        entityType: "AgentTask",
        entityId: stuck.id,
        message: `Adapter (adapt, ${stalled.ref}) stalled for more than 15 minutes and was re-queued once; it is stopped if it stalls again.`,
        postId: stalled.id,
        href: brief,
        action: null,
        createdAt: ago(10 * MINUTE_MS).toISOString(),
      },
      {
        ...base,
        id: `post:${heldBack.id}`,
        kind: "failed",
        entityType: "Post",
        entityId: heldBack.id,
        message: `${heldBack.ref}: Held back: the caption uses a banned word.`,
        postId: heldBack.id,
        href: brief,
        action: null,
        createdAt: ago(15 * MINUTE_MS).toISOString(),
      },
      {
        ...base,
        id: `post:${unscheduled.id}`,
        kind: "failed",
        entityType: "Post",
        entityId: unscheduled.id,
        message: `${unscheduled.ref}: The Publisher couldn't schedule it on Instagram: no free slot is left.`,
        postId: unscheduled.id,
        href: `/calendar?month=2027-04&client=${alpha.id}`,
        action: null,
        createdAt: ago(20 * MINUTE_MS).toISOString(),
      },
      {
        ...account,
        id: `social-account:${expiring.id}`,
        kind: "token_expiring",
        entityId: expiring.id,
        message:
          "Facebook account Alpha Cafe: its token expires in 3 days; reconnect it before then.",
        clientId: alpha.id,
        href: `/clients/${alpha.id}?tab=accounts`,
        action: null,
        createdAt: ago(25 * MINUTE_MS).toISOString(),
      },
      {
        ...account,
        id: `social-account:${underScoped.id}`,
        kind: "token_expiring",
        entityId: underScoped.id,
        message: `Instagram account alpha.two: its token lacks ${missingPublishScopes("INSTAGRAM", ["instagram_basic"]).join(", ")}; reconnect it.`,
        clientId: alpha.id,
        href: `/clients/${alpha.id}?tab=accounts`,
        action: null,
        createdAt: ago(35 * MINUTE_MS).toISOString(),
      },
      {
        id: "budget",
        kind: "budget",
        entityType: "Budget",
        entityId: null,
        message:
          "2 tasks wait on the daily token budget; the sweeper re-queues them now that there is room.",
        clientId: null,
        campaignId: null,
        postId: null,
        href: null,
        action: null,
        createdAt: ago(50 * MINUTE_MS).toISOString(),
      },
      {
        ...base,
        id: expect.stringMatching(/^publish-job:/) as string,
        kind: "failed",
        entityType: "PublishJob",
        entityId: expect.any(String) as string,
        message: `Publishing ${unpublished.ref} on Instagram failed: Instagram rejected the media.`,
        postId: unpublished.id,
        href: `/calendar?month=2027-03&client=${alpha.id}`,
        action: null,
        createdAt: ago(90 * MINUTE_MS).toISOString(),
      },
      {
        ...base,
        id: `agent-task:${failedTask.id}`,
        kind: "failed",
        entityType: "AgentTask",
        entityId: failedTask.id,
        message: "Manager (qa) had its request rejected by the model provider.",
        postId: null,
        href: brief,
        action: null,
        createdAt: ago(2 * HOUR_MS).toISOString(),
      },
      {
        ...base,
        id: `agent-task:${escalated.id}`,
        kind: "escalated",
        entityType: "AgentTask",
        entityId: escalated.id,
        message: "Copywriter (write, p1) kept returning output that breaks its contract.",
        postId: drafting.id,
        href: brief,
        action: null,
        createdAt: ago(3 * HOUR_MS).toISOString(),
      },
      {
        ...account,
        id: `social-account:${expired.id}`,
        kind: "token_expiring",
        entityId: expired.id,
        message:
          "Instagram account alpha.cafe is expired: reconnect it; nothing can publish through it until then.",
        clientId: alpha.id,
        href: `/clients/${alpha.id}?tab=accounts`,
        action: null,
        createdAt: ago(DAY_MS).toISOString(),
      },
    ]);

    const betaOnly = await get<AlertListResponse>(
      `/v1/dashboard/alerts?clientId=${beta.id}`,
      cookie,
    );
    expect(betaOnly.items.map((item) => item.id)).toEqual([`social-account:${betaTok.id}`]);
    const goneOnly = await get<AlertListResponse>(
      `/v1/dashboard/alerts?clientId=${gone.id}`,
      cookie,
    );
    expect(goneOnly.items).toEqual([]);
  });

  it("raises one held alert per post taken off the schedule, from its cancelled jobs", async () => {
    const client = await createClient({ name: "Hold Co" });
    const campaign = await campaignOf(client);
    const cancelled = (reason: keyof typeof PUBLISH_CANCEL_REASONS, minutesAgo: number) =>
      ({
        job: "CANCELLED",
        lastError: PUBLISH_CANCEL_REASONS[reason],
        scheduledFor: at("2027-03-26T16:00:00.000Z"),
        jobUpdatedAt: ago(minutesAgo * MINUTE_MS),
      }) as const;

    // The client asked for changes: the hold reopened approval and wrote the post's note.
    const askedBack = await postIn(campaign, {
      status: "PENDING_APPROVAL",
      needsAttention: true,
      rounds: ["CHANGES_REQUESTED", "PENDING"],
      variants: [
        { platform: "INSTAGRAM", ...cancelled("clientApproval", 10) },
        { platform: "FACEBOOK", ...cancelled("clientApproval", 10) },
      ],
      updatedAt: ago(10 * MINUTE_MS),
    });
    await testDb().post.update({
      where: { id: askedBack.id },
      data: {
        attentionReason: `${askedBack.ref} was taken off the schedule: the client asked for changes. Their words are under the post; send them on or set them aside.`,
      },
    });
    // The client-approval switch went on: the post waits, approved, with no note of its own.
    const waiting = await postIn(campaign, {
      status: "APPROVED",
      approvedAt: ago(DAY_MS),
      rounds: ["APPROVED"],
      variants: [{ platform: "INSTAGRAM", ...cancelled("clientApproval", 20) }],
    });
    // Banned words at publish time: the guard sent the post back to the Copywriter.
    const banned = await postIn(campaign, {
      status: "DRAFTING",
      rounds: ["APPROVED"],
      variants: [
        { platform: "INSTAGRAM", ...cancelled("bannedWords", 30) },
        { platform: "FACEBOOK", ...cancelled("bannedWords", 31) },
      ],
    });
    // Instagram went out; the guard held Facebook back for a banned word and flagged the post.
    const partlyOut = await postIn(campaign, {
      status: "LIVE",
      approvedAt: ago(DAY_MS),
      needsAttention: true,
      attentionReason: 'The post uses the client\'s banned words: "written"',
      rounds: ["APPROVED"],
      variants: [
        { platform: "INSTAGRAM", job: "PUBLISHED", publishedAt: ago(HOUR_MS) },
        { platform: "FACEBOOK", ...cancelled("bannedWords", 26) },
      ],
      updatedAt: ago(25 * MINUTE_MS),
    });
    // Approved and scheduled again after an earlier hold: nothing is held any more.
    await postIn(campaign, {
      status: "SCHEDULED",
      approvedAt: ago(HOUR_MS),
      rounds: ["APPROVED"],
      variants: [
        { platform: "INSTAGRAM", ...cancelled("bannedWords", 90) },
        { platform: "FACEBOOK", job: "SCHEDULED", scheduledFor: at("2027-03-27T16:00:00.000Z") },
      ],
    });
    // A person's own cancel, and the lifecycle's own re-approval cancel: no hold.
    await postIn(campaign, {
      status: "APPROVED",
      approvedAt: ago(HOUR_MS),
      variants: [
        {
          platform: "INSTAGRAM",
          job: "CANCELLED",
          lastError: "Cancelled by Mona Manager",
          jobUpdatedAt: ago(5 * MINUTE_MS),
        },
      ],
    });
    await postIn(campaign, {
      status: "PENDING_APPROVAL",
      rounds: ["APPROVED", "PENDING"],
      variants: [{ platform: "INSTAGRAM", ...cancelled("copyEdited", 5) }],
    });

    const cookie = await cookieFor("EDITOR");
    const { items } = await get<AlertListResponse>(
      `/v1/dashboard/alerts?clientId=${client.id}`,
      cookie,
    );
    const base = {
      kind: "held",
      entityType: "Post",
      clientId: client.id,
      campaignId: campaign.id,
      href: `/brief/${campaign.id}`,
      action: null,
    };
    expect(items).toEqual([
      {
        ...base,
        id: `held:${askedBack.id}`,
        entityId: askedBack.id,
        postId: askedBack.id,
        // The hold's own note, once: not "p1: p1 was taken off…".
        message: `${askedBack.ref} was taken off the schedule: the client asked for changes. Their words are under the post; send them on or set them aside.`,
        createdAt: ago(10 * MINUTE_MS).toISOString(),
      },
      {
        ...base,
        id: `held:${waiting.id}`,
        entityId: waiting.id,
        postId: waiting.id,
        message: `${waiting.ref} was taken off the schedule: the client hasn't approved this version yet.`,
        createdAt: ago(20 * MINUTE_MS).toISOString(),
      },
      {
        ...base,
        // The flagged post's own alert, "Held" rather than "Failed": nothing failed.
        id: `post:${partlyOut.id}`,
        entityId: partlyOut.id,
        postId: partlyOut.id,
        message: `${partlyOut.ref}: The post uses the client's banned words: "written".`,
        href: `/calendar?client=${client.id}`,
        createdAt: ago(25 * MINUTE_MS).toISOString(),
      },
      {
        ...base,
        id: `held:${banned.id}`,
        entityId: banned.id,
        postId: banned.id,
        message: `${banned.ref} was held back at publish time: the content uses the client's banned words. It's back with the agents and comes round for approval again.`,
        createdAt: ago(30 * MINUTE_MS).toISOString(),
      },
    ]);
  });

  it("words a client hold by where the post is now, once the team sent the changes on", async () => {
    const client = await createClient({ name: "Sent On Co" });
    const campaign = await campaignOf(client);
    const cancelledForClient = (minutesAgo: number) =>
      ({
        job: "CANCELLED",
        lastError: PUBLISH_CANCEL_REASONS.clientApproval,
        scheduledFor: at("2027-03-26T16:00:00.000Z"),
        jobUpdatedAt: ago(minutesAgo * MINUTE_MS),
      }) as const;
    // The team sent the client's words on: the agents are reworking it, the hold's flag is spent.
    const reworking = await postIn(campaign, {
      status: "DRAFTING",
      rounds: ["APPROVED", "CANCELLED"],
      variants: [{ platform: "INSTAGRAM", ...cancelledForClient(10) }],
    });
    // The rework is done and the post is in approval again.
    const inApproval = await postIn(campaign, {
      status: "PENDING_APPROVAL",
      rounds: ["APPROVED", "CANCELLED", "PENDING"],
      variants: [{ platform: "INSTAGRAM", ...cancelledForClient(20) }],
    });

    const { items } = await get<AlertListResponse>(
      `/v1/dashboard/alerts?clientId=${client.id}`,
      await cookieFor("EDITOR"),
    );
    // Not "the client hasn't approved this version yet": the post isn't waiting for the client.
    expect(items.map((item) => [item.kind, item.postId, item.message])).toEqual([
      [
        "held",
        reworking.id,
        `${reworking.ref} was taken off the schedule: the client asked for changes. It's back with the agents and comes round for approval again.`,
      ],
      [
        "held",
        inApproval.id,
        `${inApproval.ref} was taken off the schedule: the client asked for changes. Its approval is open again.`,
      ],
    ]);
  });

  it("raises the budget alert while today's budget is spent, for every client", async () => {
    const client = await createClient();
    await testDb().tokenUsage.create({
      data: {
        day: at("2027-03-24T00:00:00.000Z"),
        inputTokens: 45_000n,
        outputTokens: 15_000n,
        calls: 12,
        updatedAt: ago(5 * MINUTE_MS),
      },
    });
    const cookie = await cookieFor("EDITOR");
    const expected = {
      id: "budget",
      kind: "budget",
      entityType: "Budget",
      entityId: null,
      message:
        "Today's token budget is spent (60,000/50,000 tokens). Agent work resumes after UTC midnight.",
      clientId: null,
      campaignId: null,
      postId: null,
      href: null,
      action: null,
      createdAt: ago(5 * MINUTE_MS).toISOString(),
    };
    expect((await get<AlertListResponse>("/v1/dashboard/alerts", cookie)).items).toEqual([
      expected,
    ]);
    expect(
      (await get<AlertListResponse>(`/v1/dashboard/alerts?clientId=${client.id}`, cookie)).items,
    ).toEqual([{ ...expected, clientId: client.id }]);

    // Yesterday's spend is history.
    t.clock.set(new Date(NOW.getTime() + DAY_MS));
    expect(
      (await get<AlertListResponse>("/v1/dashboard/alerts", await cookieFor("EDITOR"))).items,
    ).toEqual([]);
  });

  it("flags posts whose metrics can't be read, and accounts whose posts can't be read", async () => {
    const client = await createClient({ name: "Gamma", timezone: RIYADH });
    const campaign = await campaignOf(client);
    const db = testDb();
    // Connected before the metrics pull asked for video.list: it publishes, but can't be read.
    const tok = await accountOf(client, {
      platform: "TIKTOK",
      handle: "gamma.tok",
      scopes: ["user.info.basic", "video.publish", "video.upload"],
      refreshExpiresAt: new Date(NOW.getTime() + 300 * DAY_MS),
      lastCheckedAt: ago(10 * MINUTE_MS),
    });
    const publishedAt = at("2027-03-20T15:00:00.000Z");
    const live = await postIn(campaign, {
      type: "TIKTOK",
      status: "LIVE",
      approvedAt: ago(5 * DAY_MS),
      rounds: ["APPROVED"],
      variants: [{ platform: "TIKTOK", job: "PUBLISHED", publishedAt }],
    });
    // Scored before a later read failed: nothing keeps it from SCORED, so nothing to flag.
    const scored = await postIn(campaign, {
      type: "TIKTOK",
      status: "SCORED",
      approvedAt: ago(5 * DAY_MS),
      rounds: ["APPROVED"],
      variants: [{ platform: "TIKTOK", job: "PUBLISHED", publishedAt, score: 1.1 }],
    });
    const reason =
      "TikTok refused the read: the account's token lacks video.list; reconnect the account and grant it";
    const variant = await db.postVariant.findFirstOrThrow({ where: { postId: live.id } });
    await db.publishJob.update({
      where: { variantId: variant.id },
      data: { socialAccountId: tok.id, dryRun: false },
    });
    await db.postVariant.update({
      where: { id: variant.id },
      data: { metricsError: reason, metricsErrorAt: ago(2 * HOUR_MS) },
    });
    await db.postVariant.updateMany({
      where: { postId: scored.id },
      data: { metricsError: reason, metricsErrorAt: ago(3 * HOUR_MS) },
    });

    const { items } = await get<AlertListResponse>(
      `/v1/dashboard/alerts?clientId=${client.id}`,
      await cookieFor("EDITOR"),
    );
    const accounts = `/clients/${client.id}?tab=accounts`;
    expect(items).toEqual([
      {
        id: `social-account:${tok.id}`,
        kind: "token_expiring",
        entityType: "SocialAccount",
        entityId: tok.id,
        message:
          "TikTok account gamma.tok: its token lacks video.list, so its posts' metrics can't be read or scored; reconnect it and grant it.",
        clientId: client.id,
        campaignId: null,
        postId: null,
        href: accounts,
        action: null,
        createdAt: ago(10 * MINUTE_MS).toISOString(),
      },
      {
        id: `metrics:${variant.id}`,
        kind: "failed",
        entityType: "PostVariant",
        entityId: variant.id,
        message: `Metrics for ${live.ref} on TikTok can't be read, so the post can't be scored: ${reason}.`,
        clientId: client.id,
        campaignId: campaign.id,
        postId: live.id,
        // The fix is the account's.
        href: accounts,
        action: null,
        createdAt: ago(2 * HOUR_MS).toISOString(),
      },
    ]);
  });

  it("follows a stalled task through the sweeper: stuck, then failed", async () => {
    const client = await createClient();
    const { posts, tasks } = await seedPipeline({ createdBy: admin, client, postCount: 1 });
    const write = tasks.find((task) => task.action === "write")!;
    const db = testDb();
    await db.agentTask.update({
      where: { id: write.id },
      data: { status: "RUNNING", startedAt: ago(20 * MINUTE_MS) },
    });
    const cookie = await cookieFor("MANAGER");
    const alertsNow = async () =>
      (await get<AlertListResponse>("/v1/dashboard/alerts", cookie)).items.map((item) => ({
        id: item.id,
        kind: item.kind,
        message: item.message,
      }));

    await sweep(t.deps);
    expect(await alertsNow()).toEqual([
      {
        id: `agent-task:${write.id}`,
        kind: "stuck",
        message: expect.stringContaining("stalled for more than 15 minutes") as string,
      },
    ]);

    // Its second chance stalls too: the sweeper stops it, and the alert says what happened.
    await obliterateQueues(t.deps);
    t.clock.set(new Date(NOW.getTime() + 40 * MINUTE_MS));
    await db.agentTask.update({
      where: { id: write.id },
      data: { status: "RUNNING", startedAt: new Date(NOW.getTime() + 5 * MINUTE_MS) },
    });
    await sweep(t.deps);
    expect(await db.post.findUniqueOrThrow({ where: { id: posts[0]!.id } })).toMatchObject({
      needsAttention: true,
    });
    expect(await alertsNow()).toEqual([
      {
        id: `agent-task:${write.id}`,
        kind: "failed",
        message: expect.stringContaining("was stuck for more than 15 minutes twice") as string,
      },
    ]);
    await obliterateQueues(t.deps);
  });

  it("keeps a failed Manager step open until the Manager answers, unnamed briefs included", async () => {
    const db = testDb();
    const alpha = await createClient({ name: "Alpha" });
    const briefing = (clientId: string | null) =>
      db.campaign.create({
        data: {
          clientId,
          name: "Spring brief",
          status: "BRIEFING",
          createdById: admin.id,
          thread: { create: {} },
        },
        include: { thread: true },
      });
    const failed = (campaign: Campaign, at: Date, kind: "escalated" | "failed" = "escalated") =>
      db.auditLog.create({
        data: {
          action: "manager.failed",
          entityType: "Campaign",
          entityId: campaign.id,
          data: { step: "intake", kind, reason: "API_ERROR", message: `${campaign.id} failed.` },
          createdAt: at,
        },
      });
    const asked = (campaign: Awaited<ReturnType<typeof briefing>>, at: Date) =>
      db.chatMessage.create({
        data: {
          threadId: campaign.thread!.id,
          role: "AGENT",
          agent: "MANAGER",
          kind: "CLARIFY",
          content: "Which dates?",
          payload: {},
          createdAt: at,
        },
      });

    const waiting = await briefing(alpha.id);
    await failed(waiting, ago(4 * HOUR_MS));
    // Its intake failed before the brief named a client: listed over every client.
    const unnamed = await briefing(null);
    await failed(unnamed, ago(3 * HOUR_MS));
    // The Manager asked its question after the failure: nothing left to look at.
    const answered = await briefing(alpha.id);
    await failed(answered, ago(5 * HOUR_MS));
    await asked(answered, ago(4.5 * HOUR_MS));
    // Answered once, then the next turn's job ran out of retries: the newer failure stands.
    const again = await briefing(alpha.id);
    await failed(again, ago(6 * HOUR_MS));
    await asked(again, ago(5.5 * HOUR_MS));
    await failed(again, ago(2 * HOUR_MS), "failed");
    // Archived, or past planning: nothing to raise.
    await failed(await campaignOf(alpha, { status: "ARCHIVED" }), ago(HOUR_MS));
    await failed(await campaignOf(alpha, { status: "PRODUCING" }), ago(HOUR_MS));

    const cookie = await cookieFor("EDITOR");
    const listed = async (query: string) =>
      (await get<AlertListResponse>(`/v1/dashboard/alerts${query}`, cookie)).items.map((item) => [
        item.id,
        item.kind,
        item.clientId,
        item.message,
        item.href,
      ]);
    const row = (campaign: Campaign, kind: string) => [
      `manager:${campaign.id}`,
      kind,
      campaign.clientId,
      `${campaign.id} failed.`,
      `/brief/${campaign.id}`,
    ];
    expect(await listed("")).toEqual([
      row(again, "failed"),
      row(unnamed, "escalated"),
      row(waiting, "escalated"),
    ]);
    expect(await listed(`?clientId=${alpha.id}`)).toEqual([
      row(again, "failed"),
      row(waiting, "escalated"),
    ]);
  });
});

/* ─── learnings ─────────────────────────────────────────────────────────────────────────────── */

describe("GET /v1/dashboard/learnings", () => {
  async function learning(
    client: Client,
    id: string,
    extra: {
      reportId?: string;
      applied?: { campaign: Campaign; at: Date };
      metric?: string;
      threshold?: number | null;
    } = {},
  ) {
    return testDb().learningLog.create({
      data: {
        id,
        clientId: client.id,
        reportId: extra.reportId ?? null,
        takeaway: `Takeaway ${id}`,
        recommendation: `Recommendation ${id}`,
        metric: extra.metric ?? "hook_sec",
        direction: "lower",
        threshold: extra.threshold === undefined ? 1.2 : extra.threshold,
        claimedLift: 3.1,
        computedLift: 2.87,
        confidence: "HIGH",
        evidencePostIds: ["post-a", "post-b"],
        appliesTo: { platforms: ["INSTAGRAM", "TIKTOK"], postTypes: ["REEL", "TIKTOK"] },
        applied: extra.applied !== undefined,
        appliedAt: extra.applied?.at ?? null,
        appliedInCampaignId: extra.applied?.campaign.id ?? null,
      },
    });
  }

  it("pages the feed newest first, with each learning's report week and applying campaign", async () => {
    const alpha = await createClient({ name: "Alpha" });
    const beta = await createClient({ name: "Beta" });
    const gone = await createClient({ name: "Gone", archivedAt: ago(DAY_MS) });
    const db = testDb();
    const report = (client: Client, weekOf: string) =>
      db.analystReport.create({
        data: {
          clientId: client.id,
          weekOf: at(`${weekOf}T00:00:00.000Z`),
          summary: "Summary",
          strategistBrief: "Brief",
          stats: {},
        },
      });
    const week1 = await report(alpha, "2027-03-01");
    const week2 = await report(alpha, "2027-03-08");
    const applying = await campaignOf(alpha, { name: "Iced line, week 2" });

    const first = await learning(alpha, "lrn-01", {
      reportId: week1.id,
      applied: { campaign: applying, at: ago(DAY_MS) },
    });
    await learning(beta, "lrn-02", { metric: "post_type", threshold: null });
    await learning(alpha, "lrn-03", { reportId: week1.id });
    await learning(gone, "lrn-04");
    await learning(alpha, "lrn-05", { reportId: week2.id });

    const cookie = await cookieFor("EDITOR");
    const all = await get<LearningListResponse>("/v1/dashboard/learnings", cookie);
    expect(all.items.map((item) => item.id)).toEqual(["lrn-05", "lrn-03", "lrn-02", "lrn-01"]);
    expect(all.nextCursor).toBeNull();
    expect(all.items[3]).toEqual({
      id: "lrn-01",
      clientId: alpha.id,
      reportId: week1.id,
      weekOf: "2027-03-01",
      takeaway: "Takeaway lrn-01",
      recommendation: "Recommendation lrn-01",
      metric: "hook_sec",
      direction: "lower",
      threshold: 1.2,
      claimedLift: 3.1,
      computedLift: 2.87,
      confidence: "HIGH",
      appliesTo: { platforms: ["INSTAGRAM", "TIKTOK"], postTypes: ["REEL", "TIKTOK"] },
      evidencePostIds: ["post-a", "post-b"],
      evidence: [],
      applied: true,
      appliedAt: ago(DAY_MS).toISOString(),
      appliedInCampaignId: applying.id,
      appliedInCampaign: { id: applying.id, name: "Iced line, week 2" },
      createdAt: first.createdAt.toISOString(),
    });
    expect(all.items[2]).toMatchObject({
      id: "lrn-02",
      reportId: null,
      weekOf: null,
      metric: "post_type",
      threshold: null,
      applied: false,
      appliedAt: null,
      appliedInCampaign: null,
    });
    expect(all.items[0]).toMatchObject({ weekOf: "2027-03-08", applied: false });

    const page1 = await get<LearningListResponse>("/v1/dashboard/learnings?limit=2", cookie);
    expect(page1.items.map((item) => item.id)).toEqual(["lrn-05", "lrn-03"]);
    expect(page1.nextCursor).toBe("lrn-03");
    const page2 = await get<LearningListResponse>(
      `/v1/dashboard/learnings?limit=2&cursor=${page1.nextCursor}`,
      cookie,
    );
    expect(page2.items.map((item) => item.id)).toEqual(["lrn-02", "lrn-01"]);
    expect(page2.nextCursor).toBeNull();

    const alphaOnly = await get<LearningListResponse>(
      `/v1/dashboard/learnings?clientId=${alpha.id}`,
      cookie,
    );
    expect(alphaOnly.items.map((item) => item.id)).toEqual(["lrn-05", "lrn-03", "lrn-01"]);
    const goneOnly = await get<LearningListResponse>(
      `/v1/dashboard/learnings?clientId=${gone.id}`,
      cookie,
    );
    expect(goneOnly).toEqual({ items: [], nextCursor: null });
  });

  it(`returns ${LEARNINGS_PAGE_DEFAULT} by default and refuses a limit outside 1–100`, async () => {
    const client = await createClient();
    for (let index = 0; index < LEARNINGS_PAGE_DEFAULT + 1; index++) {
      await learning(client, `lrn-${String(index).padStart(3, "0")}`);
    }
    const cookie = await cookieFor("EDITOR");
    const page = await get<LearningListResponse>("/v1/dashboard/learnings", cookie);
    expect(page.items).toHaveLength(LEARNINGS_PAGE_DEFAULT);
    expect(page.items[0]!.id).toBe(`lrn-${String(LEARNINGS_PAGE_DEFAULT).padStart(3, "0")}`);
    expect(page.nextCursor).toBe("lrn-001");

    for (const limit of ["0", "101", "many"]) {
      const response = await send("GET", `/v1/dashboard/learnings?limit=${limit}`, cookie);
      expect(response.statusCode, response.body).toBe(400);
    }
  });
});

/* ─── growth ────────────────────────────────────────────────────────────────────────────────── */

describe("GET /v1/dashboard/growth", () => {
  it("measures speed, first-pass approvals, hours saved and the weekly score series", async () => {
    const riyadh = await createClient({ name: "Riyadh Roasters", timezone: RIYADH });
    const london = await createClient({ name: "London Beans", timezone: "UTC" });
    const gone = await createClient({ name: "Gone", archivedAt: ago(DAY_MS) });

    // Riyadh, week of 1 March: fully live. Ready 48h after the brief, live 160.5h after it (the
    // last variant went out on Sunday 22:30 UTC, which is already Monday 8 March in Riyadh).
    const march = await campaignOf(riyadh, { briefAt: at("2027-03-01T06:00:00.000Z") });
    await postIn(march, {
      type: "REEL",
      status: "SCORED",
      approvedAt: at("2027-03-02T06:00:00.000Z"),
      liveAt: at("2027-03-03T06:00:00.000Z"),
      rounds: ["APPROVED"],
      variants: [
        {
          platform: "INSTAGRAM",
          job: "PUBLISHED",
          publishedAt: at("2027-03-03T06:00:00.000Z"),
          score: 1,
          engagementRate: 0.04,
          baselineRate: 0.04,
        },
        {
          platform: "FACEBOOK",
          job: "PUBLISHED",
          publishedAt: at("2027-03-03T06:00:00.000Z"),
          score: 0.8,
          engagementRate: 0.02,
          baselineRate: 0.025,
        },
      ],
    });
    await postIn(march, {
      type: "CAROUSEL",
      status: "LIVE",
      approvedAt: at("2027-03-03T06:00:00.000Z"),
      liveAt: at("2027-03-07T22:30:00.000Z"),
      rounds: ["CHANGES_REQUESTED", "APPROVED"],
      variants: [
        {
          platform: "INSTAGRAM",
          job: "PUBLISHED",
          publishedAt: at("2027-03-05T06:00:00.000Z"),
          score: 2,
          engagementRate: 0.08,
          baselineRate: 0.04,
        },
        {
          platform: "FACEBOOK",
          job: "PUBLISHED",
          publishedAt: at("2027-03-07T22:30:00.000Z"),
          score: 3,
          engagementRate: 0.075,
          baselineRate: 0.025,
        },
      ],
    });
    // Ready 12h after its brief (every variant slotted), not live yet; edited, so no first pass.
    const midMarch = await campaignOf(riyadh, { briefAt: at("2027-03-15T06:00:00.000Z") });
    await postIn(midMarch, {
      status: "SCHEDULED",
      approvedAt: at("2027-03-15T18:00:00.000Z"),
      humanEditCount: 1,
      rounds: ["APPROVED"],
      variants: [
        { platform: "INSTAGRAM", job: "SCHEDULED", scheduledFor: at("2027-03-26T16:00:00.000Z") },
        { platform: "FACEBOOK", job: "SCHEDULED", scheduledFor: at("2027-03-26T09:00:00.000Z") },
      ],
    });
    // Not ready: Facebook was never slotted (or its job was cancelled).
    const unslotted = await campaignOf(riyadh, { briefAt: at("2027-03-16T06:00:00.000Z") });
    await postIn(unslotted, {
      status: "APPROVED",
      approvedAt: at("2027-03-16T12:00:00.000Z"),
      rounds: ["APPROVED"],
      variants: [
        { platform: "INSTAGRAM", job: "SCHEDULED", scheduledFor: at("2027-03-27T16:00:00.000Z") },
        { platform: "FACEBOOK", job: "CANCELLED", scheduledFor: at("2027-03-27T09:00:00.000Z") },
      ],
    });
    // Not approved yet: in no median and not among the approved posts.
    const inReview = await campaignOf(riyadh, { briefAt: at("2027-03-17T06:00:00.000Z") });
    await postIn(inReview, { status: "PENDING_APPROVAL", rounds: ["PENDING"] });
    // History counts even once its campaign is archived: ready in 6h, live in 24h.
    const february = await campaignOf(riyadh, {
      status: "ARCHIVED",
      briefAt: at("2027-02-01T00:00:00.000Z"),
    });
    await postIn(february, {
      status: "LIVE",
      approvedAt: at("2027-02-01T06:00:00.000Z"),
      liveAt: at("2027-02-02T00:00:00.000Z"),
      rounds: ["APPROVED"],
      variants: [
        {
          platform: "INSTAGRAM",
          job: "PUBLISHED",
          publishedAt: at("2027-02-02T00:00:00.000Z"),
          score: 0.5,
          engagementRate: 0.02,
          baselineRate: 0.04,
        },
      ],
    });

    // London: ready in 24h and live in 48h, week of 8 March in UTC.
    const londonMarch = await campaignOf(london, { briefAt: at("2027-03-08T00:00:00.000Z") });
    await postIn(londonMarch, {
      status: "LIVE",
      approvedAt: at("2027-03-09T00:00:00.000Z"),
      liveAt: at("2027-03-10T00:00:00.000Z"),
      rounds: ["APPROVED"],
      variants: [
        {
          platform: "INSTAGRAM",
          job: "PUBLISHED",
          publishedAt: at("2027-03-10T00:00:00.000Z"),
          score: 1.5,
          engagementRate: 0.06,
          baselineRate: 0.04,
        },
      ],
    });
    // Published before the twelve weeks the series covers: in the medians, not in the series.
    const lastYear = await campaignOf(london, { briefAt: at("2026-11-30T00:00:00.000Z") });
    await postIn(lastYear, {
      status: "SCORED",
      approvedAt: at("2026-11-30T12:00:00.000Z"),
      liveAt: at("2026-12-01T00:00:00.000Z"),
      rounds: ["APPROVED"],
      variants: [
        {
          platform: "INSTAGRAM",
          job: "PUBLISHED",
          publishedAt: at("2026-12-01T00:00:00.000Z"),
          score: 5,
          engagementRate: 0.2,
          baselineRate: 0.04,
        },
      ],
    });
    // An archived client counts nowhere.
    await postIn(await campaignOf(gone, { briefAt: at("2027-03-01T00:00:00.000Z") }), {
      type: "REEL",
      status: "SCORED",
      approvedAt: at("2027-03-01T01:00:00.000Z"),
      liveAt: at("2027-03-02T00:00:00.000Z"),
      rounds: ["APPROVED"],
      variants: [
        {
          platform: "INSTAGRAM",
          job: "PUBLISHED",
          publishedAt: at("2027-03-02T00:00:00.000Z"),
          score: 9,
          engagementRate: 0.3,
          baselineRate: 0.04,
        },
      ],
    });

    const db = testDb();
    const baseline = (
      client: Client,
      platform: Platform,
      engagementRate: number,
      source: string,
      computedAt: Date,
    ) =>
      db.accountBaseline.create({
        data: { clientId: client.id, platform, engagementRate, source, computedAt, sampleSize: 30 },
      });
    await baseline(riyadh, "INSTAGRAM", 0.03, "platform_history", ago(3 * DAY_MS));
    await baseline(riyadh, "INSTAGRAM", 0.04, "platform_history", ago(DAY_MS));
    await baseline(riyadh, "FACEBOOK", 0.025, "default_benchmark", ago(DAY_MS));
    await baseline(london, "INSTAGRAM", 0.06, "enmo_history", ago(2 * HOUR_MS));
    await baseline(gone, "TIKTOK", 0.09, "platform_history", ago(HOUR_MS));

    const weeks = Array.from({ length: GROWTH_WEEKS }, (_, index) =>
      new Date(Date.parse("2027-03-22T00:00:00.000Z") - (GROWTH_WEEKS - 1 - index) * 7 * DAY_MS)
        .toISOString()
        .slice(0, 10),
    );
    const series = (points: Record<string, [number, number, number, number]>) =>
      weeks.map((weekOf) => {
        const point = points[weekOf];
        return point
          ? {
              weekOf,
              meanScore: expect.closeTo(point[0], 10) as number,
              meanEngagementRate: expect.closeTo(point[1], 10) as number,
              baseline: expect.closeTo(point[2], 10) as number,
              posts: point[3],
            }
          : { weekOf, meanScore: null, meanEngagementRate: null, baseline: null, posts: 0 };
      });

    const cookie = await cookieFor("EDITOR");
    const one = await get<GrowthDto>(`/v1/dashboard/growth?clientId=${riyadh.id}`, cookie);
    expect(one).toEqual({
      // Live: [160.5, 24]; ready: [48, 12, 6].
      briefToLiveMedianHours: 92.25,
      briefToReadyMedianHours: 12,
      campaignsLive: 2,
      campaignsReady: 3,
      // Approved: the reel, the carousel (round 2), the edited static, the unslotted one and
      // February's; the reel, the unslotted one and February's passed first time.
      approvalPassRate: 0.6,
      approvedPosts: 5,
      weeklyScores: series({
        "2027-02-01": [0.5, 0.02, 0.04, 1],
        "2027-03-01": [3.8 / 3, 0.14 / 3, 0.105 / 3, 2],
        "2027-03-08": [3, 0.075, 0.025, 1],
      }),
      baselines: [
        {
          platform: "INSTAGRAM",
          engagementRate: 0.04,
          source: "platform_history",
          computedAt: ago(DAY_MS).toISOString(),
        },
        {
          platform: "FACEBOOK",
          engagementRate: 0.025,
          source: "default_benchmark",
          computedAt: ago(DAY_MS).toISOString(),
        },
      ],
      hoursSaved: {
        // 180 - 10, 120 - 2 × 10 and 60 - 10 minutes.
        value: expect.closeTo(320 / 60, 10) as number,
        isEstimate: true,
        perType: [
          { type: "REEL", posts: 1, hours: expect.closeTo(170 / 60, 10) as number },
          { type: "CAROUSEL", posts: 1, hours: expect.closeTo(100 / 60, 10) as number },
          { type: "STATIC", posts: 1, hours: expect.closeTo(50 / 60, 10) as number },
        ],
      },
    });

    const all = await get<GrowthDto>("/v1/dashboard/growth", cookie);
    expect(all).toEqual({
      // Live: [160.5, 24, 48, 24]; ready: [48, 12, 6, 24, 12].
      briefToLiveMedianHours: 36,
      briefToReadyMedianHours: 12,
      campaignsLive: 4,
      campaignsReady: 5,
      approvalPassRate: 5 / 7,
      approvedPosts: 7,
      weeklyScores: series({
        "2027-02-01": [0.5, 0.02, 0.04, 1],
        "2027-03-01": [3.8 / 3, 0.14 / 3, 0.105 / 3, 2],
        // Riyadh's Sunday-night carousel variant and London's Wednesday static.
        "2027-03-08": [2.25, 0.0675, 0.0325, 2],
      }),
      baselines: [
        // Riyadh's and London's newest, labelled with the weaker source of the two.
        {
          platform: "INSTAGRAM",
          engagementRate: expect.closeTo(0.05, 10) as number,
          source: "enmo_history",
          computedAt: ago(2 * HOUR_MS).toISOString(),
        },
        {
          platform: "FACEBOOK",
          engagementRate: 0.025,
          source: "default_benchmark",
          computedAt: ago(DAY_MS).toISOString(),
        },
      ],
      hoursSaved: {
        value: expect.closeTo(420 / 60, 10) as number,
        isEstimate: true,
        perType: [
          { type: "REEL", posts: 1, hours: expect.closeTo(170 / 60, 10) as number },
          { type: "CAROUSEL", posts: 1, hours: expect.closeTo(100 / 60, 10) as number },
          { type: "STATIC", posts: 3, hours: expect.closeTo(150 / 60, 10) as number },
        ],
      },
    });
  });

  it("measures Brief→Ready to the last variant's slot, when a teammate placed it after approval", async () => {
    const client = await createClient({ timezone: RIYADH });
    const campaign = await campaignOf(client, { briefAt: at("2027-03-15T06:00:00.000Z") });
    await postIn(campaign, {
      status: "SCHEDULED",
      approvedAt: at("2027-03-15T12:00:00.000Z"),
      rounds: ["APPROVED"],
      variants: [
        // The Publisher slotted Instagram on approval; Facebook had no free slot left, and a
        // teammate put it on a day from the calendar two days later.
        {
          platform: "INSTAGRAM",
          job: "SCHEDULED",
          scheduledFor: at("2027-03-18T16:00:00.000Z"),
          slottedAt: at("2027-03-15T12:00:05.000Z"),
        },
        {
          platform: "FACEBOOK",
          job: "SCHEDULED",
          scheduledFor: at("2027-03-24T09:00:00.000Z"),
          slottedAt: at("2027-03-17T12:00:00.000Z"),
        },
      ],
    });
    // Slotted before slottedAt was kept: ready from its approval.
    const older = await campaignOf(client, { briefAt: at("2027-03-01T06:00:00.000Z") });
    await postIn(older, {
      status: "SCHEDULED",
      approvedAt: at("2027-03-01T10:00:00.000Z"),
      rounds: ["APPROVED"],
      variants: [
        { platform: "INSTAGRAM", job: "SCHEDULED", scheduledFor: at("2027-03-04T16:00:00.000Z") },
      ],
    });
    const growth = await get<GrowthDto>(
      `/v1/dashboard/growth?clientId=${client.id}`,
      await cookieFor("EDITOR"),
    );
    // Ready: [54, 4].
    expect(growth).toMatchObject({ campaignsReady: 2, briefToReadyMedianHours: 29 });
  });

  it("has nothing measured yet for a new client", async () => {
    const client = await createClient({ timezone: RIYADH });
    const growth = await get<GrowthDto>(
      `/v1/dashboard/growth?clientId=${client.id}`,
      await cookieFor("EDITOR"),
    );
    expect(growth).toEqual({
      briefToLiveMedianHours: null,
      briefToReadyMedianHours: null,
      campaignsLive: 0,
      campaignsReady: 0,
      approvalPassRate: null,
      approvedPosts: 0,
      weeklyScores: expect.any(Array) as unknown[],
      baselines: [],
      hoursSaved: { value: 0, isEstimate: true, perType: [] },
    });
    expect(growth.weeklyScores).toHaveLength(GROWTH_WEEKS);
    expect(growth.weeklyScores.at(-1)).toEqual({
      weekOf: "2027-03-22",
      meanScore: null,
      meanEngagementRate: null,
      baseline: null,
      posts: 0,
    });
  });
});

/* ─── access and the on-demand Analyst ──────────────────────────────────────────────────────── */

describe("dashboard access", () => {
  it("lets every role read the four dashboard endpoints", async () => {
    for (const role of ["ADMIN", "MANAGER", "EDITOR"] as const) {
      const cookie = await cookieFor(role);
      for (const path of ["pipeline", "alerts", "learnings", "growth"]) {
        const response = await send("GET", `/v1/dashboard/${path}`, cookie);
        expect(response.statusCode, `${role} ${path}: ${response.body}`).toBe(200);
      }
    }
    const anonymous = await send("GET", "/v1/dashboard/pipeline");
    expect(anonymous.statusCode).toBe(401);
  });
});

describe("POST /v1/clients/:id/analyze", () => {
  it("is for managers and admins", async () => {
    const client = await createClient();
    const response = await send(
      "POST",
      `/v1/clients/${client.id}/analyze`,
      await cookieFor("EDITOR"),
      {},
    );
    expect(response.statusCode, response.body).toBe(403);
    expect(response.json()).toMatchObject({
      error: { code: "FORBIDDEN", details: { capability: "analyst.run" } },
    });
    const missing = await send(
      "POST",
      "/v1/clients/no-such-client/analyze",
      await cookieFor("MANAGER"),
      {},
    );
    expect(missing.statusCode, missing.body).toBe(404);
  });

  it("answers 200 when there is nothing to analyse and 202 once the run is queued", async () => {
    const quiet = await createClient();
    const cookie = await cookieFor("MANAGER");
    const skipped = await send("POST", `/v1/clients/${quiet.id}/analyze`, cookie);
    expect(skipped.statusCode, skipped.body).toBe(200);
    expect(skipped.json<AnalyzeClientResponse>()).toEqual({
      clientId: quiet.id,
      // The week before the one NOW falls in.
      weekOf: "2027-03-15",
      status: "skipped",
      reportId: null,
      learningIds: [],
      reason: expect.any(String) as string,
    });

    const busy = await createClient();
    const campaign = await campaignOf(busy, { briefAt: at("2027-03-14T00:00:00.000Z") });
    for (let day = 0; day < 4; day++) {
      const publishedAt = at(`2027-03-${15 + day}T10:00:00.000Z`);
      await postIn(campaign, {
        status: "SCORED",
        approvedAt: at("2027-03-14T12:00:00.000Z"),
        liveAt: publishedAt,
        rounds: ["APPROVED"],
        variants: [
          {
            platform: "INSTAGRAM",
            job: "PUBLISHED",
            publishedAt,
            score: 1,
            engagementRate: 0.04,
            baselineRate: 0.04,
          },
        ],
      });
    }
    const queued = await send("POST", `/v1/clients/${busy.id}/analyze`, cookie, {
      weekOf: "2027-03-17",
    });
    expect(queued.statusCode, queued.body).toBe(202);
    expect(queued.json<AnalyzeClientResponse>()).toMatchObject({
      clientId: busy.id,
      weekOf: "2027-03-15",
      status: "queued",
    });
    await obliterateQueues(t.deps);
  });
});

/* ─── query counts ──────────────────────────────────────────────────────────────────────────── */

describe("query counts", () => {
  /** A client with something in every kanban column, alert source and growth tile. */
  async function seedClientWorld(index: number): Promise<void> {
    const client = await createClient({ name: `World ${index}`, timezone: RIYADH });
    const campaign = await campaignOf(client, { briefAt: at("2027-03-08T06:00:00.000Z") });
    const graph = await graphOf(campaign);
    const approvedAt = at("2027-03-09T06:00:00.000Z");
    const published = (publishedAt: Date, score: number): VariantSeed[] =>
      (["INSTAGRAM", "FACEBOOK"] as const).map((platform) => ({
        platform,
        job: "PUBLISHED",
        publishedAt,
        score,
        engagementRate: 0.04 * score,
        baselineRate: 0.04,
      }));
    await postIn(campaign, { status: "IDEA", copy: false });
    const drafting = await postIn(campaign, { status: "DRAFTING", needsAttention: true });
    await postIn(campaign, { status: "QA" });
    await postIn(campaign, { status: "PENDING_APPROVAL", rounds: ["PENDING"] });
    await postIn(campaign, {
      status: "SCHEDULED",
      approvedAt,
      rounds: ["APPROVED"],
      variants: [
        { platform: "INSTAGRAM", job: "SCHEDULED", scheduledFor: at("2027-03-26T16:00:00.000Z") },
      ],
    });
    await postIn(campaign, {
      type: "REEL",
      status: "LIVE",
      approvedAt,
      liveAt: at("2027-03-10T09:00:00.000Z"),
      rounds: ["APPROVED"],
      variants: published(at("2027-03-10T09:00:00.000Z"), 1.2),
    });
    await postIn(campaign, {
      status: "SCORED",
      approvedAt,
      liveAt: at("2027-03-11T09:00:00.000Z"),
      rounds: ["CHANGES_REQUESTED", "APPROVED"],
      variants: published(at("2027-03-11T09:00:00.000Z"), 0.9),
    });
    await postIn(campaign, {
      status: "FAILED",
      approvedAt,
      needsAttention: true,
      variants: [{ platform: "INSTAGRAM", job: "FAILED", lastError: "Instagram refused it" }],
    });
    await postIn(campaign, { status: "FAILED", needsAttention: true });
    await taskIn(graph, {
      agent: "COPYWRITER",
      action: "write",
      status: "ESCALATED",
      post: drafting,
      finishedAt: ago(HOUR_MS),
    });
    await taskIn(graph, { agent: "COPYWRITER", action: "write", status: "BLOCKED_BUDGET" });
    await accountOf(client, { platform: "INSTAGRAM", handle: `world${index}`, status: "EXPIRED" });
    const db = testDb();
    const unread = await postIn(campaign, {
      status: "LIVE",
      approvedAt,
      liveAt: at("2027-03-12T09:00:00.000Z"),
      rounds: ["APPROVED"],
      variants: [
        { platform: "INSTAGRAM", job: "PUBLISHED", publishedAt: at("2027-03-12T09:00:00.000Z") },
      ],
    });
    await db.postVariant.updateMany({
      where: { postId: unread.id },
      data: {
        metricsError: "Instagram no longer has the post; it may have been deleted there",
        metricsErrorAt: ago(HOUR_MS),
      },
    });
    await db.learningLog.create({
      data: {
        clientId: client.id,
        takeaway: "Fast hooks win",
        recommendation: "Land the hook by 1s",
        metric: "hook_sec",
        direction: "lower",
        threshold: 1.2,
        claimedLift: 3,
        computedLift: 2.9,
        confidence: "HIGH",
        appliesTo: { platforms: ["INSTAGRAM"], postTypes: ["REEL"] },
        applied: true,
        appliedAt: ago(HOUR_MS),
        appliedInCampaignId: campaign.id,
      },
    });
    await db.accountBaseline.create({
      data: {
        clientId: client.id,
        platform: "INSTAGRAM",
        engagementRate: 0.04,
        source: "platform_history",
        computedAt: ago(HOUR_MS),
      },
    });
    await db.analystFailure.create({
      data: {
        clientId: client.id,
        weekOf: new Date("2027-03-01T00:00:00.000Z"),
        kind: "escalated",
        reason: "The Analyst couldn't write a valid report for the week of 2027-03-01.",
        failedAt: ago(HOUR_MS),
      },
    });
    const brief = await campaignOf(client, { status: "BRIEFING", name: `Brief ${index}` });
    await db.auditLog.create({
      data: {
        action: "manager.failed",
        entityType: "Campaign",
        entityId: brief.id,
        data: { step: "intake", kind: "escalated", reason: "API_ERROR", message: "It failed." },
      },
    });
  }

  it("reads each endpoint in the same number of queries however much there is", async () => {
    let operations = 0;
    const counting = t.deps.prisma.$extends({
      query: {
        async $allOperations({ args, query }) {
          operations += 1;
          const result: unknown = await query(args);
          return result;
        },
      },
    });
    const deps: Deps = { ...t.deps, prisma: counting as unknown as Deps["prisma"] };
    const user = toServiceUser(admin, null);
    const reads = [
      () => getPipeline(deps, user, {}),
      () => listAlerts(deps, user, {}),
      () => listLearnings(deps, user, { limit: LEARNINGS_PAGE_DEFAULT }),
      () => getGrowth(deps, user, {}),
    ];
    const queriesPerRead = async () => {
      const counts: number[] = [];
      for (const read of reads) {
        operations = 0;
        await read();
        counts.push(operations);
      }
      return counts;
    };

    await seedClientWorld(1);
    const one = await queriesPerRead();
    for (let index = 2; index <= 5; index++) await seedClientWorld(index);
    expect(await queriesPerRead()).toEqual(one);
    // pipeline: GROUP BY status, FAILED placements, attention count, 7 columns' ids, the cards;
    // alerts: tasks, briefing and planning campaigns (and, if any, their Manager failures), jobs,
    // held posts, blocked tasks, today's usage, accounts, posts, unread metrics, failed weekly
    // analyses, live variants with a 24-hour capture (and, if any, their baselines); learnings:
    // one page and its evidence posts; growth: clients, campaigns, approved posts, scored
    // variants, newest baselines.
    expect(one).toEqual([11, 12, 2, 5]);
  });
});
