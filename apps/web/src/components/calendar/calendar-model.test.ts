import type {
  CalendarGhostItem,
  CalendarJobItem,
  CalendarProposalItem,
  CalendarResponse,
  PublishJobDto,
} from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  addDays,
  CALENDAR_LEGEND,
  calendarState,
  chipTitle,
  calendarQuery,
  calendarSearch,
  clientChips,
  clientTone,
  eventLabel,
  eventStatus,
  eventTime,
  formatDayLabel,
  formatMonth,
  formatShortDay,
  formatTimeIn,
  ghostNote,
  isCancellable,
  isGhostSchedulable,
  isProposal,
  isReschedulable,
  itemTime,
  isRetryable,
  liveUrlOf,
  monthGrid,
  monthOf,
  parseMonth,
  placeItems,
  shiftMonth,
  STATE_MARK,
  STATE_SURFACE,
  suggestedCount,
  upNext,
  viewerToday,
  withJob,
} from "./calendar-model";

function job(overrides: Partial<CalendarJobItem> = {}): CalendarJobItem {
  return {
    kind: "job",
    id: "job-1",
    variantId: "variant-1",
    postId: "post-1",
    campaignId: "campaign-1",
    clientId: "client-1",
    clientName: "Qahwa Co",
    platform: "INSTAGRAM",
    postType: "REEL",
    date: "2026-10-01",
    timezone: "Asia/Riyadh",
    title: "Iced cardamom, in two seconds",
    thumbUrl: null,
    status: "SCHEDULED",
    // 19:00 in Riyadh (UTC+3)
    scheduledFor: "2026-10-01T16:00:00.000Z",
    publishedAt: null,
    liveUrl: null,
    dryRun: true,
    slotSource: "publisher",
    slotReason: "Peak hour",
    lastError: null,
    ...overrides,
  };
}

function ghost(overrides: Partial<CalendarGhostItem> = {}): CalendarGhostItem {
  return {
    kind: "ghost",
    id: "ghost:post-2:FACEBOOK",
    postId: "post-2",
    campaignId: "campaign-1",
    clientId: "client-1",
    clientName: "Qahwa Co",
    platform: "FACEBOOK",
    postType: "STATIC",
    date: "2026-10-01",
    timezone: "Asia/Riyadh",
    title: "p2",
    thumbUrl: null,
    postStatus: "PENDING_APPROVAL",
    ...overrides,
  };
}

function publishJob(overrides: Partial<PublishJobDto> = {}): PublishJobDto {
  return {
    id: "job-1",
    variantId: "variant-1",
    postId: "post-1",
    campaignId: "campaign-1",
    clientId: "client-1",
    platform: "INSTAGRAM",
    postType: "REEL",
    status: "SCHEDULED",
    scheduledFor: "2026-10-03T09:00:00.000Z",
    date: "2026-10-03",
    timezone: "Asia/Riyadh",
    slotSource: "optimizer",
    slotReason: "Best free hour that day",
    dryRun: true,
    attempts: 0,
    socialAccountId: null,
    externalId: null,
    liveUrl: null,
    lastError: null,
    publishedAt: null,
    createdAt: "2026-09-25T10:00:00.000Z",
    updatedAt: "2026-09-25T10:05:00.000Z",
    ...overrides,
  };
}

