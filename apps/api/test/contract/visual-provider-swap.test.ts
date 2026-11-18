import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/*
 * Phase 5 exit check (d), statically: "the provider swap is one file" (DESIGN §F "Visual
 * providers": adding a provider means one new file and one new case). phase5.higgsfield runs the
 * whole pipeline on Higgsfield; this proves nothing but the switch had to know it was Higgsfield.
 * It reads every server-side production source (apps/api/src and packages/{agents,db,providers,
 * shared}/src, tests and Prisma's generated client aside) with comments stripped, and checks:
 *   - the provider's module is imported by visual/index.ts alone, which names it in one `case`;
 *   - HiggsfieldProvider is constructed nowhere else;
 *   - no pipeline code (orchestrator, jobs, services, publishing, routes, agents) mentions it;
 *   - the only other mentions are configuration: the HIGGSFIELD_* env (config.ts) and its report
 *     (config-report.ts), handing it to
 *     createVisualProvider (deps.ts), the provider's name in the capabilities DTO, and its row in
 *     the Integrations catalogue.
 * The web app only shows the provider's name (a badge); it runs none of the pipeline.
 */

const ROOT = path.resolve(import.meta.dirname, "../../../..");
const SOURCE_ROOTS = [
  "apps/api/src",
  "packages/agents/src",
  "packages/db/src",
  "packages/providers/src",
  "packages/shared/src",
];
const IGNORED = [/\.test\.ts$/, /^packages\/db\/src\/generated\//];

const PROVIDER_FILE = "packages/providers/src/visual/higgsfield.ts";
const SWITCH_FILE = "packages/providers/src/visual/index.ts";
/** Configuration, not pipeline: where HIGGSFIELD_* is read and handed to the switch. */
const CONFIG_FILES = [
  "apps/api/src/config.ts",
  // The settings report: every setting by name, and what a missing one means.
  "apps/api/src/config-report.ts",
  "apps/api/src/deps.ts",
  "packages/shared/src/dto/capabilities.ts",
  // The Integrations catalogue (unit J) lists every service and its settings, Higgsfield's included.
  "packages/shared/src/integrations.ts",
];
const PIPELINE_DIRS = [
  "apps/api/src/orchestrator/",
  "apps/api/src/jobs/",
  "apps/api/src/services/",
  "apps/api/src/publishing/",
  "apps/api/src/routes/",
  "packages/agents/src/",
];

/** Block and line comments out, strings kept (a URL's `//` inside quotes survives). */
function withoutComments(source: string): string {
  return source.replace(
    /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,
    (match, literal: string | undefined) => literal ?? "",
  );
}

function productionSources(): Map<string, string> {
  const sources = new Map<string, string>();
  for (const root of SOURCE_ROOTS) {
    const entries = readdirSync(path.join(ROOT, root), { recursive: true, encoding: "utf8" });
    for (const entry of entries) {
      const file = path.posix.join(root, entry.split(path.sep).join("/"));
      if (!/\.tsx?$/.test(file) || IGNORED.some((pattern) => pattern.test(file))) continue;
      sources.set(file, withoutComments(readFileSync(path.join(ROOT, file), "utf8")));
    }
  }
  return sources;
}

const sources = productionSources();
const mentioning = (pattern: RegExp) =>
  [...sources].filter(([, code]) => pattern.test(code)).map(([file]) => file);

describe("the visual provider swap is one file", () => {
  it("reads the production sources", () => {
    expect(sources.size).toBeGreaterThan(100);
    expect(sources.has(PROVIDER_FILE)).toBe(true);
    expect(sources.has(SWITCH_FILE)).toBe(true);
  });

  it("imports the Higgsfield module from the switch alone, which names it in one case", () => {
    expect(mentioning(/from\s+["'][^"']*\/higgsfield["']/)).toEqual([SWITCH_FILE]);
    expect(sources.get(SWITCH_FILE)!.match(/case\s+"higgsfield"\s*:/g)).toHaveLength(1);
    expect(mentioning(/new\s+HiggsfieldProvider\b/)).toEqual([SWITCH_FILE]);
    expect(mentioning(/\bHiggsfield(Provider|Error)\b/).sort()).toEqual(
      [PROVIDER_FILE, SWITCH_FILE].sort(),
    );
  });

  it("keeps Higgsfield out of the pipeline: only configuration names it besides the switch", () => {
    const named = mentioning(/higgsfield/i);
    expect(named.filter((file) => PIPELINE_DIRS.some((dir) => file.startsWith(dir)))).toEqual([]);
    expect(named.sort()).toEqual([PROVIDER_FILE, SWITCH_FILE, ...CONFIG_FILES].sort());
  });
});
