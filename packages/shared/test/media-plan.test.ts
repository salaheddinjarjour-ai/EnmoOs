import { describe, expect, it } from "vitest";
import {
  CreateMediaPlanRequest,
  MEDIA_PLAN_LIMITS,
  MediaPlanBody,
  MediaPlanOutput,
  ReviseMediaPlanRequest,
  applyAccountsFor,
  csvText,
  formatKpiTarget,
  formatMinor,
  isRevisionRequest,
  mediaPlanApprovalBlock,
  mediaPlanCsv,
  requestWithFeedback,
  sharePercent,
  validateMediaPlan,
  type MediaPlanInput,
  type MediaPlanOutput as MediaPlanOutputType,
} from "../src";

function input(overrides: Partial<MediaPlanInput> = {}): MediaPlanInput {
  return {
    brand: {
      clientId: "c1",
      name: "Qahwa Co",
      timezone: "Asia/Dubai",
      brandVoice: "",
      bannedWords: ["cheap"],
      visualStyle: {} as MediaPlanInput["brand"]["visualStyle"],
      platforms: ["INSTAGRAM", "TIKTOK"],
    },
    brief: {
      clientId: "c1",
      title: "Ramadan",
      objective: "Awareness for the iced line.",
      productFocus: null,
      audience: null,
      keyMessages: [],
      platforms: ["INSTAGRAM", "TIKTOK"],
      postCount: 2,
      postMix: [{ type: "REEL", count: 2 }],
      window: { start: "2027-03-01", end: "2027-03-30" },
      cadenceNotes: null,
      constraints: [],
      assumptions: [],
    },
    posts: [
      {
        ref: "p1",
        type: "REEL",
        platforms: ["INSTAGRAM", "TIKTOK"],
        targetDate: "2027-03-05",
        angle: "Iced evenings",
        hook: null,
        pillar: null,
        targetHookSec: null,
        minHookSec: null,
        instructions: null,
      },
    ],
    totalBudgetMinor: 100_000,
    currency: "USD",
    request: "",
    version: 1,
    previous: null,
    ...overrides,
  };
}

function output(overrides: Partial<MediaPlanOutputType> = {}): MediaPlanOutputType {
  return {
    summary: "Most of the money goes to Instagram.",
    goal: "AWARENESS",
    objective: "Get the iced line seen.",
    platforms: [
      {
        platform: "INSTAGRAM",
        budgetMinor: 60_000,
        reason: "The strongest posts are there.",
        audiences: [{ name: "Broad", kind: "BROAD", description: "Adults in Dubai." }],
        placements: ["Instagram Reels"],
        flightStart: "2027-03-01",
        flightEnd: "2027-03-30",
        kpi: { metric: "REACH", target: 70_000 },
      },
      {
        platform: "TIKTOK",
        budgetMinor: 40_000,
        reason: "Younger viewers.",
        audiences: [{ name: "Interest", kind: "INTEREST", description: "Coffee fans." }],
        placements: ["TikTok For You feed"],
        flightStart: "2027-03-05",
        flightEnd: "2027-03-30",
        kpi: { metric: "CTR", target: 1.2 },
      },
    ],
    boostedPosts: [{ postRef: "p1", platform: "INSTAGRAM", budgetMinor: 20_000, reason: "Fits." }],
    tests: [
      {
        name: "Hook",
        platform: "TIKTOK",
        hypothesis: "Product first wins.",
        variable: "The first seconds",
        variants: ["Product", "Person"],
        budgetMinor: 5_000,
        successMeasure: "Lower cost per result after three days.",
      },
    ],
    adCopy: [
      {
        postRef: "p1",
        platform: "INSTAGRAM",
        variants: [
          {
            headline: "Iced evenings",
            primaryText: "Cold, slow, ready.",
            callToAction: "Learn more",
          },
        ],
      },
    ],
    assumptions: ["Targets are planning figures."],
    ...overrides,
  };
}

const paths = (issues: { path: string }[]) => issues.map((issue) => issue.path);

