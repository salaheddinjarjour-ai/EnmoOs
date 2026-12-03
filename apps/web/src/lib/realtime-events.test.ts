import type { AssetStatus, ChatMessageDto, PostDto, RealtimeEvent } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { PHASE2_ROOT, queryKeys } from "../hooks/query-keys";
import { effectsOf, patchPost, queryKeyId, upsertMessage } from "./realtime-events";

const AT = "2027-02-01T10:00:00.000Z";

function text(id: string, createdAt = AT, content = id): ChatMessageDto {
  return {
    id,
    threadId: "t1",
    role: "AGENT",
    agent: "MANAGER",
    author: null,
    content,
    createdAt,
    updatedAt: createdAt,
    kind: "TEXT",
    payload: null,
  };
}

function post(overrides: Partial<PostDto> = {}): PostDto {
  return {
    id: "post1",
    campaignId: "c1",
    clientId: "cl1",
    ref: "p1",
    type: "REEL",
    platforms: ["INSTAGRAM"],
    status: "PENDING_APPROVAL",
    column: "APPROVAL",
    pill: "PENDING_APPROVAL",
    approved: false,
    failed: false,
    targetDate: "2027-03-01",
    pillar: null,
    angle: "Iced line",
    hook: null,
    copy: null,
    currentAssets: [],
    placeholderVisuals: false,
    humanEditCount: 0,
    editable: false,
    revision: 0,
    needsAttention: false,
    attentionReason: null,
    qaNotes: null,
    approvedAt: null,
    liveAt: null,
    publishing: [],
    variants: [],
    currentApproval: null,
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

const invalidated = (event: RealtimeEvent) =>
  effectsOf(event)
    .filter((effect) => effect.kind === "invalidate")
    .map((effect) => queryKeyId(effect.queryKey));

describe("effectsOf", () => {
  it("upserts thread messages and refreshes the campaign when the conversation moves on", () => {
    const message = text("m1");
    const effects = effectsOf({ type: "message.created", payload: { threadId: "t1", message } });
    expect(effects[0]).toEqual({ kind: "upsertMessage", threadId: "t1", message });
    expect(invalidated({ type: "message.created", payload: { threadId: "t1", message } })).toEqual([
      queryKeyId(queryKeys.campaigns.all),
      queryKeyId(queryKeys.conversations.lists()),
    ]);
  });

  it("lists a quick conversation's picture in EnmoLab and moves the conversation up", () => {
    const picture: ChatMessageDto = {
      ...text("m4"),
      kind: "IMAGE",
      payload: {
        requestId: "r1",
        state: "ready",
        assetId: "a1",
        version: 1,
        url: "https://files.example/a1.png",
        aspectRatio: "1:1",
        standIn: true,
        change: false,
        error: null,
        understood: null,
      },
    };
    const event: RealtimeEvent = {
      type: "message.updated",
      payload: { threadId: "t1", message: picture },
    };
    expect(effectsOf(event)[0]).toEqual({
      kind: "upsertMessage",
      threadId: "t1",
      message: picture,
    });
    expect(invalidated(event)).toEqual([
      queryKeyId(queryKeys.assets.lists()),
      queryKeyId(queryKeys.conversations.lists()),
    ]);
  });

  it("only refreshes the list of conversations for a question, a move or an answer", () => {
    const kinds: ChatMessageDto[] = [
      {
        ...text("m5"),
        kind: "INTENT",
        payload: { messageId: "m0", options: ["image", "campaign", "question"], chosen: null },
      },
      { ...text("m6"), kind: "MOVED", payload: { threadId: "t2", campaignId: "c2", name: "Eid" } },
      { ...text("m7"), kind: "ANSWER", payload: { basis: ["brand_voice"], questionId: "m0" } },
    ];
    for (const message of kinds) {
      expect(
        invalidated({ type: "message.created", payload: { threadId: "t1", message } }),
      ).toEqual([queryKeyId(queryKeys.conversations.lists())]);
    }
  });

  it("refreshes the open alerts when the Manager answers, which closes a failed step's alert", () => {
    const answers: ChatMessageDto[] = [
      {
        ...text("m4"),
        kind: "CLARIFY",
        payload: { question: "Which dates?", missing: ["window"], draft: {} as never },
      },
      {
        ...text("m5"),
        kind: "BRIEF",
        payload: { brief: {} as never, confirmation: "Locked." },
      },
      { ...text("m6"), kind: "PLAN", payload: { graphId: "g1", version: 1 } },
    ];
    for (const message of answers) {
      expect(
        invalidated({ type: "message.created", payload: { threadId: "t1", message } }),
      ).toContain(queryKeyId(queryKeys.dashboard.alertLists()));
    }
    // The Manager's own failure notice arrives with its `alert`, which refetches them already.
    expect(
      invalidated({ type: "message.created", payload: { threadId: "t1", message: text("m7") } }),
    ).not.toContain(queryKeyId(queryKeys.dashboard.alertLists()));
  });

  it("leaves the campaign alone on progress upserts, which fire per task transition", () => {
    const progress: ChatMessageDto = {
      ...text("m2"),
      kind: "PROGRESS",
      payload: { graphId: "g1", aggregate: [], line: "" },
    };
    const event: RealtimeEvent = {
      type: "message.updated",
      payload: { threadId: "t1", message: progress },
    };
    expect(effectsOf(event)).toHaveLength(1);
  });

  it("refreshes posts and approvals when posts land in approval", () => {
    const card: ChatMessageDto = { ...text("m3"), kind: "POST_CARD", payload: { postIds: ["a"] } };
    expect(
      invalidated({ type: "message.created", payload: { threadId: "t1", message: card } }),
    ).toEqual(
      expect.arrayContaining([
        queryKeyId(queryKeys.posts.all),
        queryKeyId(queryKeys.approvals.all),
      ]),
    );
  });

  it("patches a post in place, then refetches it for the rest of the DTO", () => {
    const payload = {
      postId: "post1",
      campaignId: "c1",
      clientId: "cl1",
      status: "APPROVED" as const,
      column: "SCHEDULED" as const,
      pill: "SCHEDULED" as const,
      needsAttention: false,
    };
    expect(effectsOf({ type: "post.updated", payload })).toEqual([
      { kind: "patchPost", post: payload },
      { kind: "invalidate", queryKey: queryKeys.posts.all },
      { kind: "invalidate", queryKey: queryKeys.calendar.all },
      { kind: "invalidate", queryKey: queryKeys.dashboard.pipelines() },
      { kind: "invalidate", queryKey: queryKeys.dashboard.growths() },
      // The Strategist's applied learnings arrive with its post updates.
      { kind: "invalidate", queryKey: queryKeys.dashboard.learningLists() },
      { kind: "invalidate", queryKey: queryKeys.dashboard.alertLists() },
      // The campaign's record lists the post's approval rounds.
      { kind: "invalidate", queryKey: queryKeys.campaigns.record("c1") },
    ]);
  });

  it("drops a resolved alert's live row and refreshes the open list", () => {
    const resolved = { entityType: "PostVariant", entityId: "v1", clientId: "cl1" };
    expect(effectsOf({ type: "alert.resolved", payload: resolved })).toEqual([
      { kind: "resolveAlert", alert: resolved },
      { kind: "invalidate", queryKey: queryKeys.dashboard.alertLists() },
    ]);
  });

  it("refreshes only the score series when scores move", () => {
    expect(
      effectsOf({ type: "scores.updated", payload: { clientId: "cl1", variants: 40 } }),
    ).toEqual([{ kind: "invalidate", queryKey: queryKeys.dashboard.growths() }]);
  });

  it("stores budget snapshots, raises alerts and resyncs", () => {
    const budget = {
      day: "2027-02-01",
      used: 10,
      cap: 100,
      remaining: 90,
      blockedTasks: 0,
      resetsAt: "2027-02-02T00:00:00.000Z",
    };
    expect(effectsOf({ type: "budget.updated", payload: budget })).toEqual([
      { kind: "setBudget", budget },
    ]);
    expect(effectsOf({ type: "resync", payload: { reason: "too many" } })).toEqual([
      { kind: "resync" },
    ]);
    const alert = {
      kind: "budget" as const,
      entityType: "Campaign",
      entityId: "c1",
      message: "Spent",
      clientId: null,
      campaignId: "c1",
    };
    const effects = effectsOf({ type: "alert", payload: alert });
    expect(effects[0]).toEqual({ kind: "alert", alert });
    expect(effects).toContainEqual({ kind: "invalidate", queryKey: queryKeys.budget });
  });

  it("refreshes the campaign's tasks, stored attempts and record on agent status", () => {
    expect(
      invalidated({
        type: "agent.status",
        payload: {
          campaignId: "c1",
          taskId: "k1",
          agent: "COPYWRITER",
          postRef: "p1",
          state: "running",
          line: "Copywriter writing 0/1…",
        },
      }),
    ).toEqual([
      queryKeyId(queryKeys.campaigns.tasks("c1")),
      queryKeyId(queryKeys.agentActivity.runs("c1")),
      queryKeyId(queryKeys.campaigns.record("c1")),
    ]);
  });

  it("folds agent.stream frames into the live attempts, and refreshes the stored ones on end", () => {
    const frame = {
      campaignId: "c1",
      taskId: "k1",
      agent: "COPYWRITER" as const,
      action: "write",
      postRef: "p1",
      streamId: "st_1",
      attempt: 1,
      seq: 3,
      phase: "delta" as const,
      thinking: "The hook ",
      text: "{",
      outcome: null,
    };
    expect(effectsOf({ type: "agent.stream", payload: frame })).toEqual([
      { kind: "agentStream", frame },
    ]);
    const end = { ...frame, phase: "end" as const, outcome: "OK" as const };
    expect(effectsOf({ type: "agent.stream", payload: end })).toEqual([
      { kind: "agentStream", frame: end },
      { kind: "invalidate", queryKey: queryKeys.agentActivity.runs("c1") },
    ]);
  });

  it("refreshes post cards, the Vault, the calendar and the campaign's record when a take changes", () => {
    const take = (status: AssetStatus, isCurrent: boolean) =>
      invalidated({
        type: "asset.updated",
        payload: {
          assetId: "a1",
          clientId: "cl1",
          campaignId: "c1",
          postId: "post1",
          status,
          version: 2,
          isCurrent,
        },
      });
    const takeViews = [
      queryKeyId(queryKeys.posts.all),
      queryKeyId(queryKeys.assets.all),
      queryKeyId(queryKeys.calendar.all),
      queryKeyId(queryKeys.design.all),
      queryKeyId(queryKeys.campaigns.record("c1")),
    ];
    // A render moving on leaves the Lab's take counts as they were, so the client list stays.
    expect(take("RENDERING", true)).toEqual(takeViews);
    expect(take("READY", true)).toEqual(takeViews);
    // A new take, or one that stopped being current, changes them.
    const counted = [...takeViews, queryKeyId(queryKeys.clients.lists())];
    expect(take("QUEUED", true)).toEqual(counted);
    expect(take("READY", false)).toEqual(counted);
  });

  it("refreshes post cards and the calendar when a publish job changes", () => {
    expect(
      invalidated({
        type: "publish.updated",
        payload: {
          jobId: "j1",
          variantId: "v1",
          postId: "post1",
          platform: "INSTAGRAM",
          status: "SCHEDULED",
          scheduledFor: "2027-02-10T09:00:00.000Z",
          liveUrl: null,
        },
      }),
    ).toEqual([
      queryKeyId(queryKeys.posts.all),
      queryKeyId(queryKeys.calendar.all),
      queryKeyId(queryKeys.dashboard.alertLists()),
      queryKeyId(PHASE2_ROOT.scheduleProposal),
    ]);
  });

  it("refreshes the learnings feed and the growth tiles when the Analyst learns something", () => {
    expect(
      invalidated({
        type: "learning.created",
        payload: { learningId: "l1", clientId: "cl1", takeaway: "Hooks under 1.2s scored 3×." },
      }),
    ).toEqual([
      queryKeyId(queryKeys.dashboard.learningLists()),
      queryKeyId(queryKeys.dashboard.growths()),
    ]);
  });
});

describe("a campaign's record (agent results and activity)", () => {
  /** Whether invalidating `event`'s keys refetches `queryKey`: a key refreshes all under it. */
  const refreshes = (event: RealtimeEvent, queryKey: readonly unknown[]) =>
    effectsOf(event).some(
      (effect) =>
        effect.kind === "invalidate" &&
        effect.queryKey.length <= queryKey.length &&
        effect.queryKey.every((part, index) => part === queryKey[index]),
    );
  const both = (event: RealtimeEvent, campaignId = "c1") =>
    refreshes(event, queryKeys.campaigns.results(campaignId)) &&
    refreshes(event, queryKeys.campaigns.activity(campaignId));

  const round = { requestId: "r1", postId: "post1", campaignId: "c1", clientId: "cl1", round: 1 };
  const take = {
    assetId: "a1",
    clientId: "cl1",
    campaignId: "c1" as string | null,
    postId: "post1" as string | null,
    status: "READY" as const,
    version: 1,
    isCurrent: true,
  };

  it("keeps both reads under one root, inside the campaign's own", () => {
    const root = queryKeys.campaigns.record("c1");
    for (const key of [queryKeys.campaigns.results("c1"), queryKeys.campaigns.activity("c1")]) {
      expect(key.slice(0, root.length)).toEqual([...root]);
    }
    expect(root.slice(0, 3)).toEqual([...queryKeys.campaigns.detail("c1")]);
    expect(queryKeys.campaigns.results("c1")).not.toEqual(queryKeys.campaigns.activity("c1"));
  });

  it("is refreshed by a task moving, a post moving, a render and an approval", () => {
    const moving: RealtimeEvent[] = [
      {
        type: "agent.status",
        payload: {
          campaignId: "c1",
          taskId: "k1",
          agent: "COPYWRITER",
          postRef: "p1",
          state: "done",
          line: "Copywriter ✓ 1/1",
        },
      },
      {
        type: "post.updated",
        payload: {
          postId: "post1",
          campaignId: "c1",
          clientId: "cl1",
          status: "PENDING_APPROVAL",
          column: "APPROVAL",
          pill: "PENDING_APPROVAL",
          needsAttention: false,
        },
      },
      { type: "asset.updated", payload: take },
      { type: "approval.created", payload: round },
      { type: "approval.resolved", payload: { ...round, status: "APPROVED" } },
    ];
    for (const event of moving) {
      expect(both(event), event.type).toBe(true);
      // Only that campaign's record: another campaign's is left alone.
      expect(both(event, "c2"), event.type).toBe(false);
    }
  });

  it("is refreshed by a plan and by the conversation moving on", () => {
    expect(
      both({
        type: "plan.proposed",
        payload: { campaignId: "c1", threadId: "t1", graphId: "g1", version: 1 },
      }),
    ).toBe(true);
    const plan: ChatMessageDto = {
      ...text("m8"),
      kind: "PLAN",
      payload: { graphId: "g1", version: 1 },
    };
    const card: ChatMessageDto = { ...text("m9"), kind: "POST_CARD", payload: { postIds: ["a"] } };
    for (const message of [text("m7"), plan, card]) {
      expect(both({ type: "message.created", payload: { threadId: "t1", message } })).toBe(true);
    }
  });

  it("is left alone by what says nothing about a campaign's work", () => {
    // A picture made in a conversation belongs to no campaign.
    expect(
      effectsOf({ type: "asset.updated", payload: { ...take, campaignId: null, postId: null } }),
    ).toEqual([
      { kind: "invalidate", queryKey: queryKeys.posts.all },
      { kind: "invalidate", queryKey: queryKeys.assets.all },
      { kind: "invalidate", queryKey: queryKeys.calendar.all },
      { kind: "invalidate", queryKey: queryKeys.design.all },
    ]);
    const progress: ChatMessageDto = {
      ...text("m2"),
      kind: "PROGRESS",
      payload: { graphId: "g1", aggregate: [], line: "" },
    };
    // The progress line fires on every task transition; the task's own event does the refresh.
    expect(both({ type: "message.updated", payload: { threadId: "t1", message: progress } })).toBe(
      false,
    );
    expect(both({ type: "scores.updated", payload: { clientId: "cl1", variants: 4 } })).toBe(false);
    expect(
      both({
        type: "budget.updated",
        payload: {
          day: "2027-02-01",
          used: 10,
          cap: 100,
          remaining: 90,
          blockedTasks: 0,
          resetsAt: "2027-02-02T00:00:00.000Z",
        },
      }),
    ).toBe(false);
  });
});

describe("upsertMessage", () => {
  it("keeps the thread in server order (createdAt, then id)", () => {
    const list = [text("b", "2027-02-01T10:00:01.000Z"), text("d", "2027-02-01T10:00:03.000Z")];
    const merged = upsertMessage(list, text("c", "2027-02-01T10:00:01.000Z"));
    expect(merged.map((message) => message.id)).toEqual(["b", "c", "d"]);
    expect(upsertMessage(merged, text("a", AT)).map((message) => message.id)).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
  });

  it("replaces a message by id, but never with an older copy", () => {
    const original = { ...text("m", AT, "Copywriter 1/2"), updatedAt: "2027-02-01T10:00:05.000Z" };
    const newer = { ...original, content: "Copywriter 2/2", updatedAt: "2027-02-01T10:00:09.000Z" };
    const older = { ...original, content: "Copywriter 0/2", updatedAt: AT };
    expect(upsertMessage([original], newer)[0]?.content).toBe("Copywriter 2/2");
    expect(upsertMessage([original], older)[0]?.content).toBe("Copywriter 1/2");
  });
});

describe("patchPost", () => {
  it("moves the card and derives approval from the new status", () => {
    const patched = patchPost(post(), {
      postId: "post1",
      campaignId: "c1",
      clientId: "cl1",
      status: "APPROVED",
      column: "SCHEDULED",
      pill: "SCHEDULED",
      needsAttention: false,
    });
    expect(patched).toMatchObject({ status: "APPROVED", column: "SCHEDULED", approved: true });
  });

  it("marks a failure without claiming approval, and ignores other posts", () => {
    const update = {
      postId: "post1",
      campaignId: "c1",
      clientId: "cl1",
      status: "FAILED" as const,
      column: "APPROVAL" as const,
      pill: "PENDING_APPROVAL" as const,
      needsAttention: true,
    };
    expect(patchPost(post(), update)).toMatchObject({
      failed: true,
      approved: false,
      needsAttention: true,
    });
    const other = post({ id: "post2" });
    expect(patchPost(other, update)).toBe(other);
  });

  it("hides Edit as soon as the post leaves approval, but leaves granting it to the refetch", () => {
    const update = (status: PostDto["status"]) => ({
      postId: "post1",
      campaignId: "c1",
      clientId: "cl1",
      status,
      column: "DRAFT" as const,
      pill: "PLANNING" as const,
      needsAttention: false,
    });
    const editable = post({ editable: true });
    expect(patchPost(editable, update("CHANGES_REQUESTED")).editable).toBe(false);
    expect(patchPost(editable, update("APPROVED")).editable).toBe(true);
    expect(patchPost(post({ editable: false }), update("PENDING_APPROVAL")).editable).toBe(false);
  });
});

describe("entity.updated (Phase 2)", () => {
  const event = (entity: string) =>
    ({
      id: "9",
      channel: "global",
      type: "entity.updated",
      payload: { entity, id: "x1", clientId: "cl1", campaignId: null },
    }) as unknown as Parameters<typeof effectsOf>[0];

  it("refetches every query under the entity's root", () => {
    expect(effectsOf(event("report"))).toEqual([{ kind: "invalidate", queryKey: ["reports"] }]);
  });

  it("also refreshes the posts a client answered about, and a client whose profile changed", () => {
    expect(effectsOf(event("clientReview")).map((effect) => effect.kind)).toEqual([
      "invalidate",
      "invalidate",
      "invalidate",
    ]);
    expect(effectsOf(event("clientProfile"))).toContainEqual({
      kind: "invalidate",
      queryKey: ["clients"],
    });
  });

  it("refreshes the client list with the shelf, since the Lab counts its uploads", () => {
    expect(effectsOf(event("upload"))).toEqual([
      { kind: "invalidate", queryKey: ["uploads"] },
      { kind: "invalidate", queryKey: queryKeys.clients.lists() },
    ]);
  });
});
