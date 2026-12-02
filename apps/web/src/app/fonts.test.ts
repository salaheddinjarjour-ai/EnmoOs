import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/*
 * The root layout's fonts (layout.tsx). next/font preloads every face of a family unless it says
 * `preload: false`, and each preload is a high-priority download that goes ahead of the page's
 * scripts. Only what every screen's first paint is drawn in is preloaded: Inter (body text) and
 * Poppins (headings and the Command Center numbers). The others load when text first uses them:
 * JetBrains Mono (ids, JSON), Space Grotesk (client previews) and Tajawal, a fallback after Inter
 * and Poppins that only Arabic text reaches, except in Tajawal client previews (--font-tajawal);
 * the interface in Arabic has a larger copy of it.
 */

const LAYOUT = readFileSync(new URL("./layout.tsx", import.meta.url), "utf8");

/** The `const <name> = localFont({...})` families that don't opt out of preloading. */
function preloadedFamilies(source: string): string[] {
  return [...source.matchAll(/const (\w+) = localFont\(\{([\s\S]*?)\n\}\);/g)]
    .filter(([, , options]) => !/\bpreload:\s*false\b/.test(options ?? ""))
    .map(([, name]) => name ?? "");
}

describe("root layout fonts", () => {
  it("declares the six families", () => {
    expect([...LAYOUT.matchAll(/const (\w+) = localFont\(/g)].map(([, name]) => name)).toEqual([
      "spaceGrotesk",
      "inter",
      "jetbrainsMono",
      "poppins",
      "tajawal",
      "tajawalInterface",
    ]);
  });

  it("preloads only the faces of the first paint", () => {
    expect(preloadedFamilies(LAYOUT).sort()).toEqual(["inter", "poppins"]);
  });
});
