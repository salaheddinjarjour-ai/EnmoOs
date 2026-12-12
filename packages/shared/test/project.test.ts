import { describe, expect, it } from "vitest";
import {
  CreateProjectNoteRequest,
  CreateProjectRequest,
  PROJECT_STAGES,
  ProjectStatus,
  UpdateProjectRequest,
  findProjectStageStatus,
  isProjectStage,
  nextProjectStage,
  projectStageStatus,
  projectStageStatuses,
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

describe("each stage's own statuses", () => {
  const stages = [...PROJECT_STAGES.SYSTEM, ...PROJECT_STAGES.MONTHLY];

  it("gives every stage one of each kind, under keys of its own", () => {
    const keys = stages.flatMap((stage) => stage.statuses.map((status) => status.key));
    expect(new Set(keys).size).toBe(keys.length);
    for (const stage of stages) {
      for (const status of stage.statuses)
        expect(status.key.startsWith(`${stage.key}.`)).toBe(true);
      expect(new Set(stage.statuses.map((status) => status.status))).toEqual(
        new Set(ProjectStatus.options),
      );
    }
  });

  it("starts each stage where nothing has begun", () => {
    expect(PROJECT_STAGES.SYSTEM[0]!.statuses[0]).toMatchObject({
      key: "offer.new",
      status: "WAITING_START",
    });
    for (const stage of stages) expect(stage.statuses[0]!.status).toBe("WAITING_START");
  });

  it("differs from stage to stage", () => {
    const labels = (stage: string) =>
      projectStageStatuses("SYSTEM", stage).map((status) => status.label);
    expect(labels("offer")).toContain("Offer sent, waiting for an answer");
    expect(labels("offer")).not.toContain("In development");
    expect(labels("build")).toContain("In development");
    expect(projectStageStatuses("SYSTEM", "plan")).toEqual([]);
  });

  it("shows the stage's status chosen, and none for one from before or one saying otherwise", () => {
    expect(projectStageStatus("SYSTEM", "offer", "offer.meeting", "RUNNING")?.key).toBe(
      "offer.meeting",
    );
    expect(projectStageStatus("SYSTEM", "discover", null, "DONE")).toBeNull();
    expect(projectStageStatus("SYSTEM", "build", "offer.sent", "WAITING_CLIENT")).toBeNull();
    expect(projectStageStatus("SYSTEM", "build", "build.design", "PAUSED")).toBeNull();
    expect(findProjectStageStatus("report.sent")?.label).toBe("Report sent");
    expect(findProjectStageStatus("nowhere")).toBeNull();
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
