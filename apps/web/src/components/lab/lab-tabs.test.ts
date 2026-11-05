import type { PostDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  deliverableShelfOf,
  deliverableStatus,
  filterDeliverables,
  impliedTab,
  LAB_PAGE_STEP,
  nextShown,
  sortDeliverables,
  studioHref,
  tabOf,
  tileLine,
  visibleTabs,
  withTab,
} from "./lab-model";

describe("impliedTab and tabOf", () => {
  it("lands on Deliverables, or on Shots when the address carries a take or a shot filter", () => {
    expect(impliedTab("")).toBe("deliverables");
    expect(impliedTab("?client=c1")).toBe("deliverables");
    expect(impliedTab("?asset=a1")).toBe("assets");
    expect(impliedTab("?client=c1&campaignId=k1")).toBe("assets");
    expect(impliedTab("q=iced")).toBe("assets");
    expect(impliedTab("?role=VARIANT_FRAME")).toBe("assets");
  });

  it("reads the tab from the address and falls back to the implied one", () => {
    expect(tabOf("footage")).toBe("footage");
    expect(tabOf("rendering")).toBe("rendering");
    expect(tabOf("assets")).toBe("assets");
    expect(tabOf("deliverables", "?asset=a1")).toBe("deliverables");
    expect(tabOf("nope")).toBe("deliverables");
    expect(tabOf(null)).toBe("deliverables");
    expect(tabOf(null, "?asset=a1")).toBe("assets");
  });
});

describe("withTab", () => {
  it("leaves the implied tab out of the address and keeps the other parameters", () => {
    expect(withTab("", "deliverables")).toBe("");
    expect(withTab("?client=c1", "deliverables")).toBe("?client=c1");
    // A link to a take keeps its shape: Shots is what it implies anyway.
    expect(withTab("?asset=a1", "assets")).toBe("?asset=a1");
    expect(withTab("?client=c1&campaignId=k1", "assets")).toBe("?client=c1&campaignId=k1");
    // Shots with nothing to show for it is named.
    expect(withTab("?client=c1", "assets")).toBe("?client=c1&tab=assets");
    expect(withTab("?client=c1&asset=a1", "footage")).toBe("?client=c1&asset=a1&tab=footage");
    expect(withTab("", "rendering")).toBe("?tab=rendering");
    // Going back to Deliverables from a named tab drops the name.
    expect(withTab("?client=c1&tab=assets", "deliverables")).toBe("?client=c1");
  });
});

describe("visibleTabs", () => {
  it("shows Rendering now only while something renders or it is the open tab", () => {
    expect(visibleTabs("deliverables", 0).map((tab) => tab.id)).toEqual([
      "deliverables",
      "assets",
      "footage",
    ]);
    expect(visibleTabs("assets", 2).map((tab) => tab.id)).toEqual([
      "deliverables",
      "assets",
      "footage",
      "rendering",
    ]);
    expect(visibleTabs("rendering", 0).map((tab) => tab.id)).toContain("rendering");
  });
});

describe("tileLine", () => {
  it("names the campaign unless one is already picked", () => {
    expect(tileLine("p2 · s4", "Launch", false)).toBe("p2 · s4 · Launch");
    expect(tileLine("p2 · s4", "Launch", true)).toBe("p2 · s4");
    expect(tileLine("p2 · s4", null, false)).toBe("p2 · s4");
  });
});

describe("nextShown", () => {
  it("shows another step, and fetches only when it would run past what is loaded", () => {
    // In steps, whatever a step is: three steps are loaded.
    const step = LAB_PAGE_STEP;
    const loaded = step * 3;
    expect(nextShown(step, loaded, true)).toEqual({ shown: step * 2, fetch: false });
    expect(nextShown(loaded, loaded, true)).toEqual({ shown: step * 4, fetch: true });
    expect(nextShown(loaded, loaded, false)).toEqual({ shown: step * 4, fetch: false });
  });
});

/* ── Deliverables ───────────────────────────────────────────────────────────────────────────── */

type StatusPost = Parameters<typeof deliverableStatus>[0];

function post(overrides: Partial<StatusPost> = {}): StatusPost {
  return {
    status: "PENDING_APPROVAL",
    failed: false,
    needsAttention: false,
    currentApproval: {
      id: "r1",
      round: 1,
      status: "PENDING",
      currentStep: 0,
      stepCount: 1,
      stepName: null,
      canDecide: true,
    },
    ...overrides,
  };
}

