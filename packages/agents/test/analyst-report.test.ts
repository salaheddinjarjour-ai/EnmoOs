import { describe, expect, it } from "vitest";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { ReportOutput, validateReport, type ReportInput } from "@enmo/shared";
import { AgentEscalation, MockLlm, analystReport, getAgentDefinition, runAgent } from "../src";
import { recordingHooks } from "./fixtures";

const FIGURES = {
  variants: 0,
  measured: 0,
  views: 0,
  reach: 0,
  likes: 0,
  comments: 0,
  shares: 0,
  saves: 0,
  engagements: 0,
  engagementRate: null,
  vsBaseline: null,
};

function reportInput(overrides: Partial<ReportInput> = {}): ReportInput {
  return {
    client: {
      id: "client_barada",
      name: "Barada Pack",
      timezone: "Asia/Riyadh",
      bannedWords: ["cheap"],
    },
    periodStart: "2026-09-01",
    periodEnd: "2026-09-30",
    timezone: "Asia/Riyadh",
    totals: {
      ...FIGURES,
      posts: 4,
      variants: 8,
      measured: 6,
      views: 12_400,
      reach: 8_100,
      likes: 540,
      comments: 60,
      shares: 40,
      saves: 20,
      engagements: 660,
      engagementRate: 0.081,
      vsBaseline: 1.8,
    },
    byPlatform: [
      {
        ...FIGURES,
        platform: "INSTAGRAM",
        variants: 4,
        measured: 3,
        vsBaseline: 2.1,
        baselineRate: 0.04,
      },
      {
        ...FIGURES,
        platform: "TIKTOK",
        variants: 4,
        measured: 3,
        vsBaseline: 1.5,
        baselineRate: 0.05,
      },
    ],
    byType: [{ ...FIGURES, type: "REEL", variants: 8, measured: 6, vsBaseline: 1.8 }],
    topPosts: [
      {
        title: "The box that folds itself",
        type: "REEL",
        platform: "INSTAGRAM",
        publishedAt: "2026-09-12T08:00:00.000Z",
        liveUrl: null,
        views: 5_000,
        reach: 3_000,
        engagements: 300,
        engagementRate: 0.1,
        vsBaseline: 2.5,
      },
    ],
    ...overrides,
  };
}

async function write(input: ReportInput, faults: string | null = null) {
  return runAgent(analystReport, input, { llm: new MockLlm({ faults }), ...recordingHooks() });
}

describe("ANALYST.report", () => {
  it("is registered with the client's banned words and a strict output schema", () => {
    expect(getAgentDefinition("ANALYST.report")).toBe(analystReport);
    expect(analystReport.promptVersion).toMatch(/^analyst\.report\.v2\./);
    expect(analystReport.brandBlock(reportInput())).toBe(
      ["# Client brand: Barada Pack", "", "## Banned words: never use", "- cheap"].join("\n"),
    );
    expect(zodOutputFormat(ReportOutput).schema).toMatchObject({
      type: "object",
      additionalProperties: false,
    });
  });

  it("puts the numbers, and only the numbers, in the user turn", () => {
    const message = analystReport.userMessage(reportInput()) as string;
    expect(message).toContain("Period: 2026-09-01 to 2026-09-30 (time zone Asia/Riyadh).");
    expect(message).toContain("4 posts published, 8 variants, 6 measured.");
    expect(message).toContain("Instagram (usual rate 4.00%)");
    expect(message).toContain("The box that folds itself | REEL | Instagram | 2026-09-12");
    expect(message).not.toMatch(/cost|budget|prompt/i);
  });

  it("MockLlm writes a summary from the figures it was given", async () => {
    const { output, attempts } = await write(reportInput());
    expect(attempts).toBe(1);
    expect(validateReport(reportInput(), output)).toEqual([]);
    expect(output.summary).toContain(
      "Barada Pack published 4 posts between 2026-09-01 and 2026-09-30",
    );
    expect(output.summary).toContain("12,400 views");
    expect(output.summary).toContain("1.8 times the account's usual rate");
    expect(output.summary).toContain('"The box that folds itself" on Instagram, at 2.5 times');
    // A client reads this: platform posts, not "versions".
    expect(output.summary).toContain("counted as 8 platform posts across");
    expect(output.summary).toContain("Results for 2 platform posts are still coming in");
  });

  it("is deterministic and never invents a figure for an empty period", async () => {
    const empty = reportInput({
      totals: { ...FIGURES, posts: 0 },
      byPlatform: [],
      byType: [],
      topPosts: [],
    });
    const first = (await write(empty)).output.summary;
    expect((await write(empty)).output.summary).toBe(first);
    expect(first).toBe("Barada Pack had no posts published between 2026-09-01 and 2026-09-30.");
  });

  it("retries a reply that breaks the contract, then escalates", async () => {
    const once = await write(reportInput(), "ANALYST.report:invalid*1");
    expect(once.attempts).toBe(2);
    await expect(write(reportInput(), "ANALYST.report:invalid*3")).rejects.toBeInstanceOf(
      AgentEscalation,
    );
  });
});
