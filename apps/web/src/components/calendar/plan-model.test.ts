import {
  slotConfidence,
  type ApproveScheduleResult,
  type PublishingReadiness,
  type ScheduleProposalDto,
} from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api";
import {
  accountCheck,
  accountsHref,
  approveAllLabel,
  approveOutcome,
  approvable,
  APPROVE_UNANSWERED,
  approveFailure,
  changeGoneNote,
  changeRefusedTitle,
  approveSummary,
  changeError,
  CHECKS_NOTE,
  clientApprovalCheck,
  confidenceLabel,
  decidedLine,
  planDescription,
  modeLabel,
  planHref,
  postCounts,
  proposalSource,
  proposalWhen,
  sameTime,
  scheduleSettingHref,
  settingOffNote,
  slotPassed,
  approvedState,
  timezoneNote,
  versionLabel,
} from "./plan-model";

const AT = "2026-11-09T10:00:00.000Z";

function proposal(overrides: Partial<ScheduleProposalDto> = {}): ScheduleProposalDto {
  const fresh = slotConfidence("INSTAGRAM", { measured: 0, atSlot: 0 });
  return {
    id: "sp1",
    postId: "post1",
    variantId: "v1",
    clientId: "cl1",
    campaign: { id: "c1", name: "Spring" },
    ref: "p1",
    title: "Iced, all spring",
    postType: "STATIC",
    thumbUrl: null,
    platform: "INSTAGRAM",
    version: 1,
    status: "PROPOSED",
    // 18:30 in Riyadh (UTC+3)
    slotStart: "2026-11-10T15:30:00.000Z",
    timezone: "Asia/Riyadh",
    localDate: "2026-11-10",
    localTime: "18:30",
    source: "publisher",
    reason: "Evenings suit Instagram for cafes.",
    confidence: fresh.confidence,
    confidenceNote: fresh.note,
    round: 1,
    createdBy: null,
    decidedBy: null,
    decidedAt: null,
    decidedBySetting: false,
    movedFrom: null,
    tooSoon: false,
    publishStatus: null,
    dryRun: null,
    publishJobId: null,
    supersededReason: null,
    createdAt: AT,
    ...overrides,
  };
}

function readiness(overrides: Partial<PublishingReadiness> = {}): PublishingReadiness {
  return {
    client: { id: "cl1", name: "Sync Cafe" },
    timezone: "Asia/Riyadh",
    scheduleApproval: true,
    requireClientApproval: false,
    clientApprovalOwed: 0,
    posts: { inReview: 2, waitingForTime: 1, scheduled: 3, published: 4 },
    accounts: [],
    ...overrides,
  };
}

describe("where the plan lives", () => {
  it("carries the client and the campaign in the address", () => {
    expect(planHref("cl1", "c1")).toBe("/calendar/plan?client=cl1&campaign=c1");
    expect(planHref("cl1")).toBe("/calendar/plan?client=cl1");
    expect(planHref(null)).toBe("/calendar/plan");
    expect(scheduleSettingHref("cl1")).toBe("/clients/cl1?tab=client-access");
    expect(accountsHref("cl1")).toBe("/clients/cl1?tab=accounts");
  });
});

