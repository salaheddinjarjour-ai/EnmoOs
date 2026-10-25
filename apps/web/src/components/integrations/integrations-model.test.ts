import type { IntegrationDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  clientFillText,
  groupIntegrations,
  overviewLine,
  settingMark,
  settingsSummary,
  stageLabel,
  statusLabel,
  statusTone,
} from "./integrations-model";

function integration(overrides: Partial<IntegrationDto> = {}): IntegrationDto {
  return {
    id: "x",
    name: "X",
    group: "Publishing",
    usedFor: "Does a thing.",
    showsUpIn: ["Calendar"],
    stage: "live",
    needs: ["An app"],
    docsUrl: "https://example.com/docs",
    note: null,
    status: "not_set",
    settings: [],
    clientFields: [],
    ...overrides,
  };
}

describe("statusLabel", () => {
  it("says Connected, Partly set or Not set for a live service", () => {
    expect(statusLabel("connected", "live")).toBe("Connected");
    expect(statusLabel("partial", "live")).toBe("Partly set");
    expect(statusLabel("not_set", "live")).toBe("Not set");
  });

  it("never says Connected for a reserved service, which nothing calls yet", () => {
    expect(statusLabel("connected", "reserved")).toBe("Keys set");
    expect(statusLabel("partial", "reserved")).toBe("Partly set");
    expect(statusLabel("not_set", "reserved")).toBe("Not set");
  });
});

describe("statusTone", () => {
  it("keeps green for a live service that is connected", () => {
    expect(statusTone("connected", "live")).toBe("positive");
    expect(statusTone("connected", "reserved")).toBe("neutral");
    expect(statusTone("partial", "live")).toBe("warning");
    expect(statusTone("not_set", "reserved")).toBe("muted");
  });
});

describe("stageLabel", () => {
  it("marks only reserved places", () => {
    expect(stageLabel("reserved")).toBe("Reserved");
    expect(stageLabel("live")).toBeNull();
  });
});

describe("settings", () => {
  const settings = [
    { name: "A", set: true, optional: false },
    { name: "B", set: false, optional: false },
    { name: "C", set: true, optional: true },
    { name: "D", set: false, optional: true },
  ];

  it("counts the settings a service needs and mentions optional ones apart", () => {
    expect(settingsSummary(settings)).toBe("1 of 2 settings present, plus 1 optional");
    expect(settingsSummary(settings.slice(0, 2))).toBe("1 of 2 settings present");
    expect(settingsSummary([{ name: "A", set: true, optional: false }])).toBe(
      "1 of 1 setting present",
    );
  });

  it("marks each as set, missing or optional and not set", () => {
    expect(settings.map(settingMark)).toEqual(["Set", "Missing", "Set", "Not set (optional)"]);
  });
});

describe("groupIntegrations", () => {
  it("follows the catalogue's group order and drops empty groups", () => {
    const views = groupIntegrations([
      integration({ id: "a", group: "AI and media" }),
      integration({ id: "b", group: "Publishing" }),
      integration({ id: "c", group: "Ads" }),
      integration({ id: "d", group: "Publishing" }),
    ]);
    expect(views.map((view) => view.group)).toEqual(["Publishing", "Ads", "AI and media"]);
    expect(views[0]?.items.map((item) => item.id)).toEqual(["b", "d"]);
  });
});

describe("overviewLine", () => {
  it("counts connected live services against all live ones, and the reserved places", () => {
    const line = overviewLine([
      integration({ id: "a", status: "connected" }),
      integration({ id: "b", status: "partial" }),
      integration({ id: "c", stage: "reserved", status: "connected" }),
      integration({ id: "d", stage: "reserved" }),
    ]);
    expect(line).toBe("1 of 2 live services connected · 2 more reserved for later");
  });
});

describe("clientFillText", () => {
  it("reads naturally for none, one and many", () => {
    expect(clientFillText(0, 0)).toBe("No clients yet");
    expect(clientFillText(0, 1)).toBe("0 of 1 client has this");
    expect(clientFillText(3, 12)).toBe("3 of 12 clients have this");
  });
});
