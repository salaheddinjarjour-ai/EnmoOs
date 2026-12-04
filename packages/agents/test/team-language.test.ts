import { describe, expect, it } from "vitest";
import {
  AGENT_DEFINITIONS,
  LOGO_REFERRAL_AR,
  WEBSITE_REFERRAL_AR,
  promptVersionOf,
  renderTeamLanguageBlock,
  withTeamLanguage,
  type AgentDefinition,
  type AgentKey,
} from "../src";
import { z } from "zod";

const KEYS = Object.keys(AGENT_DEFINITIONS) as AgentKey[];

/** They already reply in the language the person wrote in, or write nothing the team reads. */
const WITHOUT = [
  "ADAPTER.adapt",
  "MANAGER.answer",
  "MANAGER.improve",
  "MANAGER.logo",
  "MANAGER.read",
  "MANAGER.steer",
];

/** Every property name anywhere in a JSON schema. */
function fieldsOf(schema: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(schema)) schema.forEach((item) => fieldsOf(item, found));
  else if (schema && typeof schema === "object") {
    for (const [key, value] of Object.entries(schema as Record<string, unknown>)) {
      if (key === "properties" && value && typeof value === "object") {
        Object.keys(value).forEach((name) => found.add(name));
      }
      fieldsOf(value, found);
    }
  }
  return found;
}

describe("what the agents write for a team that works in Arabic", () => {
  it("covers every action that writes something the team reads", () => {
    const without = KEYS.filter((key) => renderTeamLanguageBlock(key, "ar") === "");
    expect(without.sort()).toEqual(WITHOUT);
  });

  it("changes nothing in English", () => {
    for (const definition of Object.values(AGENT_DEFINITIONS)) {
      const any = definition as AgentDefinition<unknown, unknown>;
      expect(withTeamLanguage(any, "en")).toBe(any);
    }
  });

  it("names fields the action's reply really has", () => {
    for (const key of KEYS) {
      const block = renderTeamLanguageBlock(key, "ar");
      const listed = /Write these fields in Arabic: (.*)\.\n/.exec(block)?.[1];
      if (!listed) continue;
      const fields = fieldsOf(z.toJSONSchema(AGENT_DEFINITIONS[key]!.output));
      // Camel-cased words can only be field names: summaryForReviewer, pillarHint, visualNote…
      for (const name of listed.match(/\b[a-z]+[A-Z][A-Za-z]*\b/g) ?? []) {
        expect(fields, `${key}: ${name}`).toContain(name);
      }
    }
  });

  it("goes after the client's brand and leaves the frozen prompt alone", () => {
    const base = {
      ...AGENT_DEFINITIONS["MANAGER.plan"]!,
      brandBlock: () => "# Client brand: Barada",
    } as unknown as AgentDefinition<unknown, unknown>;
    const arabic = withTeamLanguage(base, "ar");
    expect(arabic.systemPrompt).toBe(base.systemPrompt);
    expect(arabic.brandBlock({})).toMatch(/^# Client brand: Barada\n\n# Language: .*Arabic\n/);
    expect(withTeamLanguage({ ...base, brandBlock: () => null }, "ar").brandBlock({})).toMatch(
      /^# Language: /,
    );
  });

  it("marks the run, so its version still compares with the step's", () => {
    const base = AGENT_DEFINITIONS["MANAGER.qa"]! as unknown as AgentDefinition<unknown, unknown>;
    const { promptVersion } = withTeamLanguage(base, "ar");
    expect(promptVersion).not.toBe(base.promptVersion);
    expect(promptVersionOf(promptVersion)).toBe(base.promptVersion);
    expect(promptVersionOf(base.promptVersion)).toBe(base.promptVersion);
  });

  it("keeps what the audience reads and what image models read out of it", () => {
    for (const key of ["COPYWRITER.write", "STRATEGIST.plan", "MEDIA_BUYER.plan"]) {
      expect(renderTeamLanguageBlock(key, "ar")).toContain("what the audience reads");
    }
    for (const key of ["VISUAL_DIRECTOR.direct", "VISUAL_DIRECTOR.review"]) {
      expect(renderTeamLanguageBlock(key, "ar")).toContain("is English");
    }
  });

  it("says the Manager's two fixed sentences in Arabic", () => {
    const block = renderTeamLanguageBlock("MANAGER.intake", "ar");
    expect(block).toContain(WEBSITE_REFERRAL_AR);
    expect(block).toContain(LOGO_REFERRAL_AR);
  });
});
