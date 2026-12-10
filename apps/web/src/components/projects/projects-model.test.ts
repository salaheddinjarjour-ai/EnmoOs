import type { ProjectDto, ProjectNoteDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  clientGroups,
  clientOf,
  columnsOf,
  filterProjects,
  isLate,
  isSoon,
  nextDateLabel,
  noteSentence,
  projectsNeedingMe,
  stageLabel,
  statusOf,
  summaryOf,
} from "./projects-model";

const TODAY = "2026-11-26";
const ME = { id: "u-me", name: "Salah" };
const SARA = { id: "u-sara", name: "Sara Haddad" };

function project(fields: Partial<ProjectDto> = {}): ProjectDto {
  return {
    id: "p1",
    number: 1,
    name: "Ordering system",
    track: "SYSTEM",
    stage: "offer",
    status: "RUNNING",
    stageStatus: null,
    health: "GOOD",
    client: null,
    clientName: "Barada Pack",
    owner: ME,
    nextStep: "",
    nextDate: null,
    dueDate: null,
    startDate: null,
    contactName: "",
    contactPhone: "",
    contactEmail: "",
    description: "",
    openTaskCount: 0,
    taskCount: 0,
    createdBy: ME,
    archivedAt: null,
    createdAt: "2026-11-01T09:00:00.000Z",
    updatedAt: "2026-11-01T09:00:00.000Z",
    ...fields,
  };
}

describe("clientOf", () => {
  it("names the ENMO client, else the prospect", () => {
    expect(clientOf(project({ client: { id: "c1", name: "Qahwa Co" }, clientName: "" }))).toBe(
      "Qahwa Co",
    );
    expect(clientOf(project())).toBe("Barada Pack");
  });
});

describe("filterProjects", () => {
  const list = [
    project({ id: "a", number: 3, name: "Website", owner: SARA }),
    project({ id: "b", number: 4, name: "Monthly content", nextStep: "Send the plan" }),
  ];
  const ids = (filters: { search: string; mine: boolean }) =>
    filterProjects(list, filters, ME.id).map((p) => p.id);

  it("searches names, clients, next steps and the number", () => {
    expect(ids({ search: "website", mine: false })).toEqual(["a"]);
    expect(ids({ search: "plan", mine: false })).toEqual(["b"]);
    expect(ids({ search: "p-3", mine: false })).toEqual(["a"]);
    expect(ids({ search: "barada", mine: false })).toEqual(["a", "b"]);
  });

  it("keeps only mine", () => {
    expect(ids({ search: "", mine: true })).toEqual(["b"]);
  });
});

describe("late and soon", () => {
  it("is late after its next date, unless done", () => {
    expect(isLate(project({ nextDate: "2026-11-20" }), TODAY)).toBe(true);
    expect(isLate(project({ nextDate: "2026-11-20", status: "DONE" }), TODAY)).toBe(false);
    expect(isLate(project({ nextDate: "2026-11-26" }), TODAY)).toBe(false);
  });

  it("is soon from today to two weeks on", () => {
    expect(isSoon(project({ nextDate: "2026-11-26" }), TODAY)).toBe(true);
    expect(isSoon(project({ nextDate: "2026-12-10" }), TODAY)).toBe(true);
    expect(isSoon(project({ nextDate: "2026-12-11" }), TODAY)).toBe(false);
  });

  it("counts them in the summary", () => {
    expect(
      summaryOf(
        [
          project({ nextDate: "2026-11-20" }),
          project({ nextDate: "2026-11-28" }),
          project({ status: "DONE", nextDate: "2026-11-01" }),
        ],
        TODAY,
      ),
    ).toEqual({ active: 2, soon: 1, late: 1 });
  });

  it("labels the date, and says when it is late", () => {
    expect(nextDateLabel(project({ nextDate: "2026-11-20" }), TODAY)).toEqual({
      label: "20 Nov · Late",
      late: true,
    });
    expect(nextDateLabel(project(), TODAY)).toBeNull();
  });
});

