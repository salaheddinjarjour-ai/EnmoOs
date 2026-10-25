import type { CampaignDto, ChatMessageDto, ProgressEntry } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { teamHeadline, teamSteps, type TeamStep } from "./team-model";

const AT = "2027-02-01T10:00:00.000Z";

type Campaign = Pick<CampaignDto, "status" | "latestGraph">;

function base(id: string, role: ChatMessageDto["role"]) {
  return {
    id,
    threadId: "t1",
    role,
    agent: role === "AGENT" ? ("MANAGER" as const) : null,
    author: role === "USER" ? { id: "u1", name: "Sara" } : null,
    content: id,
    createdAt: AT,
    updatedAt: AT,
  };
}

const user = (id: string): ChatMessageDto => ({ ...base(id, "USER"), kind: "TEXT", payload: null });
const plan = (id: string): ChatMessageDto => ({
  ...base(id, "AGENT"),
  kind: "PLAN",
  payload: { graphId: "g1", version: 2 },
});

function entry(agent: ProgressEntry["agent"], counts: Partial<ProgressEntry>): ProgressEntry {
  return { agent, done: 0, total: 4, running: 0, waiting: 0, escalated: 0, blocked: 0, ...counts };
}

const progress = (...aggregate: ProgressEntry[]): ChatMessageDto => ({
  ...base("progress", "AGENT"),
  kind: "PROGRESS",
  payload: { graphId: "g1", line: "", aggregate },
});

const states = (steps: readonly TeamStep[]) =>
  Object.fromEntries(steps.map((step) => [step.id, step.state]));

describe("teamSteps", () => {
  it("has the Manager reading a fresh brief, everything else ahead", () => {
    const steps = teamSteps({ status: "BRIEFING", latestGraph: null }, [user("m1")], 0);
    expect(states(steps)).toEqual({
      brief: "active",
      plan: "upcoming",
      create: "upcoming",
      approve: "upcoming",
      publish: "upcoming",
      learn: "upcoming",
    });
    expect(steps[0]).toMatchObject({
      busy: ["MANAGER"],
      note: "The Manager is reading your brief",
    });
    expect(teamHeadline(steps)).toBe("The Manager is reading your brief");
  });

  it("hands a proposed plan to you", () => {
    const campaign: Campaign = {
      status: "PLANNING",
      latestGraph: { id: "g1", version: 2, status: "PROPOSED" },
    };
    const steps = teamSteps(campaign, [user("m1"), plan("m2")], 0);
    expect(states(steps)).toMatchObject({ brief: "done", plan: "you", create: "upcoming" });
    expect(teamHeadline(steps)).toBe("Plan v2 is waiting for your approval");
  });

  it("names who is working while the posts are made", () => {
    const campaign: Campaign = {
      status: "PRODUCING",
      latestGraph: { id: "g1", version: 2, status: "APPROVED" },
    };
    const steps = teamSteps(
      campaign,
      [
        plan("m1"),
        progress(
          entry("COPYWRITER", { done: 4 }),
          entry("VISUAL_DIRECTOR", { done: 1, running: 1, waiting: 2 }),
          entry("ADAPTER", { done: 0 }),
        ),
      ],
      0,
    );
    expect(states(steps)).toMatchObject({ plan: "done", create: "active", approve: "upcoming" });
    expect(steps[2]).toMatchObject({
      busy: ["VISUAL_DIRECTOR"],
      note: "Visual Director rendering",
    });
  });

  it("puts approvals and escalations on you, ahead of what is running", () => {
    const campaign: Campaign = {
      status: "PRODUCING",
      latestGraph: { id: "g1", version: 1, status: "APPROVED" },
    };
    const steps = teamSteps(
      campaign,
      [progress(entry("COPYWRITER", { done: 3, escalated: 1 }), entry("ADAPTER", { running: 1 }))],
      3,
    );
    expect(states(steps)).toMatchObject({ create: "you", approve: "you" });
    expect(teamHeadline(steps)).toBe("An agent needs your input");
    expect(steps[3]?.note).toBe("3 posts are waiting for you");
  });

  it("moves to publishing once every post is made and approved, before the campaign reads live", () => {
    const campaign: Campaign = {
      status: "PRODUCING",
      latestGraph: { id: "g1", version: 1, status: "APPROVED" },
    };
    const made = [
      progress(entry("COPYWRITER", { done: 4 }), entry("VISUAL_DIRECTOR", { done: 4 })),
    ];
    const steps = teamSteps(campaign, made, 0);
    expect(states(steps)).toMatchObject({ create: "done", approve: "done", publish: "active" });
    expect(teamHeadline(steps)).toBe("Approved posts go out in their slots");
    // While a post still waits on you, publishing hasn't taken over.
    expect(states(teamSteps(campaign, made, 1))).toMatchObject({
      approve: "you",
      publish: "upcoming",
    });
  });

  it("shows a live campaign publishing, and a finished one done", () => {
    const graph = { id: "g1", version: 1, status: "COMPLETED" as const };
    const done = [progress(entry("COPYWRITER", { done: 4 }), entry("PUBLISHER", { done: 4 }))];
    expect(states(teamSteps({ status: "ACTIVE", latestGraph: graph }, done, 0))).toMatchObject({
      create: "done",
      approve: "done",
      publish: "active",
      learn: "upcoming",
    });
    const finished = teamSteps({ status: "COMPLETED", latestGraph: graph }, done, 0);
    expect(finished.every((step) => step.state === "done")).toBe(true);
    expect(teamHeadline(finished)).toBe("All done");
  });
});
