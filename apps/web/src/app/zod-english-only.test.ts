import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";

/*
 * zod's locales in the browser build (next.config.ts, zod-english-only.cjs). zod re-exports all of
 * them from two modules, and Turbopack kept every one on every page because `z` is a namespace.
 * The loader keeps English, the only language the app shows zod's messages in.
 */

const require = createRequire(import.meta.url);
const zodEnglishOnly = require("../../zod-english-only.cjs") as (source: string) => string;
const ZOD = path.dirname(require.resolve("zod/package.json"));
const REEXPORTING = ["v4/core/index.js", "v4/classic/external.js"];

/** A file as Turbopack sees it: relative to the monorepo root, through pnpm's store. */
const projectPath = (file: string) => `node_modules/.pnpm/zod@4.6.5/node_modules/zod/${file}`;

describe("zod's locales in the browser build", () => {
  it("leave the installed zod's two re-exports with English alone", () => {
    for (const file of REEXPORTING) {
      const source = readFileSync(path.join(ZOD, file), "utf8");
      // The installed zod still re-exports them this way (else the loader would pass it through).
      expect(source, file).toContain('export * as locales from "../locales/index.js";');
      const loaded = zodEnglishOnly(source);
      expect(loaded, file).not.toContain("../locales/index.js");
      expect(loaded, file).toContain('import zodEnglish from "../locales/en.js";');
      expect(loaded, file).toContain("export const locales = { en: zodEnglish };");
    }
  });

  it("is what the browser build runs on those two files, and only those", () => {
    const rule = nextConfig.turbopack?.rules?.["*.js"];
    if (!rule || Array.isArray(rule) || typeof rule === "string" || !("loaders" in rule)) {
      throw new Error("next.config.ts has no rule for *.js");
    }
    expect(rule.loaders).toEqual([path.resolve(import.meta.dirname, "../../zod-english-only.cjs")]);
    const condition = rule.condition;
    if (!condition || typeof condition !== "object" || !("all" in condition)) {
      throw new Error("the rule is not limited by a condition");
    }
    expect(condition.all).toContain("browser");
    const paths = condition.all.flatMap((part) =>
      typeof part === "object" && "path" in part && part.path instanceof RegExp ? [part.path] : [],
    );
    expect(paths).toHaveLength(1);
    const [matches] = paths as [RegExp];
    for (const file of REEXPORTING) expect(matches.test(projectPath(file)), file).toBe(true);
    for (const file of ["v4/locales/index.js", "v4/classic/schemas.js", "v4/core/core.js"]) {
      expect(matches.test(projectPath(file)), file).toBe(false);
    }
    expect(matches.test("packages/shared/src/v4/core/index.js")).toBe(false);
  });
});