describe("columnsOf", () => {
  it("gives a track's stages in order, each by next date", () => {
    const columns = columnsOf(
      [
        project({ id: "late", stage: "build", nextDate: "2026-12-05" }),
        project({ id: "soon", stage: "build", nextDate: "2026-11-30" }),
        project({ id: "monthly", track: "MONTHLY", stage: "plan" }),
      ],
      "SYSTEM",
    );
    expect(columns.map((c) => c.stage.label)).toEqual([
      "Offer and contact",
      "Agreement and signing",
      "Analysis and requirements",
      "Development",
      "Trial and changes",
      "Delivery and training",
      "Operation and support",
    ]);
    expect(columns[3]!.projects.map((p) => p.id)).toEqual(["soon", "late"]);
    expect(columns.flatMap((c) => c.projects).some((p) => p.id === "monthly")).toBe(false);
  });

  it("names a project's stage", () => {
    expect(stageLabel(project({ track: "MONTHLY", stage: "review" }))).toBe("Client review");
  });
});

describe("clientGroups", () => {
  it("groups by client, with the first contact on record", () => {
    const groups = clientGroups([
      project({ id: "a", clientName: "Barada Pack" }),
      project({ id: "b", clientName: "Barada Pack", contactName: "Ahmad", contactPhone: "+20 1" }),
      project({ id: "c", clientName: "" }),
    ]);
    expect(groups.map((g) => g.name)).toEqual(["Barada Pack", "No client"]);
    expect(groups[0]!.contact).toEqual({ name: "Ahmad", phone: "+20 1", email: "" });
    expect(groups[1]!.contact).toBeNull();
  });
});

describe("projectsNeedingMe", () => {
  it("lists my late and soon projects, most urgent first", () => {
    const list = projectsNeedingMe(
      [
        project({ id: "soon", nextDate: "2026-12-01" }),
        project({ id: "late", nextDate: "2026-11-10" }),
        project({ id: "far", nextDate: "2027-02-01" }),
        project({ id: "hers", nextDate: "2026-11-10", owner: SARA }),
      ],
      ME.id,
      TODAY,
    );
    expect(list.map((p) => p.id)).toEqual(["late", "soon"]);
  });
});

describe("statusOf", () => {
  it("says the stage's own status, and marks an end without the work going ahead", () => {
    expect(statusOf(project({ stageStatus: "offer.sent", status: "WAITING_CLIENT" }))).toEqual({
      label: "Offer sent, waiting for an answer",
      lost: false,
    });
    expect(statusOf(project({ stageStatus: "offer.lost", status: "DONE" }))).toEqual({
      label: "Not going ahead",
      lost: true,
    });
  });

  it("gives a project from before its stage's first status of the same kind", () => {
    expect(statusOf(project({ stage: "build", status: "WAITING_CLIENT" })).label).toBe(
      "Waiting for content or access from the client",
    );
    // A status kept from another stage doesn't show in this one.
    expect(
      statusOf(project({ stage: "build", stageStatus: "offer.sent", status: "RUNNING" })),
    ).toEqual({ label: "Designing", lost: false });
  });
});

describe("noteSentence", () => {
  const note = (fields: Partial<ProjectNoteDto>): ProjectNoteDto => ({
    id: "n1",
    kind: "created",
    actor: ME,
    text: "",
    change: null,
    createdAt: "2026-11-26T09:00:00.000Z",
    ...fields,
  });

  it("says each change in words", () => {
    expect(noteSentence(note({}))).toBe("added this project");
    expect(noteSentence(note({ kind: "stage", change: { from: "offer", to: "agree" } }))).toBe(
      "moved this from “Offer and contact” to “Agreement and signing”",
    );
    expect(
      noteSentence(note({ kind: "status", change: { from: "RUNNING", to: "WAITING_CLIENT" } })),
    ).toBe("set the status to Waiting on the client");
    expect(
      noteSentence(note({ kind: "status", change: { from: "offer.new", to: "offer.sent" } })),
    ).toBe("set the status to Offer sent, waiting for an answer");
    expect(noteSentence(note({ kind: "owner", change: { from: null, to: "Sara Haddad" } }))).toBe(
      "made Sara Haddad the owner",
    );
    expect(noteSentence(note({ kind: "track", change: { from: "SYSTEM", to: "MONTHLY" } }))).toBe(
      "made this a monthly service",
    );
  });
});