describe("months and days", () => {
  it("parses only well-formed months", () => {
    expect(parseMonth("2026-10")).toBe("2026-10");
    expect(parseMonth("2026-13")).toBeNull();
    expect(parseMonth("2026-1")).toBeNull();
    expect(parseMonth("")).toBeNull();
    expect(parseMonth(null)).toBeNull();
  });

  it("moves across years", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-10", 0)).toBe("2026-10");
    expect(shiftMonth("2026-10", -22)).toBe("2024-12");
  });

  it("adds days in UTC, across month ends and DST changes alike", () => {
    expect(addDays("2026-10-31", 1)).toBe("2026-11-01");
    expect(addDays("2026-03-29", 1)).toBe("2026-03-30");
    expect(addDays("2026-01-01", -1)).toBe("2025-12-31");
    expect(monthOf("2026-10-31")).toBe("2026-10");
  });

  it("covers the month with whole Monday-to-Sunday weeks", () => {
    // October 2026 starts on a Thursday and ends on a Saturday.
    const grid = monthGrid("2026-10");
    expect(grid.from).toBe("2026-09-28");
    expect(grid.to).toBe("2026-11-01");
    expect(grid.weeks).toHaveLength(5);
    for (const week of grid.weeks) expect(week).toHaveLength(7);
    expect(grid.weeks[0]![3]).toBe("2026-10-01");
    expect(grid.weeks.flat()).toContain("2026-10-31");
  });

  it("needs six weeks for a month that starts late in the week", () => {
    // August 2026 starts on a Saturday and has 31 days.
    const grid = monthGrid("2026-08");
    expect(grid.weeks).toHaveLength(6);
    expect(grid.from).toBe("2026-07-27");
    expect(grid.to).toBe("2026-09-06");
  });

  it("asks the API for exactly the grid's days", () => {
    const grid = monthGrid("2026-10");
    expect(calendarQuery(grid, null)).toEqual({ from: "2026-09-28", to: "2026-11-01" });
    expect(calendarQuery(grid, "client-1")).toEqual({
      from: "2026-09-28",
      to: "2026-11-01",
      clientId: "client-1",
    });
  });

  it("labels months and days without shifting them", () => {
    expect(formatMonth("2026-10")).toBe("October 2026");
    expect(formatDayLabel("2026-10-01")).toBe("Thursday 1 October 2026");
    expect(formatShortDay("2026-10-01")).toBe("Thu 1 Oct");
  });

  it("reads today from the viewer's own clock", () => {
    expect(viewerToday(new Date(2026, 8, 5, 23, 59))).toBe("2026-09-05");
  });

  it("keeps only non-default choices in the address", () => {
    expect(calendarSearch({ month: "2026-10", clientId: null }, "2026-10")).toBe("");
    expect(calendarSearch({ month: "2026-11", clientId: "c1" }, "2026-10")).toBe(
      "?month=2026-11&client=c1",
    );
    expect(calendarSearch({ month: "2026-10", clientId: "c1" }, "2026-10")).toBe("?client=c1");
  });
});

describe("times", () => {
  it("reads the slot in the client's zone", () => {
    expect(formatTimeIn("2026-10-01T16:00:00.000Z", "Asia/Riyadh")).toBe("19:00");
    expect(formatTimeIn("2026-10-01T16:00:00.000Z", "Not/A_Zone")).toBe("16:00");
  });

  it("adds the viewer's time only when it differs", () => {
    const same = eventTime("2026-10-01T16:00:00.000Z", "Asia/Riyadh", "Asia/Riyadh");
    expect(same).toMatchObject({ local: "19:00", viewer: null });
    expect(same.tooltip).toContain("also your time");

    const apart = eventTime("2026-10-01T16:00:00.000Z", "Asia/Riyadh", "America/New_York");
    expect(apart.local).toBe("19:00");
    expect(apart.viewer).toBe("Thu 1 Oct, 12:00");
    expect(apart.tooltip).toBe(
      "Thu 1 Oct, 19:00 client time (Asia/Riyadh) · Thu 1 Oct, 12:00 your time (America/New_York)",
    );
  });
});

