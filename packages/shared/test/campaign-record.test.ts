import { describe, expect, it } from "vitest";
import { summariseOutput } from "../src/index";

describe("what a finished task produced, in a line", () => {
  it("counts the strategy's pillars and angles and names the pillars", () => {
    const summary = summariseOutput("strategy", {
      pillars: [
        { name: "Signature range", description: "The drinks only we make." },
        { name: "Regulars", description: "The people who come every day." },
      ],
      angles: [
        {
          postRef: "p1",
          pillar: "Signature range",
          angle: "The iced oat latte, close up",
          hook: "Cold. Smooth. Ours.",
          hookType: "bold_claim",
          targetHookSec: null,
          rationale: "",
          learningIds: [],
        },
      ],
      appliedLearningIds: [],
    });
    expect(summary?.title).toBe("2 content pillars, 1 angle");
    expect(summary?.detail).toBe("Signature range · Regulars");
  });

  it("says what shape the copy is and opens with the caption's own words", () => {
    const base = {
      caption: "Cold brew,\nwarm evenings.",
      hashtags: [],
      cta: "",
      altText: "",
      platformCaptions: [],
      slides: null,
      onScreenText: null,
    };
    const video = summariseOutput("write", {
      ...base,
      script: {
        totalDurationSec: 14.6,
        hookTimestampSec: 0,
        hookText: "Cold.",
        scenes: [
          { index: 0, startSec: 0, durationSec: 7, voiceover: "", overlayText: "", visualNote: "" },
          {
            index: 1,
            startSec: 7,
            durationSec: 7.6,
            voiceover: "",
            overlayText: "",
            visualNote: "",
          },
        ],
      },
    });
    expect(video).toEqual({
      title: "Script: 2 scenes, 15 seconds",
      detail: "Cold brew, warm evenings.",
    });
    expect(summariseOutput("write", { ...base, script: null })?.title).toBe("Caption");
  });

  it("gives the check's verdict and its note to the reviewer", () => {
    expect(
      summariseOutput("qa", { verdict: "pass", issues: [], summaryForReviewer: "Reads well." }),
    ).toEqual({ title: "Checked: no issues found", detail: "Reads well." });
    const sentBack = summariseOutput("qa", {
      verdict: "revise",
      issues: [
        { target: "COPYWRITER", field: "caption", problem: "Too long", instruction: "Cut it" },
      ],
      summaryForReviewer: "",
    });
    expect(sentBack).toEqual({ title: "Checked: found 1 issue", detail: null });
  });

  it("says nothing about an output it can't read, and never throws", () => {
    for (const action of ["strategy", "write", "direct", "adapt", "qa"] as const) {
      expect(summariseOutput(action, null)).toBeNull();
      expect(summariseOutput(action, { anything: "else" })).toBeNull();
      expect(summariseOutput(action, "text")).toBeNull();
    }
  });

  it("cuts a long caption short", () => {
    const long = summariseOutput("write", {
      caption: "word ".repeat(200),
      hashtags: [],
      cta: "",
      altText: "",
      platformCaptions: [],
      script: null,
      slides: null,
      onScreenText: null,
    });
    expect(long?.detail?.length).toBeLessThanOrEqual(220);
    expect(long?.detail?.endsWith("…")).toBe(true);
  });
});
