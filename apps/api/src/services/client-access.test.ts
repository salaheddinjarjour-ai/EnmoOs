import { seesEveryClient } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { ANYONE, eventVisible, withinScope, type Viewer } from "./client-access";

const limited: Viewer = { userId: "u1", scope: { all: false, ids: new Set(["c1"]) } };

describe("who sees every client project", () => {
  it("is every admin and manager, and an Editor who isn't limited", () => {
    expect(seesEveryClient({ role: "ADMIN", clientAccess: "CHOSEN" })).toBe(true);
    expect(seesEveryClient({ role: "MANAGER", clientAccess: "CHOSEN" })).toBe(true);
    expect(seesEveryClient({ role: "EDITOR", clientAccess: "ALL" })).toBe(true);
    expect(seesEveryClient({ role: "EDITOR", clientAccess: "CHOSEN" })).toBe(false);
  });
});

describe("withinScope", () => {
  it("leaves a list alone for someone who sees everything, and narrows it otherwise", () => {
    const where = { status: "ACTIVE" };
    expect(withinScope(ANYONE, where)).toBe(where);
    expect(withinScope(limited, where)).toEqual({
      AND: [where, { clientId: { in: ["c1"] } }],
    });
    expect(withinScope(limited, {}, "id")).toEqual({ AND: [{}, { id: { in: ["c1"] } }] });
  });
});

describe("eventVisible", () => {
  const event = (type: string, payload: object, channel = "global") => ({ channel, type, payload });

  it("sends someone limited only their projects' events, and the agency's own", () => {
    expect(eventVisible(limited, event("post.updated", { clientId: "c1" }))).toBe(true);
    expect(eventVisible(limited, event("post.updated", { clientId: "c2" }))).toBe(false);
    expect(eventVisible(limited, event("publish.updated", { postId: "p1" }))).toBe(false);
    expect(eventVisible(limited, event("budget.updated", { used: 1 }))).toBe(true);
    expect(eventVisible(limited, event("entity.updated", { clientId: null, id: "t1" }))).toBe(true);
    expect(eventVisible(limited, event("alert", { clientId: null, campaignId: null }))).toBe(true);
    expect(eventVisible(limited, event("alert", { clientId: null, campaignId: "k2" }))).toBe(false);
    // A thread's events go to whoever was let into the thread.
    expect(eventVisible(limited, event("message.created", {}, "thread:t9"))).toBe(true);
    expect(eventVisible(ANYONE, event("publish.updated", { postId: "p1" }))).toBe(true);
  });
});
