import { VERBATIM_TEXT_MAX_LENGTH } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { owedManagerJob } from "./lost-replies";

/* Which Manager job a chat's last message is still owed (audit C1). */

const briefing = { id: "c1", status: "BRIEFING", briefLockedAt: null, graphs: [] };
const planning = {
  id: "c1",
  status: "PLANNING",
  briefLockedAt: new Date("2026-11-15T08:00:00Z"),
  graphs: [],
};
const graph = (version: number, status: string) => ({ id: `g${version}`, version, status });
const said = (role: string, kind = "TEXT", content = "Three posts for the iced line") => ({
  id: "m1",
  role,
  kind,
  content,
});

describe("owedManagerJob", () => {
  it("owes an intake to a team turn while the brief is open", () => {
    expect(owedManagerJob(briefing, said("USER"))).toEqual({
      action: "intake",
      data: { campaignId: "c1", messageId: "m1" },
      // The id the API queued its job under: where proof that it was lost is looked for.
      originalJobId: "intake-c1-m1",
    });
  });

  it("owes nothing when the chat ends on the Manager's own words", () => {
    // Its question waits for the team; its note that it could not finish already said so.
    expect(owedManagerJob(briefing, said("AGENT", "CLARIFY"))).toBeNull();
    expect(owedManagerJob(briefing, said("AGENT", "TEXT"))).toBeNull();
    expect(owedManagerJob(planning, said("AGENT", "PLAN"))).toBeNull();
    expect(owedManagerJob(planning, said("AGENT", "TEXT"))).toBeNull();
  });

  it("owes the first plan to a brief that was locked with nothing after it", () => {
    expect(owedManagerJob(planning, said("AGENT", "BRIEF"))).toEqual({
      action: "plan",
      data: { campaignId: "c1", version: 1, changeRequest: null, previousGraphId: null },
      onlyIfChangeRequest: false,
      originalJobId: "plan-c1-v1",
    });
  });

  it("does not draft a first plan twice", () => {
    const drafted = { ...planning, graphs: [graph(1, "PROPOSED")] };
    expect(owedManagerJob(drafted, said("AGENT", "BRIEF"))).toBeNull();
  });

  it("owes the next plan to a message when no plan is on the table", () => {
    // The last attempt produced none: the API queues a re-plan for whatever is said next.
    const failed = { ...planning, graphs: [graph(1, "REJECTED")] };
    expect(owedManagerJob(failed, said("USER", "TEXT", "Make it two posts"))).toEqual({
      action: "plan",
      data: {
        campaignId: "c1",
        version: 2,
        changeRequest: "Make it two posts",
        previousGraphId: "g1",
      },
      onlyIfChangeRequest: false,
      originalJobId: "plan-c1-v2-m1",
    });
    expect(owedManagerJob(planning, said("USER"))).toMatchObject({
      action: "plan",
      data: { version: 1, previousGraphId: null },
      onlyIfChangeRequest: false,
    });
  });

  it("treats a message as conversation while a plan is on the table, unless it was sent as a change", () => {
    // "Looks good to me" under a proposed plan queues nothing; a change sent to that plan leaves
    // its own record. The sweep asks for that record before it owes such a message a plan.
    const proposed = { ...planning, graphs: [graph(1, "PROPOSED")] };
    expect(owedManagerJob(proposed, said("USER", "TEXT", "Looks good to me"))).toMatchObject({
      action: "plan",
      data: { version: 2, changeRequest: "Looks good to me", previousGraphId: "g1" },
      onlyIfChangeRequest: true,
    });
    const approved = { ...planning, graphs: [graph(2, "APPROVED"), graph(1, "SUPERSEDED")] };
    expect(owedManagerJob(approved, said("USER"))).toMatchObject({
      onlyIfChangeRequest: true,
    });
  });

  it("owes nothing for a message too long to be a change request", () => {
    const long = "x".repeat(VERBATIM_TEXT_MAX_LENGTH + 1);
    expect(owedManagerJob(planning, said("USER", "TEXT", long))).toBeNull();
  });

  it("owes nothing once the campaign is in production or archived", () => {
    expect(owedManagerJob({ ...planning, status: "PRODUCING" }, said("USER"))).toBeNull();
    expect(owedManagerJob({ ...briefing, status: "ARCHIVED" }, said("USER"))).toBeNull();
  });
});