describe("items", () => {
  it("drags, cancels and retries only in the states the API allows", () => {
    expect(isReschedulable(job())).toBe(true);
    expect(isReschedulable(job({ status: "QUEUED" }))).toBe(false);
    expect(isReschedulable(ghost())).toBe(false);
    expect(isCancellable(job({ status: "QUEUED" }))).toBe(true);
    // A platform that keeps refusing the post can be dropped.
    expect(isCancellable(job({ status: "FAILED" }))).toBe(true);
    expect(isCancellable(job({ status: "PUBLISHING" }))).toBe(false);
    expect(isCancellable(job({ status: "PUBLISHED" }))).toBe(false);
    expect(isRetryable(job({ status: "FAILED" }))).toBe(true);
    expect(isRetryable(job())).toBe(false);
  });

  it("explains a ghost by where its post stands", () => {
    expect(ghostNote(ghost())).toMatch(/^The campaign plan puts this post here; .*approved/);
    expect(ghostNote(ghost({ postStatus: "SCHEDULED" }))).toMatch(
      /^The post is approved, but nothing is scheduled on Facebook: .*campaign window.*Put it on a day/,
    );
    expect(ghostNote(ghost({ postStatus: "FAILED" }))).toMatch(
      /another platform's publish failed: retry or cancel that one .*Put it on a day/,
    );
    expect(ghostNote(ghost({ postStatus: "LIVE" }))).toMatch(
      /^The post is going out without Facebook: nothing is scheduled there .*Put it on a day/,
    );
    expect(ghostNote(ghost({ postStatus: "SCORED" }))).toBe(
      "The post went out without Facebook, and it has been scored: nothing is scheduled there any more.",
    );
  });

  it("lets a teammate schedule an approved post's ghosts, even with the rest of it out", () => {
    for (const postStatus of ["APPROVED", "SCHEDULED", "PUBLISHING", "LIVE", "FAILED"] as const) {
      expect(isGhostSchedulable(ghost({ postStatus })), postStatus).toBe(true);
    }
    for (const postStatus of ["PENDING_APPROVAL", "CHANGES_REQUESTED", "SCORED"] as const) {
      expect(isGhostSchedulable(ghost({ postStatus })), postStatus).toBe(false);
    }
    expect(isGhostSchedulable(job())).toBe(false);
  });

  it("links only published jobs to their live post", () => {
    const url = "https://dryrun.enmo.marketing/instagram/variant-1";
    expect(liveUrlOf(job({ status: "PUBLISHED", dryRun: false, liveUrl: url }))).toBe(url);
    expect(liveUrlOf(job({ status: "PUBLISHED", dryRun: true, liveUrl: url }))).toBeNull();
    expect(liveUrlOf(job({ liveUrl: url }))).toBeNull();
    expect(liveUrlOf(ghost())).toBeNull();
  });

  it("shows a published job as Live and a ghost as Planned, in the pills' sentence case", () => {
    expect(eventStatus(job({ status: "PUBLISHED", dryRun: false }))).toEqual({
      label: "Live",
      tone: "live",
    });
    expect(eventStatus(job({ status: "PUBLISHED", dryRun: true }))).toEqual({
      label: "Not posted (test)",
      tone: "waiting",
    });
    expect(eventStatus(job({ status: "FAILED" }))).toEqual({ label: "Failed", tone: "failed" });
    expect(eventStatus(ghost())).toEqual({ label: "Planned", tone: "planned" });
  });

  it("names a chip by client, platform, time, state and title", () => {
    expect(eventLabel(job(), "19:00")).toBe(
      "Qahwa Co · Instagram · 19:00 · Scheduled · Iced cardamom, in two seconds",
    );
    expect(eventLabel(job(), null)).toBe(
      "Qahwa Co · Instagram · moving · Scheduled · Iced cardamom, in two seconds",
    );
    expect(eventLabel(ghost(), null)).toBe("Qahwa Co · Facebook · planned · p2");
  });
});

describe("placing items", () => {
  it("puts each item on its client-local day", () => {
    const items = [job(), ghost(), job({ id: "job-2", date: "2026-10-02" })];
    const byDay = placeItems(items, []);
    expect(byDay.get("2026-10-01")?.map((entry) => entry.item.id)).toEqual([
      "job-1",
      "ghost:post-2:FACEBOOK",
    ]);
    expect(byDay.get("2026-10-02")?.map((entry) => entry.moving)).toEqual([false]);
  });

  it("draws a job being moved on its target day, after that day's items", () => {
    const items = [job(), job({ id: "job-2", date: "2026-10-05" })];
    const byDay = placeItems(items, [
      { jobId: "job-1", date: "2026-10-04" },
      { jobId: "job-1", date: "2026-10-05" },
    ]);
    expect(byDay.get("2026-10-01")).toBeUndefined();
    expect(byDay.get("2026-10-04")).toBeUndefined();
    expect(byDay.get("2026-10-05")?.map((entry) => [entry.item.id, entry.moving])).toEqual([
      ["job-2", false],
      ["job-1", true],
    ]);
  });

  it("never moves a ghost", () => {
    const byDay = placeItems([ghost()], [{ jobId: "ghost:post-2:FACEBOOK", date: "2026-10-09" }]);
    expect(byDay.get("2026-10-01")).toHaveLength(1);
  });
});

