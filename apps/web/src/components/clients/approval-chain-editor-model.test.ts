import { describe, expect, it } from "vitest";
import { nextStepDefaults } from "./approval-chain-editor-model";

describe("a new approval step", () => {
  it("starts with the previous step's roles, so the same people can sign the next pass", () => {
    const managers = {
      name: "Manager review",
      approverRoles: ["ADMIN" as const, "MANAGER" as const],
      approverUserIds: [],
      minApprovals: 1,
    };
    expect(nextStepDefaults([managers])).toEqual({
      name: "Step 2",
      approverRoles: ["ADMIN", "MANAGER"],
      approverUserIds: [],
      minApprovals: 1,
    });
    // Its own copy: editing the new step leaves the previous one alone.
    const next = nextStepDefaults([managers]);
    next.approverRoles.push("EDITOR");
    expect(managers.approverRoles).toEqual(["ADMIN", "MANAGER"]);
  });

  it("carries named approvers only when the previous step had no roles", () => {
    const named = {
      name: "Brand lead",
      approverRoles: [],
      approverUserIds: ["u1"],
      minApprovals: 1,
    };
    expect(nextStepDefaults([named])).toMatchObject({ approverRoles: [], approverUserIds: ["u1"] });
    const mixed = { ...named, approverRoles: ["MANAGER" as const] };
    expect(nextStepDefaults([mixed])).toMatchObject({
      approverRoles: ["MANAGER"],
      approverUserIds: [],
    });
  });

  it("falls back to the default chain's approvers for a first step", () => {
    expect(nextStepDefaults([])).toEqual({
      name: "Step 1",
      approverRoles: ["ADMIN", "MANAGER"],
      approverUserIds: [],
      minApprovals: 1,
    });
  });
});
