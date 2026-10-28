import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/*
 * The skeleton shimmer (globals.css @utility shimmer and @keyframes shimmer). Command Center and the
 * Lab draw many skeletons at once while their reads load, so the sweep must be one the compositor
 * runs by itself: a transform on a pseudo-element. Animating background-position (or anything that
 * repaints) costs the main thread a style recalculation and a paint every frame of the load.
 */

const CSS = readFileSync(new URL("./globals.css", import.meta.url), "utf8");

/** The `{ … }` body that follows `opener`, braces balanced. */
function block(source: string, opener: string): string {
  const start = source.indexOf(opener);
  if (start < 0) throw new Error(`${opener} not found`);
  let depth = 0;
  for (let index = source.indexOf("{", start); index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}" && --depth === 0) {
      return source.slice(source.indexOf("{", start) + 1, index);
    }
  }
  throw new Error(`${opener} is not closed`);
}

/** Property names declared in a CSS body (nested blocks included). */
function properties(body: string): string[] {
  return [...body.matchAll(/(?:^|[;{\s])([a-z-]+)\s*:(?!:)/g)].map(([, name]) => name ?? "");
}

describe("the shimmer", () => {
  it("animates nothing but transform", () => {
    const keyframes = block(CSS, "@keyframes shimmer {");
    const animated = new Set(
      properties(keyframes).filter((name) => !["from", "to"].includes(name)),
    );
    expect([...animated]).toEqual(["transform"]);
  });

  it("moves a pseudo-element, not the skeleton's own background", () => {
    const utility = block(CSS, "@utility shimmer {");
    const host = utility.replace(/&::after\s*\{[^}]*\}/, "");
    expect(properties(host)).not.toContain("animation");
    expect(properties(host)).not.toContain("background-image");
    expect(block(utility, "&::after")).toMatch(/animation:\s*var\(--animate-shimmer\)/);
  });

  it("stands still for people who ask for reduced motion", () => {
    const reduced = block(CSS, "@media (prefers-reduced-motion: reduce)");
    expect(reduced).toMatch(/::after/);
    expect(reduced).toMatch(/animation-duration:\s*0\.01ms/);
  });
});