describe("by client", () => {
  it("folds a day into one chip per client, in the order they first appear", () => {
    const byDay = placeItems(
      [
        job(),
        job({ id: "job-2", clientId: "client-2", clientName: "Atlas Gym" }),
        ghost(),
        ghost({ id: "ghost:post-9:INSTAGRAM", clientId: "client-3", clientName: "Cedar" }),
      ],
      [{ jobId: "job-2", date: "2026-10-01" }],
    );
    expect(clientChips(byDay.get("2026-10-01") ?? [])).toEqual([
      { clientId: "client-1", clientName: "Qahwa Co", count: 2, plannedOnly: false, moving: false },
      { clientId: "client-3", clientName: "Cedar", count: 1, plannedOnly: true, moving: false },
      { clientId: "client-2", clientName: "Atlas Gym", count: 1, plannedOnly: false, moving: true },
    ]);
    expect(clientChips([])).toEqual([]);
  });

  it("gives each client a stable tone", () => {
    expect(clientTone("client-1")).toBe(clientTone("client-1"));
    expect(clientTone("client-1")).toMatch(/^bg-/);
  });
});

describe("withJob", () => {
  const range: CalendarResponse = {
    from: "2026-09-28",
    to: "2026-11-01",
    items: [
      job(),
      ghost(),
      job({ id: "job-3", date: "2026-10-03", scheduledFor: "2026-10-03T15:00:00.000Z" }),
    ],
  };

  it("moves the job to its new day and time, keeping the API's order", () => {
    const moved = withJob(range, publishJob());
    expect(moved.items.map((item) => item.id)).toEqual(["ghost:post-2:FACEBOOK", "job-1", "job-3"]);
    expect(moved.items[1]).toMatchObject({
      date: "2026-10-03",
      scheduledFor: "2026-10-03T09:00:00.000Z",
      slotSource: "optimizer",
      slotReason: "Best free hour that day",
      title: "Iced cardamom, in two seconds",
    });
  });

  it("drops a job that moved out of the range, or was cancelled", () => {
    expect(withJob(range, publishJob({ date: "2026-11-02" })).items).toHaveLength(2);
    expect(withJob(range, publishJob({ status: "CANCELLED" })).items).toHaveLength(2);
  });

  it("leaves a range without the job alone", () => {
    expect(withJob(range, publishJob({ id: "elsewhere" }))).toBe(range);
  });
});

function proposal(overrides: Partial<CalendarProposalItem> = {}): CalendarProposalItem {
  return {
    kind: "proposal",
    id: "sp-1",
    variantId: "variant-3",
    postId: "post-3",
    campaignId: "campaign-1",
    clientId: "client-1",
    clientName: "Qahwa Co",
    platform: "INSTAGRAM",
    postType: "STATIC",
    date: "2026-10-01",
    timezone: "Asia/Riyadh",
    title: "Cold brew at noon",
    thumbUrl: null,
    // 12:00 in Riyadh: before the 19:00 job that day
    slotStart: "2026-10-01T09:00:00.000Z",
    version: 2,
    slotSource: "publisher",
    reason: "Lunchtime",
    confidence: "LOW",
    confidenceNote: "None of this client's Instagram posts has been measured yet.",
    createdBy: null,
    ...overrides,
  };
}