describe("a suggestion", () => {
  it("reads its day and hour in the client's zone", () => {
    expect(proposalWhen(proposal())).toBe("Tue 10 Nov · 18:30");
  });

  it("says where the time came from", () => {
    expect(proposalSource(proposal())).toBe("Suggested by the Publisher");
    expect(proposalSource(proposal({ source: "optimizer" }))).toBe(
      "The optimizer's best hour (the Publisher didn't pick one)",
    );
    expect(
      proposalSource(proposal({ source: "manual", createdBy: { id: "u1", name: "Mona" } })),
    ).toBe("Chosen by Mona");
    expect(proposalSource(proposal({ source: "manual" }))).toBe("Chosen by a teammate");
  });

  it("is honest about confidence: low with no history, none for a person's choice", () => {
    expect(confidenceLabel(proposal())).toBe("Low confidence");
    expect(proposal().confidenceNote).toMatch(/None of this client's Instagram posts/);
    expect(confidenceLabel(proposal({ confidence: "HIGH" }))).toBe("High confidence");
    expect(confidenceLabel(proposal({ confidence: null }))).toBeNull();
    expect(versionLabel(2)).toBe("Version 2");
  });

  it("says who approved a time, that the client's setting did, or that they left", () => {
    expect(decidedLine(proposal({ decidedBy: { id: "u1", name: "Mona" } }))).toBe(
      "Approved by Mona",
    );
    expect(decidedLine(proposal({ decidedBySetting: true }))).toBe(
      "Scheduled at once by the client's setting (it didn't ask for approval then)",
    );
    expect(decidedLine(proposal())).toBe("Approved by a former teammate");
    // Moved on the calendar after it was approved: the time that was approved is said with it.
    expect(
      decidedLine(
        proposal({
          decidedBy: { id: "u1", name: "Maha" },
          movedFrom: "2026-11-10T15:00:00.000Z",
        }),
      ),
    ).toBe("Approved by Maha for Tue 10 Nov, 18:00, moved on the calendar since");
    expect(
      decidedLine(proposal({ decidedBySetting: true, movedFrom: "2026-11-10T15:00:00.000Z" })),
    ).toBe(
      "Scheduled at once by the client's setting for Tue 10 Nov, 18:00, moved on the calendar since",
    );
    expect(slotPassed(proposal(), Date.parse("2026-11-10T15:29:00.000Z"))).toBe(false);
    expect(slotPassed(proposal(), Date.parse("2026-11-10T15:30:00.000Z"))).toBe(true);
  });

  it("says where an approved time's post stands now, never Scheduled once its job moved on", () => {
    const before = Date.parse("2026-11-10T15:00:00.000Z");
    const after = Date.parse("2026-11-10T16:00:00.000Z");
    const state = (fields: Partial<ScheduleProposalDto>, now = after) =>
      approvedState(proposal({ status: "APPROVED", ...fields }), now);
    expect(state({ publishStatus: "SCHEDULED", dryRun: true }, before)).toMatchObject({
      mark: { label: "Scheduled" },
      test: true,
    });
    expect(state({ publishStatus: "PUBLISHED", dryRun: true })).toMatchObject({
      mark: { label: "Not posted (test)" },
      note: "a test run: its time came and nothing was posted.",
    });
    expect(state({ publishStatus: "PUBLISHED", dryRun: false }).mark.label).toBe("Live");
    expect(state({ publishStatus: "FAILED", dryRun: false }).mark).toEqual({
      label: "Failed",
      tone: "failed",
    });
    expect(state({ publishStatus: "CANCELLED", dryRun: false }).mark.label).toBe("Cancelled");
    expect(state({ publishStatus: "PUBLISHING", dryRun: false }).mark.label).toBe("Publishing");
    // Still scheduled or queued well after its slot: late, a stalled worker shows.
    const slot = Date.parse("2026-11-10T15:30:00.000Z");
    expect(state({ publishStatus: "SCHEDULED", dryRun: false }, slot + 2 * 60_000).mark.label).toBe(
      "Scheduled",
    );
    expect(state({ publishStatus: "SCHEDULED", dryRun: false }, slot + 10 * 60_000)).toMatchObject({
      mark: { label: "Late", tone: "failed" },
      note: "it should have gone out at its time, and publishing hasn't picked it up.",
    });
    expect(state({ publishStatus: "QUEUED", dryRun: true }, slot + 10 * 60_000).mark.label).toBe(
      "Late",
    );
    // An answer without the job's state: the slot decides.
    expect(state({ publishStatus: null }, before).mark.label).toBe("Scheduled");
    expect(state({ publishStatus: null }, after).mark.label).toBe("Time passed");
  });
});

describe("approving", () => {
  const result = (overrides: Partial<ApproveScheduleResult>): ApproveScheduleResult => ({
    id: "sp1",
    outcome: "approved",
    message: null,
    proposal: proposal({ status: "APPROVED" }),
    ...overrides,
  });

  it("labels the button by how many it approves", () => {
    expect(approveAllLabel(1)).toBe("Approve");
    expect(approveAllLabel(3)).toBe("Approve all 3");
  });

  it("says each one's outcome, a refusal in the server's own words", () => {
    expect(approveOutcome(result({}))).toEqual({
      tone: "success",
      text: "Approved: scheduled for Tue 10 Nov · 18:30 (Asia/Riyadh)",
    });
    expect(approveOutcome(result({ outcome: "already" }))).toEqual({
      tone: "info",
      text: "It was already approved.",
    });
    const words = "This time is less than 30 minutes away. Choose a later one.";
    expect(approveOutcome(result({ outcome: "refused", message: words }))).toEqual({
      tone: "error",
      text: words,
    });
  });

  it("counts approved, already approved and not approved on their own, in plain words", () => {
    expect(approveSummary([result({}), result({ id: "sp2" })]).title).toBe("2 times approved");
    expect(approveSummary([result({ outcome: "refused", message: "No." })])).toMatchObject({
      tone: "error",
      title: "1 time not approved",
      description: "The one not approved says why.",
    });
    expect(
      approveSummary([result({}), result({ id: "sp2", outcome: "refused", message: "No." })]),
    ).toMatchObject({ tone: "info", title: "1 time approved, 1 time not approved" });
    // Never "0 times approved, 1 not".
    expect(
      approveSummary([
        result({ outcome: "already" }),
        result({ id: "sp2", outcome: "refused", message: "No." }),
      ]),
    ).toMatchObject({ tone: "info", title: "1 was already approved, 1 time not approved" });
    expect(approveSummary([result({ outcome: "already" })])).toMatchObject({
      tone: "info",
      title: "1 was already approved",
      description: "Nothing changed.",
    });
  });

  it("leaves a time too soon out of a batch, and says when the answer never came", () => {
    const list = [
      proposal({ id: "a" }),
      proposal({ id: "b", tooSoon: true }),
      proposal({ id: "c" }),
    ];
    expect(approvable(list, 50).map((item) => item.id)).toEqual(["a", "c"]);
    expect(approvable(list, 1).map((item) => item.id)).toEqual(["a"]);
    expect(APPROVE_UNANSWERED.description).toMatch(/may have been approved/);
    expect(planDescription(true)).toMatch(/A manager approves each time/);
    expect(planDescription(false)).toMatch(/scheduled at once/);
    expect(planDescription(false)).not.toMatch(/A manager approves/);
  });
});

describe("when approving fails", () => {
  it("says some may have gone through only when no answer came", () => {
    // The connection: the API never answered.
    const lost = approveFailure(
      new ApiError(0, "NETWORK", "Can't reach the ENMO API. Check your connection."),
    );
    expect(lost.title).toBe("The answer didn't come back");
    expect(lost.description).toBe(
      "Some of these times may have been approved. The list now shows where each one stands. (Can't reach the ENMO API. Check your connection.)",
    );
    // A timeout, a gateway that couldn't reach the API or gave up waiting, and an answer that
    // couldn't be read, are no answer either.
    for (const [status, text] of [
      [408, "Request Timeout"],
      [502, "Bad Gateway"],
      [503, "Service Unavailable"],
      [504, "Gateway Timeout"],
    ] as const) {
      // As lib/api builds them from a body that isn't the API's own.
      const error = new ApiError(status, status >= 500 ? "INTERNAL" : "BAD_REQUEST", text);
      expect(approveFailure(error), String(status)).toEqual({
        title: "The answer didn't come back",
        description: `Some of these times may have been approved. The list now shows where each one stands. (${status === 408 ? text : "Something went wrong. Try again."})`,
      });
    }
    expect(approveFailure(new TypeError("Unexpected end of JSON input")).title).toBe(
      "The answer didn't come back",
    );
  });

  it("says nothing was approved when the API refused the request, in its words", () => {
    expect(
      approveFailure(
        new ApiError(403, "FORBIDDEN", "Only a manager or an admin approves publishing times"),
      ),
    ).toEqual({
      title: "Nothing was approved",
      description: "Only a manager or an admin approves publishing times",
    });
    expect(approveFailure(new ApiError(409, "CONFLICT", "The client is archived"))).toEqual({
      title: "Nothing was approved",
      description: "The client is archived",
    });
    // A 500 from the API itself: nothing went through, and its inner words aren't shown.
    expect(approveFailure(new ApiError(500, "INTERNAL", "boom"))).toEqual({
      title: "Nothing was approved",
      description: "Something went wrong. Try again.",
    });
  });

  it("names a change refused once its form was gone", () => {
    expect(changeRefusedTitle("Plan Cafe · Instagram")).toBe(
      "Plan Cafe · Instagram: the time wasn't changed",
    );
  });

  it("says why a change form closed by itself", () => {
    expect(changeGoneNote("p3 on Instagram, Wed 11 Nov · 11:00")).toBe(
      "The time you were changing (p3 on Instagram, Wed 11 Nov · 11:00) isn't waiting any more: someone else changed or approved it, or its post changed. The list shows where it stands now.",
    );
  });
});

describe("changing a time", () => {
  it("asks for a day and a time like 18:30, and nothing to change is nothing to send", () => {
    expect(changeError("", "18:30")).toBe("Pick a day.");
    expect(changeError("2026-11-11", "6pm")).toBe("Pick a time like 18:30.");
    expect(changeError("2026-11-11", "24:00")).toBe("Pick a time like 18:30.");
    expect(changeError("2026-11-11", "09:05")).toBeNull();
    expect(sameTime(proposal(), "2026-11-10", "18:30")).toBe(true);
    expect(sameTime(proposal(), "2026-11-10", "19:00")).toBe(false);
  });
});

describe("the checks", () => {
  it("says each account's state in plain words", () => {
    const check = (
      state: "ready" | "none" | "choose" | "expired" | "error",
      account: string | null,
    ) => accountCheck({ platform: "INSTAGRAM", state, account, mode: "test" });
    expect(check("ready", "@synccafe")).toEqual({
      badge: "Ready",
      tone: "ok",
      note: "Publishes through @synccafe.",
    });
    expect(check("none", null).note).toBe(
      "Nothing is connected for Instagram: posts there go out as a test, never really published.",
    );
    expect(check("choose", null).badge).toBe("Choose one");
    expect(check("expired", "@synccafe").note).toBe(
      "@synccafe's access ran out or was taken back: reconnect it before the slot.",
    );
    expect(check("error", null).note).toMatch(/^The Instagram account reported a problem/);
    expect(modeLabel({ mode: "live" })).toBe("Live");
    expect(modeLabel({ mode: "test" })).toBe("Test only");
  });

  it("counts what the client still owes when it approves posts by link", () => {
    expect(clientApprovalCheck(readiness()).badge).toBe("Off");
    expect(clientApprovalCheck(readiness({ requireClientApproval: true })).badge).toBe(
      "Nothing owed",
    );
    expect(
      clientApprovalCheck(readiness({ requireClientApproval: true, clientApprovalOwed: 2 })),
    ).toEqual({
      badge: "2 waiting",
      tone: "attention",
      note: "The client approves each post by link first: 2 posts wait for them.",
    });
  });

  it("lists the posts by where they stand, and says the zone and the slot checks once", () => {
    expect(postCounts(readiness())).toEqual([
      { label: "In review", value: 2 },
      { label: "Waiting for a time", value: 1 },
      { label: "Scheduled", value: 3 },
      { label: "Out", value: 4 },
    ]);
    expect(timezoneNote("Asia/Riyadh")).toBe("Times are in Asia/Riyadh, the client's time zone.");
    expect(CHECKS_NOTE).toMatch(/doesn't skip the checks at publishing time/);
    expect(settingOffNote("Sync Cafe")).toMatch(
      /^Sync Cafe's publishing times are scheduled at once.*review them here\.$/,
    );
    expect(settingOffNote("Sync Cafe", 1)).toMatch(
      /The time below was suggested before it was turned off and still waits for a manager\.$/,
    );
    expect(settingOffNote("Sync Cafe", 3)).toMatch(
      /The 3 times below were suggested before it was turned off and still wait for a manager\.$/,
    );
  });
});
