import type { ApprovalRequestDto, PostDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  approvalsDescription,
  approvalsSearch,
  approveAllNotice,
  batchTitle,
  filtersFromSearchParams,
  hasFilters,
  isSelectable,
  keepSelectable,
  NO_FILTERS,
  roundLine,
  selectableIds,
  stepProgress,
  toApprovalListQuery,
  waitingOn,
} from "./approvals-model";

const AT = "2026-09-25T10:00:00.000Z";

const POST = {
  id: "post-1",
  campaignId: "campaign-1",
  clientId: "client-1",
  ref: "p1",
  type: "REEL",
  platforms: ["INSTAGRAM"],
  status: "PENDING_APPROVAL",
  column: "APPROVAL",
  pill: "PENDING_APPROVAL",
  approved: false,
  failed: false,
  targetDate: null,
  pillar: null,
  angle: null,
  hook: null,
  copy: null,
  currentAssets: [],
  placeholderVisuals: false,
  humanEditCount: 0,
  editable: true,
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
} satisfies PostDto;

function request(overrides: Partial<ApprovalRequestDto> = {}): ApprovalRequestDto {
  return {
    id: "request-1",
    postId: POST.id,
    round: 1,
    status: "PENDING",
    chain: {
      steps: [
        {
          name: "Manager review",
          approverRoles: ["ADMIN", "MANAGER"],
          approverUserIds: [],
          minApprovals: 1,
        },
      ],
    },
    currentStep: 0,
    canDecide: true,
    decisions: [],
    post: POST,
    client: { id: "client-1", name: "Qahwa Co" },
    campaign: { id: "campaign-1", name: "Launch" },
    createdAt: AT,
    resolvedAt: null,
    ...overrides,
  };
}

const TWO_STEPS = {
  steps: [
    {
      name: "Manager review",
      approverRoles: ["MANAGER" as const],
      approverUserIds: [],
      minApprovals: 1,
    },
    { name: "Brand lead", approverRoles: ["ADMIN" as const], approverUserIds: [], minApprovals: 1 },
  ],
};

describe("filters", () => {
  it("reads known filters from the address and drops the rest", () => {
    const params = new URLSearchParams("clientId=c1&platform=FACEBOOK&campaignId=k1&x=1");
    expect(filtersFromSearchParams(params)).toEqual({
      clientId: "c1",
      platform: "FACEBOOK",
      campaignId: "k1",
    });
    expect(filtersFromSearchParams(new URLSearchParams("platform=MYSPACE&clientId="))).toEqual(
      NO_FILTERS,
    );
  });

  it("asks the API only for the filters that are set", () => {
    expect(toApprovalListQuery(NO_FILTERS)).toEqual({});
    expect(toApprovalListQuery({ ...NO_FILTERS, platform: "INSTAGRAM" })).toEqual({
      platform: "INSTAGRAM",
    });
    expect(hasFilters(NO_FILTERS)).toBe(false);
    expect(hasFilters({ ...NO_FILTERS, clientId: "c1" })).toBe(true);
  });

  it("writes the same filters back to the address, the client as ?client=", () => {
    expect(approvalsSearch(NO_FILTERS)).toBe("");
    const filters = { clientId: "c1", platform: "TIKTOK" as const, campaignId: null };
    expect(approvalsSearch(filters)).toBe("?client=c1&platform=TIKTOK");
    expect(filtersFromSearchParams(new URLSearchParams(approvalsSearch(filters)))).toEqual(filters);
    // An older link still opens the same queue.
    expect(filtersFromSearchParams(new URLSearchParams("clientId=c1&platform=TIKTOK"))).toEqual(
      filters,
    );
  });

  it("says whose posts the queue shows", () => {
    expect(approvalsDescription("posts", null)).toBe(
      "Posts waiting for sign-off, across all clients, newest first. Approve them one at a time, or select several and approve them together.",
    );
    expect(approvalsDescription("posts", "Khobz Baladi")).toBe(
      "Posts waiting for sign-off, for Khobz Baladi, newest first. Approve them one at a time, or select several and approve them together.",
    );
    expect(approvalsDescription("plans", null)).toBe(
      "Campaign plans waiting for approval, across all clients, and running ones you can ask more of. Nothing is generated until a plan is approved.",
    );
    expect(approvalsDescription("plans", "Khobz Baladi")).toBe(
      "Campaign plans waiting for approval, for Khobz Baladi, and running ones you can ask more of. Nothing is generated until a plan is approved.",
    );
  });
});

