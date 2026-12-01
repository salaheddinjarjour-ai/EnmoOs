import { describe, expect, it } from "vitest";
import { AI_LOOK_NEGATIVE_TERMS, STOCK_PHRASES } from "@enmo/shared";
import {
  ADAPTER_SYSTEM_PROMPT,
  ANALYST_SYSTEM_PROMPT,
  COPYWRITER_SYSTEM_PROMPT,
  MANAGER_INTAKE_SYSTEM_PROMPT,
  MANAGER_PLAN_SYSTEM_PROMPT,
  MANAGER_QA_SYSTEM_PROMPT,
  PUBLISHER_SYSTEM_PROMPT,
  STRATEGIST_SYSTEM_PROMPT,
  VISUAL_DIRECTOR_DIRECT_SYSTEM_PROMPT,
  VISUAL_DIRECTOR_REVIEW_SYSTEM_PROMPT,
} from "../src";

const ALL = [
  ADAPTER_SYSTEM_PROMPT,
  ANALYST_SYSTEM_PROMPT,
  COPYWRITER_SYSTEM_PROMPT,
  MANAGER_INTAKE_SYSTEM_PROMPT,
  MANAGER_PLAN_SYSTEM_PROMPT,
  MANAGER_QA_SYSTEM_PROMPT,
  PUBLISHER_SYSTEM_PROMPT,
  STRATEGIST_SYSTEM_PROMPT,
  VISUAL_DIRECTOR_DIRECT_SYSTEM_PROMPT,
  VISUAL_DIRECTOR_REVIEW_SYSTEM_PROMPT,
];

describe("house style", () => {
  it("frames every agent plainly: no slogans, no persona", () => {
    for (const prompt of ALL) {
      expect(prompt).not.toMatch(/every pixel has intent|the arsenal|cinematic and intentional/i);
      expect(prompt).toContain("No filler, no hype.");
    }
  });

  it("tells whoever writes for the audience, and the QA that checks it, to sound like a person", () => {
    for (const prompt of [
      COPYWRITER_SYSTEM_PROMPT,
      STRATEGIST_SYSTEM_PROMPT,
      MANAGER_QA_SYSTEM_PROMPT,
    ]) {
      expect(prompt).toContain("## Write like a person, not a model");
      for (const phrase of STOCK_PHRASES) expect(prompt).toContain(phrase);
      expect(prompt).toContain("No em dashes");
    }
    expect(MANAGER_QA_SYSTEM_PROMPT).toMatch(
      /a stock phrase, an em dash or an unsupported claim is a concrete issue/,
    );
  });

  it("steers the Visual Director away from the generated look", () => {
    expect(VISUAL_DIRECTOR_DIRECT_SYSTEM_PROMPT).toContain("Make it look shot by people");
    for (const term of AI_LOOK_NEGATIVE_TERMS)
      expect(VISUAL_DIRECTOR_DIRECT_SYSTEM_PROMPT).toContain(term);
  });

  it("asks for plain photographic prompts, never measurements, colour codes or named lettering", () => {
    expect(VISUAL_DIRECTOR_DIRECT_SYSTEM_PROMPT).toContain("One paragraph of 40 to 90 words");
    expect(VISUAL_DIRECTOR_DIRECT_SYSTEM_PROMPT).toContain("Never write percentages");
    expect(VISUAL_DIRECTOR_DIRECT_SYSTEM_PROMPT).toContain("naming a thing is how they draw it");
    expect(VISUAL_DIRECTOR_DIRECT_SYSTEM_PROMPT).toContain('Colour codes stay in "consistency"');
  });
});