describe("validateMediaPlan", () => {
  it("accepts a plan whose split adds up and whose dates sit in the window", () => {
    expect(validateMediaPlan(input(), output())).toEqual([]);
  });

  it("rejects a split that is a cent short or over, and says by how much", () => {
    const short = output();
    short.platforms[1]!.budgetMinor = 39_999;
    const [issue] = validateMediaPlan(input(), short);
    expect(issue?.path).toBe("platforms");
    expect(issue?.message).toContain("999.99 USD but the budget is 1,000.00 USD");
    expect(issue?.message).toContain("difference 0.01 USD");

    const over = output();
    over.platforms[0]!.budgetMinor = 60_001;
    expect(paths(validateMediaPlan(input(), over))).toEqual(["platforms"]);
  });

  it("rejects zero and negative amounts anywhere", () => {
    const bad = output();
    bad.platforms[0]!.budgetMinor = 0;
    bad.platforms[1]!.budgetMinor = 100_000;
    bad.boostedPosts[0]!.budgetMinor = -5;
    bad.tests[0]!.budgetMinor = 0;
    bad.platforms[0]!.kpi.target = -1;
    expect(paths(validateMediaPlan(input(), bad))).toEqual(
      expect.arrayContaining([
        "platforms[0].budgetMinor",
        "platforms[0].kpi.target",
        "boostedPosts[0].budgetMinor",
        "tests[0].budgetMinor",
      ]),
    );
  });

  it("rejects a platform the client has not enabled, and a platform listed twice", () => {
    const bad = output();
    bad.platforms[1]!.platform = "FACEBOOK";
    expect(validateMediaPlan(input(), bad).map((issue) => issue.message)).toContain(
      "FACEBOOK is not enabled for this client; use only: INSTAGRAM, TIKTOK.",
    );
    const twice = output();
    twice.platforms[1]!.platform = "INSTAGRAM";
    expect(paths(validateMediaPlan(input(), twice))).toContain("platforms[1].platform");
  });

  it("rejects flights outside the campaign window or backwards", () => {
    const early = output();
    early.platforms[0]!.flightStart = "2027-02-28";
    const late = output();
    late.platforms[1]!.flightEnd = "2027-03-31";
    const backwards = output();
    backwards.platforms[0]!.flightStart = "2027-03-20";
    backwards.platforms[0]!.flightEnd = "2027-03-10";
    expect(paths(validateMediaPlan(input(), early))).toEqual(["platforms[0].flightStart"]);
    expect(paths(validateMediaPlan(input(), late))).toEqual(["platforms[1].flightStart"]);
    expect(paths(validateMediaPlan(input(), backwards))).toContain("platforms[0].flightEnd");
  });

  it("rejects a percentage target above 100", () => {
    const bad = output();
    bad.platforms[1]!.kpi.target = 120;
    expect(paths(validateMediaPlan(input(), bad))).toEqual(["platforms[1].kpi.target"]);
  });

  it("checks boosted posts against the campaign, their platforms and the flight", () => {
    const bad = output({
      boostedPosts: [
        { postRef: "p9", platform: "INSTAGRAM", budgetMinor: 1, reason: "x" },
        { postRef: "p1", platform: "FACEBOOK", budgetMinor: 1, reason: "x" },
      ],
      adCopy: [],
    });
    const messages = validateMediaPlan(input(), bad).map((issue) => issue.message);
    expect(messages).toContain("p9 is not a post of this campaign.");
    expect(messages).toContain("p1 is not published on FACEBOOK.");
    expect(messages).toContain(
      "FACEBOOK has no budget in the split, so a post cannot be boosted there.",
    );

    const after = output();
    after.platforms[0]!.flightEnd = "2027-03-04";
    expect(validateMediaPlan(input(), after).map((issue) => issue.message)).toContain(
      "p1 goes out on 2027-03-05, after the INSTAGRAM flight ends (2027-03-04).",
    );
  });

  it("rejects boosts and tests that cost more than their platform's budget", () => {
    const bad = output();
    bad.boostedPosts[0]!.budgetMinor = 58_000;
    bad.tests = [{ ...bad.tests[0]!, platform: "INSTAGRAM", budgetMinor: 3_000 }];
    const [issue] = validateMediaPlan(input(), bad);
    expect(issue?.message).toContain("Boosts and tests on INSTAGRAM come to 610.00 USD");
    expect(issue?.message).toContain("more than its budget of 600.00 USD");
  });

  it("wants ad copy for exactly the boosted posts, within the platforms' limits", () => {
    const missing = output({ adCopy: [] });
    expect(validateMediaPlan(input(), missing).map((issue) => issue.message)).toEqual([
      "p1 is boosted on INSTAGRAM but has no ad copy.",
    ]);

    const extra = output();
    extra.adCopy.push({ ...extra.adCopy[0]!, platform: "TIKTOK" });
    expect(paths(validateMediaPlan(input(), extra))).toEqual(["adCopy[1]"]);

    const long = output();
    long.adCopy[0]!.variants[0]!.headline = "h".repeat(MEDIA_PLAN_LIMITS.headlineMax + 1);
    long.adCopy[0]!.variants[0]!.primaryText = "t".repeat(MEDIA_PLAN_LIMITS.primaryTextMax + 1);
    expect(paths(validateMediaPlan(input(), long))).toEqual([
      "adCopy[0].variants[0].headline",
      "adCopy[0].variants[0].primaryText",
    ]);
  });

  it("rejects the client's banned words wherever they appear", () => {
    const bad = output();
    bad.tests[0]!.hypothesis = "A Cheap look wins.";
    const [issue] = validateMediaPlan(input(), bad);
    expect(issue?.path).toBe("tests[0].hypothesis");
    expect(issue?.message).toContain('banned word "cheap"');
  });

  it("keeps the summary short", () => {
    const bad = output({ summary: "s".repeat(MEDIA_PLAN_LIMITS.summaryMax + 1) });
    expect(paths(validateMediaPlan(input(), bad))).toEqual(["summary"]);
  });
});

