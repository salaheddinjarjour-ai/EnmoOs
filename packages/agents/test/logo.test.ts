import { validateLogo } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { mockLogo } from "../src/llm/mock/logo";
import {
  LOGO_REFERRAL,
  MANAGER_INTAKE_SYSTEM_PROMPT,
  MANAGER_LOGO_SYSTEM_PROMPT,
} from "../src/prompts/index";

describe("logo ideas", () => {
  it("sends a logo out of the brief, word for word", () => {
    expect(MANAGER_INTAKE_SYSTEM_PROMPT).toContain(LOGO_REFERRAL);
    expect(LOGO_REFERRAL).toContain("Logo ideas");
  });

  it("tells the Manager to keep people out, and never leaves a template hole", () => {
    expect(MANAGER_LOGO_SYSTEM_PROMPT).toContain("No people at all");
    expect(MANAGER_LOGO_SYSTEM_PROMPT).not.toContain("${");
  });

  it("has a mock that keeps the contract, whatever the name", () => {
    for (const businessName of ["Layali Tea", "ليالي", "Man Coffee"]) {
      const input = { businessName, about: "", style: "" };
      expect(validateLogo(mockLogo(input), input)).toEqual([]);
    }
  });
});