describe("deliverableStatus", () => {
  it("says where a deliverable stands in plain words", () => {
    expect(deliverableStatus(post())).toEqual({ label: "Ready for your review", tone: "ready" });
    expect(
      deliverableStatus(
        post({
          currentApproval: { ...post().currentApproval!, canDecide: false, stepName: "Salah" },
        }),
      ),
    ).toEqual({ label: "Waiting for Salah", tone: "ready" });
    expect(deliverableStatus(post({ status: "DRAFTING", currentApproval: null })).label).toBe(
      "Drafting",
    );
    expect(deliverableStatus(post({ status: "VISUALIZING", currentApproval: null })).label).toBe(
      "Rendering",
    );
    expect(deliverableStatus(post({ status: "ADAPTING", currentApproval: null })).label).toBe(
      "Cutting for each platform",
    );
    expect(deliverableStatus(post({ status: "QA", currentApproval: null })).label).toBe(
      "Being checked",
    );
    expect(
      deliverableStatus(post({ status: "CHANGES_REQUESTED", currentApproval: null })).label,
    ).toBe("Revising");
    expect(deliverableStatus(post({ status: "APPROVED", currentApproval: null }))).toEqual({
      label: "Approved",
      tone: "done",
    });
    expect(deliverableStatus(post({ status: "SCHEDULED", currentApproval: null })).label).toBe(
      "Scheduled",
    );
    expect(deliverableStatus(post({ status: "LIVE", currentApproval: null })).label).toBe("Live");
    expect(deliverableStatus(post({ status: "SCORED", currentApproval: null })).label).toBe(
      "Results in",
    );
    expect(deliverableStatus(post({ failed: true }))).toEqual({
      label: "Needs attention",
      tone: "warning",
    });
    expect(deliverableStatus(post({ needsAttention: true })).tone).toBe("warning");
  });

  it("never reads as a finished piece while its visuals are the test server's stand-ins", () => {
    const standIn = (overrides: Partial<StatusPost> = {}) =>
      deliverableStatus(post({ placeholderVisuals: true, ...overrides }));
    expect(standIn()).toEqual({ label: "Test stand-ins, ready to review", tone: "ready" });
    expect(standIn({ status: "APPROVED", currentApproval: null })).toEqual({
      label: "Approved (test stand-ins)",
      tone: "done",
    });
    expect(standIn({ status: "SCHEDULED", currentApproval: null }).label).toBe(
      "Scheduled (test stand-ins)",
    );
    for (const said of [standIn(), standIn({ status: "APPROVED", currentApproval: null })]) {
      expect(said.label).not.toBe("Ready for your review");
      expect(said.label).not.toBe("Approved");
    }
    // Real visuals read as before, whether the flag is false or the caller has none.
    expect(deliverableStatus(post({ placeholderVisuals: false })).label).toBe(
      "Ready for your review",
    );
    expect(deliverableStatus(post({ placeholderVisuals: false, status: "APPROVED" })).label).toBe(
      "Approved",
    );
    // Stand-ins change nothing about a post that is still being made, or that needs a person.
    expect(standIn({ status: "VISUALIZING", currentApproval: null }).label).toBe("Rendering");
    expect(standIn({ failed: true }).label).toBe("Needs attention");
    expect(
      standIn({
        currentApproval: { ...post().currentApproval!, canDecide: false, stepName: "Salah" },
      }).label,
    ).toBe("Waiting for Salah");
  });
});

describe("deliverable shelves, order and filter", () => {
  const items = [
    { id: "a", type: "REEL", updatedAt: "2027-01-01T10:00:00.000Z", ref: "p1", decidable: true },
    {
      id: "b",
      type: "CAROUSEL",
      updatedAt: "2027-01-02T10:00:00.000Z",
      ref: "p2",
      decidable: false,
    },
    { id: "c", type: "STATIC", updatedAt: "2027-01-02T10:00:00.000Z", ref: "p3", decidable: true },
    { id: "d", type: "TIKTOK", updatedAt: "2027-01-03T10:00:00.000Z", ref: "p4", decidable: false },
  ] as unknown as (PostDto & { decidable: boolean })[];
  const decidable = (candidate: PostDto) =>
    (candidate as PostDto & { decidable: boolean }).decidable;

  it("maps reels and TikToks to videos, and sorts newest first, then by ref", () => {
    expect(deliverableShelfOf("REEL")).toBe("video");
    expect(deliverableShelfOf("TIKTOK")).toBe("video");
    expect(deliverableShelfOf("STORY")).toBe("story");
    expect(sortDeliverables(items).map((item) => item.id)).toEqual(["d", "b", "c", "a"]);
  });

  it("narrows to a kind, and to what waits on the viewer", () => {
    expect(filterDeliverables(items, "video", false, decidable).map((i) => i.id)).toEqual([
      "a",
      "d",
    ]);
    expect(filterDeliverables(items, "all", true, decidable).map((i) => i.id)).toEqual(["a", "c"]);
    expect(filterDeliverables(items, "static", true, decidable).map((i) => i.id)).toEqual(["c"]);
  });
});

describe("studioHref", () => {
  it("opens the Studio on the post", () => {
    expect(studioHref("p 1")).toBe("/lab/studio/p%201");
  });
});