describe("selection", () => {
  const mine = request();
  const theirs = request({ id: "request-2", canDecide: false });
  const done = request({ id: "request-3", status: "APPROVED" });

  it("only offers rounds the viewer can decide now", () => {
    expect(isSelectable(mine)).toBe(true);
    expect(isSelectable(theirs)).toBe(false);
    expect(isSelectable(done)).toBe(false);
    expect(selectableIds([mine, theirs, done])).toEqual(["request-1"]);
  });

  it("drops what left the queue or stopped waiting on the viewer", () => {
    const selection = new Set(["request-1", "request-2", "gone"]);
    expect([...keepSelectable(selection, [mine, theirs])]).toEqual(["request-1"]);
  });

  it("keeps the same set when nothing changed", () => {
    const selection = new Set(["request-1"]);
    expect(keepSelectable(selection, [mine, theirs])).toBe(selection);
  });
});

describe("round lines", () => {
  it("names the step of a one-step chain", () => {
    expect(roundLine(request())).toBe("Version 1 · Manager review");
    expect(waitingOn(request())).toBe("Waiting for your OK");
  });

  it("counts the steps of a longer chain", () => {
    const later = request({ round: 2, chain: TWO_STEPS, currentStep: 1, canDecide: false });
    expect(roundLine(later)).toBe("Version 2 · step 2 of 2: Brand lead");
    expect(waitingOn(later)).toBe("Waiting on Brand lead");
  });
});

const TWO_SIGNATURES = {
  steps: [
    {
      name: "Second sign-off",
      approverRoles: ["ADMIN" as const, "MANAGER" as const],
      approverUserIds: [],
      minApprovals: 2,
    },
  ],
};

function approval(userId: string, step = 0, decision: "APPROVE" | "REQUEST_CHANGES" = "APPROVE") {
  return {
    id: `decision-${userId}-${step}`,
    step,
    user: { id: userId, name: userId },
    decision,
    feedback: null,
    target: null,
    viaApproveAll: false,
    createdAt: AT,
  };
}

describe("a step that needs more than one signature", () => {
  const signed = request({
    chain: TWO_SIGNATURES,
    canDecide: false,
    decisions: [approval("me")],
  });

  it("tells the viewer who signed that one more approver is needed", () => {
    expect(stepProgress(signed, "me")).toEqual({ approvals: 1, required: 2, signed: true });
    expect(waitingOn(signed, "me")).toBe("You signed · 1 of 2 · one more approver needed");
    // Anyone else sees whose step it is.
    expect(waitingOn(signed, "other")).toBe("Waiting on Second sign-off");
    expect(waitingOn(signed)).toBe("Waiting on Second sign-off");
  });

  it("counts each approver once, on the current step only", () => {
    const three = {
      steps: [{ ...TWO_SIGNATURES.steps[0]!, minApprovals: 3 }],
    };
    const noisy = request({
      chain: three,
      canDecide: false,
      decisions: [approval("me"), approval("me"), approval("them"), approval("old", 1)],
    });
    expect(stepProgress(noisy, "me")).toEqual({ approvals: 2, required: 3, signed: true });
    expect(waitingOn(noisy, "me")).toBe("You signed · 2 of 3 · one more approver needed");
    expect(
      waitingOn(request({ chain: three, canDecide: false, decisions: [approval("me")] }), "me"),
    ).toBe("You signed · 1 of 3 · 2 more approvers needed");
  });
});

describe("approve-all wording", () => {
  it("asks to approve the posts only when the selection finishes every chain", () => {
    expect(batchTitle([request(), request({ id: "request-2" })])).toBe("Approve 2 posts?");
    expect(batchTitle([request()])).toBe("Approve 1 post?");
    // A first step of two, or the first of two signatures: only the viewer's step is approved.
    expect(batchTitle([request(), request({ id: "r2", chain: TWO_STEPS })])).toBe(
      "Approve your step on 2 posts?",
    );
    expect(batchTitle([request({ chain: TWO_SIGNATURES })])).toBe("Approve your step on 1 post?");
    // The last signature of a two-signature step does finish it.
    expect(
      batchTitle([request({ chain: TWO_SIGNATURES, decisions: [approval("someone-else")] })]),
    ).toBe("Approve 1 post?");
  });

  it("says what the batch did, in the viewer's terms", () => {
    expect(approveAllNotice({ approvedCount: 0, pendingCount: 2, skippedCount: 0 })).toEqual({
      title: "Your step approved on 2 posts",
      detail: "They wait on the next signature of the chain.",
    });
    expect(approveAllNotice({ approvedCount: 0, pendingCount: 1, skippedCount: 1 })).toEqual({
      title: "Your step approved on 1 post",
      detail: "It waits on the next signature of the chain. 1 post skipped.",
    });
    expect(approveAllNotice({ approvedCount: 2, pendingCount: 1, skippedCount: 0 })).toEqual({
      title: "2 posts approved",
      detail: "1 post moved on to the next step of the chain.",
    });
    expect(approveAllNotice({ approvedCount: 1, pendingCount: 0, skippedCount: 0 })).toEqual({
      title: "1 post approved",
      detail: "",
    });
  });
});
