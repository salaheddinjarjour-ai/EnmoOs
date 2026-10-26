import { describe, expect, it } from "vitest";
import {
  defaultContractTitle,
  escapeMarkdown,
  longDate,
  nextContractNumber,
  renderContractBody,
  suggestedTerm,
  unfilledPlaceholders,
  type ContractTemplateInput,
} from "./contract-template";

const input: ContractTemplateInput = {
  number: "ENMO-2026-0007",
  clientName: "Barada Pack",
  campaignName: "Ramadan iced line",
  objective: "Push the iced line through Ramadan evenings",
  deliverables: [
    { type: "REEL", platforms: ["INSTAGRAM", "TIKTOK"], targetDate: "2027-02-12" },
    { type: "STATIC", platforms: ["INSTAGRAM"], targetDate: "2027-02-10" },
    { type: "STATIC", platforms: ["INSTAGRAM", "FACEBOOK", "TIKTOK"], targetDate: "2027-02-20" },
  ],
  currency: "USD",
  amountMinor: 250000,
  startsOn: "2027-02-08",
  endsOn: "2027-03-09",
};

describe("nextContractNumber", () => {
  it("starts a year at 0001 and counts on from the highest so far", () => {
    expect(nextContractNumber(2026, null)).toBe("ENMO-2026-0001");
    expect(nextContractNumber(2026, "ENMO-2026-0007")).toBe("ENMO-2026-0008");
    expect(nextContractNumber(2026, "ENMO-2026-0099")).toBe("ENMO-2026-0100");
  });

  it("restarts when the latest number is from another year", () => {
    expect(nextContractNumber(2027, "ENMO-2026-0412")).toBe("ENMO-2027-0001");
  });
});

describe("longDate", () => {
  it("writes the month out", () => {
    expect(longDate("2027-02-08")).toBe("8 February 2027");
    expect(longDate("2026-12-31")).toBe("31 December 2026");
  });
});

describe("suggestedTerm", () => {
  it("prefers the brief's window, else the plan's first and last day", () => {
    expect(suggestedTerm({ start: "2027-02-01", end: "2027-03-01" }, input.deliverables)).toEqual({
      startsOn: "2027-02-01",
      endsOn: "2027-03-01",
    });
    expect(suggestedTerm(null, input.deliverables)).toEqual({
      startsOn: "2027-02-10",
      endsOn: "2027-02-20",
    });
    expect(suggestedTerm(null, [])).toEqual({ startsOn: null, endsOn: null });
  });
});

describe("renderContractBody", () => {
  it("fills the client, the number, the deliverables, the dates and the fee", () => {
    const body = renderContractBody(input);
    expect(body).toContain("# Service agreement");
    expect(body).toContain("**Agreement number:** ENMO-2026-0007");
    expect(body).toContain("**ENMO** (the agency) and **Barada Pack** (the client)");
    expect(body).toContain('the client\'s campaign "Ramadan iced line"');
    expect(body).toContain("Objective: Push the iced line through Ramadan evenings");
    expect(body).toContain("Platforms: Instagram, TikTok and Facebook");
    expect(body).toContain("- 1 reel\n- 2 static posts");
    expect(body).toContain("The fee for this work is **USD 2,500.00**.");
    expect(body).toContain("This agreement runs from 8 February 2027 to 9 March 2027.");
  });

  it("lists the schedule in date order, with where each post goes", () => {
    const schedule = renderContractBody(input).split("Planned schedule:")[1] ?? "";
    expect(schedule.indexOf("10 February 2027")).toBeLessThan(schedule.indexOf("12 February 2027"));
    expect(schedule).toContain("- 10 February 2027: static post for Instagram");
    expect(schedule).toContain("- 12 February 2027: reel for Instagram and TikTok");
    expect(schedule).toContain(
      "- 20 February 2027: static post for Instagram, Facebook and TikTok",
    );
  });

  it("summarises a plan too big to list", () => {
    const many = Array.from({ length: 45 }, (_, index) => ({
      type: "STATIC" as const,
      platforms: ["INSTAGRAM" as const],
      targetDate: `2027-03-${String((index % 28) + 1).padStart(2, "0")}`,
    }));
    const body = renderContractBody({ ...input, deliverables: many });
    expect(body).toContain("The 45 posts are planned between 1 March 2027 and 28 March 2027.");
    expect(body).not.toContain("- 1 March 2027:");
  });

  it("leaves marked gaps for what it can't know, and sending is blocked until they are filled", () => {
    const body = renderContractBody({
      ...input,
      campaignName: null,
      objective: null,
      deliverables: [],
      amountMinor: null,
      startsOn: null,
      endsOn: null,
    });
    expect(unfilledPlaceholders(body)).toEqual([
      "{{describe the services}}",
      "{{list the deliverables}}",
      "{{the fee}}",
    ]);
    expect(body).toContain("starts when the client accepts it");
    expect(unfilledPlaceholders(renderContractBody(input))).toEqual([]);
  });

  it("says when only the start is known", () => {
    expect(renderContractBody({ ...input, endsOn: null })).toContain(
      "starts on 8 February 2027 and continues until either side ends it in writing",
    );
  });

  it("keeps a client's name from becoming markup", () => {
    const body = renderContractBody({ ...input, clientName: "A*B_C **Co**\n# x" });
    expect(body).toContain("**A\\*B\\_C \\*\\*Co\\*\\* # x** (the client)");
  });

  it("is the same every time it is asked", () => {
    expect(renderContractBody(input)).toBe(renderContractBody({ ...input }));
  });
});

describe("small helpers", () => {
  it("escapes only what markdown would act on, on one line", () => {
    expect(escapeMarkdown("  a\n b *c* _d_ \\e ")).toBe("a b \\*c\\* \\_d\\_ \\\\e");
  });

  it("titles a contract after its campaign", () => {
    expect(defaultContractTitle("Ramadan iced line")).toBe("Service agreement: Ramadan iced line");
    expect(defaultContractTitle(null)).toBe("Service agreement");
  });
});