describe("suggested times (milestone 7)", () => {
  it("reads Suggested, never Scheduled, and is never moved, retried or cancelled here", () => {
    const item = proposal();
    expect(isProposal(item)).toBe(true);
    expect(eventStatus(item)).toEqual({ label: "Suggested", tone: "suggested" });
    expect(isReschedulable(item)).toBe(false);
    expect(isCancellable(item)).toBe(false);
    expect(isRetryable(item)).toBe(false);
    expect(liveUrlOf(item)).toBeNull();
  });

  it("names its chip as waiting for approval, at its client-local time", () => {
    const time = eventTime(proposal().slotStart, "Asia/Riyadh", "Asia/Riyadh").local;
    expect(time).toBe("12:00");
    expect(eventLabel(proposal(), time)).toBe(
      "Qahwa Co · Instagram · 12:00 · suggested, waiting for approval · Cold brew at noon",
    );
  });

  it("has a time like a job, unlike a ghost", () => {
    expect(itemTime(proposal())).toBe("2026-10-01T09:00:00.000Z");
    expect(itemTime(job())).toBe("2026-10-01T16:00:00.000Z");
    expect(itemTime(ghost())).toBeNull();
  });

  it("is counted for the publishing plan, and kept out of Up next", () => {
    const items = [job(), proposal(), proposal({ id: "sp-2" }), ghost()];
    expect(suggestedCount(items)).toBe(2);
    expect(upNext(items, Date.parse("2026-09-30T00:00:00.000Z"), 5).map((item) => item.id)).toEqual(
      ["job-1"],
    );
  });

  it("keeps the day's order when a job moves: timed items by time, ghosts last", () => {
    const range: CalendarResponse = {
      from: "2026-09-28",
      to: "2026-11-08",
      items: [proposal(), job(), ghost()],
    };
    // 10:00 Riyadh: now ahead of the 12:00 suggestion
    const moved = withJob(
      range,
      publishJob({ date: "2026-10-01", scheduledFor: "2026-10-01T07:00:00.000Z" }),
    );
    expect(moved.items.map((item) => item.id)).toEqual(["job-1", "sp-1", "ghost:post-2:FACEBOOK"]);
  });

  it("explains every look in the legend, Suggested apart from Scheduled", () => {
    expect(CALENDAR_LEGEND.map((entry) => entry.label)).toEqual([
      "Planned",
      "Suggested",
      "Scheduled",
      "Live",
      "Not posted (test)",
      "Failed",
      "Test",
    ]);
    // The Test tag is said true of every test run, scheduled or done.
    expect(CALENDAR_LEGEND.at(-1)?.note).toBe("A test run: nothing is posted on the account");
  });

  it("puts every item in the state its legend sample draws, each told apart from the rest", () => {
    expect(calendarState(ghost())).toBe("planned");
    expect(calendarState(proposal())).toBe("suggested");
    expect(calendarState(job({ status: "SCHEDULED" }))).toBe("scheduled");
    expect(calendarState(job({ status: "SCHEDULED", dryRun: true }))).toBe("scheduled");
    expect(calendarState(job({ status: "QUEUED" }))).toBe("working");
    expect(calendarState(job({ status: "PUBLISHING" }))).toBe("working");
    expect(calendarState(job({ status: "PUBLISHED", dryRun: false }))).toBe("live");
    expect(calendarState(job({ status: "PUBLISHED", dryRun: true }))).toBe("not-posted");
    expect(calendarState(job({ status: "FAILED" }))).toBe("failed");
    expect(calendarState(job({ status: "CANCELLED" }))).toBe("cancelled");

    // The six looks of the legend: a chip draws its state's surface and mark, the sample the same,
    // and no two of them look alike (a Scheduled test run is not a Not posted one).
    const looks = CALENDAR_LEGEND.flatMap((entry) =>
      entry.id === "test-tag"
        ? []
        : [`${STATE_SURFACE[entry.id]} | ${JSON.stringify(STATE_MARK[entry.id])}`],
    );
    expect(looks).toHaveLength(6);
    expect(new Set(looks).size).toBe(6);
    expect(STATE_SURFACE.scheduled).not.toBe(STATE_SURFACE["not-posted"]);
    // Told apart by the mark's shape, not only its colour.
    expect(STATE_MARK.scheduled?.shape).toBe("clock");
    expect(STATE_MARK["not-posted"]?.shape).toBe("crossed");
  });

  it("says a chip's state in words on hover, before its time, platform and title", () => {
    const time = eventTime("2026-11-11T08:00:00.000Z", "Asia/Riyadh", "Asia/Riyadh");
    expect(chipTitle(job({ status: "SCHEDULED" }), time)).toBe(
      `Scheduled · 11:00 Instagram · Iced cardamom, in two seconds\n${time.tooltip}`,
    );
    expect(chipTitle(job({ status: "PUBLISHED", dryRun: true }), time)).toMatch(
      /^Not posted \(test\) · 11:00 Instagram · /,
    );
    expect(chipTitle(proposal(), time)).toMatch(/^Suggested · 11:00 Instagram · /);
    expect(chipTitle(ghost(), null)).toBe("Planned · Facebook · p2");
  });
});
