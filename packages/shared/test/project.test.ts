import { describe, expect, it } from "vitest";
import {
  CreateProjectNoteRequest,
  CreateProjectRequest,
  PROJECT_STAGES,
  UpdateProjectRequest,
  isProjectStage,
  nextProjectStage,
} from "../src";

describe("project stages", () => {
  it("has the system and monthly tracks, every stage but the last with its condition", () => {
    expect(PROJECT_STAGES.SYSTEM.map((s) => s.key)).toEqual([
      "offer",
      "agree",
      "discover",
      "build",
      "trial",
      "deliver",
      "support",
    ]);
    expect(PROJECT_STAGES.MONTHLY.map((s) => s.key)).toEqual([
      "plan",
      "produce",
      "review",
      "publish",
      "report",
    ]);
    expect(PROJECT_STAGES.SYSTEM.slice(0, -1).every((s) => s.gate !== "")).toBe(true);
    expect(PROJECT_STAGES.MONTHLY.every((s) => s.gate !== "")).toBe(true);
  });

  it("moves on, round again for a monthly service, and nowhere after support", () => {
    expect(nextProjectStage("SYSTEM", "offer")?.key).toBe("agree");
    expect(nextProjectStage("SYSTEM", "support")).toBeNull();
    expect(nextProjectStage("MONTHLY", "report")?.key).toBe("plan");
  });

  it("knows a track's own stages", () => {
    expect(isProjectStage("SYSTEM", "build")).toBe(true);
    expect(isProjectStage("MONTHLY", "build")).toBe(false);
  });
});

describe("project requests", () => {
  it("needs only a name to add a project", () => {
    expect(CreateProjectRequest.parse({ name: "  Website  " })).toMatchObject({
      name: "Website",
      track: "SYSTEM",
      status: "WAITING_START",
      health: "GOOD",
      clientId: null,
      clientName: "",
      nextDate: null,
    });
  });

  it("refuses a blank name and a broken e-mail", () => {
    expect(CreateProjectRequest.safeParse({ name: " " }).success).toBe(false);
    expect(CreateProjectRequest.safeParse({ name: "x", contactEmail: "nope" }).success).toBe(false);
    expect(CreateProjectRequest.safeParse({ name: "x", contactEmail: "a@b.co" }).success).toBe(
      true,
    );
  });

  it("needs one change to update, and lets dates be cleared", () => {
    expect(UpdateProjectRequest.safeParse({}).success).toBe(false);
    expect(UpdateProjectRequest.parse({ nextDate: null })).toEqual({ nextDate: null });
  });

  it("refuses an empty note", () => {
    expect(CreateProjectNoteRequest.safeParse({ text: "   " }).success).toBe(false);
  });
});
