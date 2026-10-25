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
    expect(html).toBe("<bdi>Barada Pack - بردى باك</bdi> · 0 campaigns · 1 post");
  });
});