describe("media plan requests", () => {
  const base = { campaignId: "c1", totalBudgetMinor: 500_000, currency: "USD" };

  it("takes a whole budget in minor units, a supported currency and a short request", () => {
    expect(CreateMediaPlanRequest.safeParse(base).success).toBe(true);
    expect(CreateMediaPlanRequest.parse({ ...base, request: "  Dubai only  " }).request).toBe(
      "Dubai only",
    );
    for (const bad of [
      { totalBudgetMinor: 0 },
      { totalBudgetMinor: -100 },
      { totalBudgetMinor: 10.5 },
      { totalBudgetMinor: MEDIA_PLAN_LIMITS.budgetMaxMinor + 1 },
      { currency: "KWD" },
      { currency: "usd" },
      { request: "x".repeat(MEDIA_PLAN_LIMITS.requestMax + 1) },
    ]) {
      expect(CreateMediaPlanRequest.safeParse({ ...base, ...bad }).success).toBe(false);
    }
  });

  it("needs feedback to revise a plan", () => {
    expect(ReviseMediaPlanRequest.safeParse({ feedback: "  " }).success).toBe(false);
    expect(ReviseMediaPlanRequest.parse({ feedback: " More on TikTok " }).feedback).toBe(
      "More on TikTok",
    );
  });

  it("appends feedback to the request and recognises a revision", () => {
    expect(isRevisionRequest("Dubai only.")).toBe(false);
    const text = requestWithFeedback("Dubai only.", 2, " Less on Instagram. ");
    expect(text).toBe("Dubai only.\n\nChanges asked for after version 2:\nLess on Instagram.");
    expect(isRevisionRequest(text)).toBe(true);
    expect(requestWithFeedback("", 1, "Cheaper")).toBe(
      "Changes asked for after version 1:\nCheaper",
    );
  });
});

