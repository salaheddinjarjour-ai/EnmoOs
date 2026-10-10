import type { PublicReviewPost } from "@enmo/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PostReviewCard } from "./PostReviewCard";

/* What a client sees on one post of their review page, rendered as the browser would first draw it. */

const post = (overrides: Partial<PublicReviewPost> = {}): PublicReviewPost => ({
  id: "post-1",
  ref: "p3",
  type: "STATIC",
  stage: "REVIEW",
  targetDate: "2026-10-21",
  version: "a".repeat(64),
  platforms: [
    {
      platform: "INSTAGRAM",
      caption: "Cold brew, warm evenings.",
      hashtags: ["Ramadan", "#IcedLatte"],
      visuals: [
        {
          id: "asset-1",
          kind: "IMAGE",
          url: "https://files.example/asset-1.png",
          posterUrl: null,
          width: 1080,
          height: 1350,
        },
      ],
    },
    {
      platform: "TIKTOK",
      caption: "Cold brew, warm evenings.",
      hashtags: ["Ramadan", "#IcedLatte"],
      visuals: [
        {
          id: "asset-1",
          kind: "IMAGE",
          url: "https://files.example/asset-1.png",
          posterUrl: null,
          width: 1080,
          height: 1350,
        },
      ],
    },
  ],
  answer: null,
  ...overrides,
});

function render(value: PublicReviewPost): string {
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(PostReviewCard, { token: "t".repeat(43), post: value, reviewerName: "Ahmad" }),
    ),
  );
}

describe("PostReviewCard", () => {
  it("shows the post the way it goes out, once for platforms that share it", () => {
    const html = render(post());
    expect(html).toContain("Post 3");
    expect(html).toContain("Cold brew, warm evenings.");
    expect(html.match(/Cold brew, warm evenings\./g)).toHaveLength(1);
    expect(html).toContain("#Ramadan #IcedLatte");
    expect(html).toContain('src="https://files.example/asset-1.png"');
    expect(html).toContain("Waiting for your answer");
  });

  it("offers both answers on a post that has none", () => {
    const html = render(post());
    expect(html).toContain('aria-label="Approve Post 3"');
    expect(html).toContain('aria-label="Ask for changes to Post 3"');
    expect(html).not.toContain("Change my answer");
  });

  it("shows an answer in the client's own voice and lets them change it", () => {
    const html = render(
      post({
        answer: {
          decision: "CHANGES_REQUESTED",
          comment: "Make the logo bigger.",
          reviewerName: "Ahmad",
          answeredAt: "2026-10-10T09:00:00.000Z",
          outOfDate: false,
        },
      }),
    );
    expect(html).toContain("You asked for changes.");
    expect(html).toContain("Make the logo bigger.");
    expect(html).toContain("Change my answer");
    expect(html).not.toContain('aria-label="Approve Post 3"');
  });

  it("asks again when the post changed since the answer", () => {
    const html = render(
      post({
        answer: {
          decision: "APPROVED",
          comment: null,
          reviewerName: "Ahmad",
          answeredAt: "2026-10-10T09:00:00.000Z",
          outOfDate: true,
        },
      }),
    );
    expect(html).toContain("You approved an earlier version.");
    expect(html).toContain('aria-label="Approve Post 3"');
  });
});
