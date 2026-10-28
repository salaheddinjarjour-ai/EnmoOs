import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LabClientLine } from "./LabClientLine";

/* The Lab header's line under the title, with the live review's Arabic client name next to numbers. */

describe("LabClientLine", () => {
  it("keeps the counts after an Arabic client name in their place", () => {
    const html = renderToStaticMarkup(
      createElement(LabClientLine, {
        client: { name: "Barada Pack - بردى باك", counts: { campaigns: 0, posts: 1 } },
      }),
    );
    expect(html).toBe("<bdi>Barada Pack - بردى باك</bdi> · 0 campaigns · 1 deliverable");
  });

  // LabScreen is too wired to render here, so its source is read instead: a merge that brings
  // back the header's old template string (the live "Barada Pack - 0 · بردى باك" bug) fails this.
  it("is the line the Lab header shows", () => {
    const screen = readFileSync(new URL("./LabScreen.tsx", import.meta.url), "utf8");
    expect(screen).toMatch(/description=\{\s*client \? \(\s*<LabClientLine client=\{client\} \/>/);
    expect(screen).not.toMatch(/`\$\{client\.name\} ·/);
  });
});