describe("approval and accounts", () => {
  it("lets someone other than the requester approve a plan that is waiting", () => {
    const plan = { status: "PROPOSED" as const, requestedBy: { id: "u1" } };
    expect(mediaPlanApprovalBlock(plan, "u2")).toBeNull();
    expect(mediaPlanApprovalBlock(plan, "u1")).toBe(
      "You asked for this plan, so someone else has to approve it.",
    );
    for (const status of ["DRAFTING", "APPROVED", "SUPERSEDED", "FAILED"] as const) {
      expect(mediaPlanApprovalBlock({ ...plan, status }, "u2")).toMatch(/waiting for approval/);
    }
    expect(mediaPlanApprovalBlock({ status: "PROPOSED", requestedBy: null }, "u1")).toBeNull();
  });

  it("shows only the accounts the client saved for the platforms in the plan", () => {
    const connections = { metaAdAccountId: "act_123", tiktokAdvertiserId: "12345678" };
    expect(applyAccountsFor(["INSTAGRAM", "FACEBOOK", "TIKTOK"], connections)).toEqual([
      { platform: "INSTAGRAM", service: "Meta ad account", accountId: "act_123" },
      { platform: "FACEBOOK", service: "Meta ad account", accountId: "act_123" },
      { platform: "TIKTOK", service: "TikTok advertiser", accountId: "12345678" },
    ]);
    expect(applyAccountsFor(["TIKTOK"], { metaAdAccountId: "act_123" })).toEqual([]);
    expect(applyAccountsFor(["INSTAGRAM"], {})).toEqual([]);
  });
});

describe("display and export", () => {
  it("formats money and targets in the metric's own unit", () => {
    expect(formatMinor(123_456, "AED")).toBe("1,234.56 AED");
    expect(formatKpiTarget({ metric: "REACH", target: 70_000 }, "USD")).toBe("70,000");
    expect(formatKpiTarget({ metric: "CTR", target: 1.2 }, "USD")).toBe("1.2%");
    expect(formatKpiTarget({ metric: "CPC", target: 0.6 }, "USD")).toBe("0.60 USD");
    expect(formatKpiTarget({ metric: "ROAS", target: 3 }, "USD")).toBe("3 times");
    expect(sharePercent(60_000, 100_000)).toBe("60%");
    expect(sharePercent(1, 0)).toBe("0%");
  });

  it("shows a share that isn't whole with its decimal, so the column still adds up", () => {
    // 1,562.50 and 937.50 of 2,500.00 read as 63% and 38% (101%) when each was rounded alone.
    expect(sharePercent(156_250, 250_000)).toBe("62.5%");
    expect(sharePercent(93_750, 250_000)).toBe("37.5%");
    expect(sharePercent(1, 3)).toBe("33.3%");
    expect(sharePercent(250_000, 250_000)).toBe("100%");
  });

  it("exports one row per line item, with budgets as plain numbers", () => {
    const csv = mediaPlanCsv({
      version: 2,
      currency: "USD",
      totalBudgetMinor: 100_000,
      summary: "Most goes to Instagram.",
      plan: MediaPlanBody.parse(output()),
    });
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe("Section,Platform,Item,Budget,Currency,Start,End,Detail");
    expect(lines[1]).toBe(
      "Plan,,Version 2: Awareness,1000.00,USD,,,Get the iced line seen. Most goes to Instagram.",
    );
    expect(lines.filter((line) => line.startsWith("Platform,"))).toHaveLength(2);
    expect(lines[2]).toBe(
      'Platform,Instagram,"Target Reach: 70,000",600.00,USD,2027-03-01,2027-03-30,The strongest posts are there. Placements: Instagram Reels.',
    );
    expect(csv).toContain("Boosted post,Instagram,p1,200.00,USD,,,Fits.");
    expect(csv).toContain(
      'Ad copy,Instagram,p1 option 1,,,,,"Iced evenings | Cold, slow, ready. | Learn more"',
    );
    expect(lines.at(-1)).toBe("Assumption,,,,,,,Targets are planning figures.");
  });

  it("quotes cells and defuses anything a spreadsheet would run", () => {
    expect(csvText("plain")).toBe("plain");
    expect(csvText('say "hi", then go')).toBe('"say ""hi"", then go"');
    expect(csvText('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvText("+1 more")).toBe("'+1 more");
    expect(csvText("-5 off")).toBe("'-5 off");
    expect(csvText("@home")).toBe("'@home");
  });

  it("parses the schema the model answers with", () => {
    expect(MediaPlanOutput.safeParse(output()).success).toBe(true);
    expect(MediaPlanOutput.safeParse({ ...output(), platforms: [] }).success).toBe(false);
  });
});
