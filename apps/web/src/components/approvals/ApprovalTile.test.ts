import type { ApprovalRequestDto, PostDto } from "@enmo/shared";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ApprovalTile } from "./ApprovalTile";

/*
 * The tile's client · campaign line, as the browser first draws it. The thumbnail and the actions
 * read the session and the query cache, which this line doesn't need, so they render nothing here.
 */
vi.mock("@/components/post/PostCard", () => ({ PostCard: () => null }));
vi.mock("@/components/post/PostActions", () => ({ PostActions: () => null }));

const AT = "2026-10-25T14:05:00.000Z";

const POST = {
  id: "post-1",
  campaignId: "campaign-1",
  clientId: "client-1",
  ref: "p1",
  type: "REEL",
  platforms: ["INSTAGRAM"],
  status: "PENDING_APPROVAL",
  column: "APPROVAL",
  pill: "PENDING_APPROVAL",
  approved: false,
  failed: false,
  targetDate: null,
  pillar: null,
  angle: null,
  hook: null,
  copy: null,
  currentAssets: [],
  humanEditCount: 0,
  editable: true,
  revision: 0,
  needsAttention: false,
  attentionReason: null,
  qaNotes: null,
  approvedAt: null,
  liveAt: null,
  publishing: [],
  variants: [],
  placeholderVisuals: false,
  currentApproval: null,
  createdAt: AT,
  updatedAt: AT,
} satisfies PostDto;

const REQUEST: ApprovalRequestDto = {
  id: "request-1",
  postId: POST.id,
  round: 1,
  status: "PENDING",
  chain: {
    steps: [
      {
        name: "Manager review",
        approverRoles: ["ADMIN", "MANAGER"],
        approverUserIds: [],
        minApprovals: 1,
      },
    ],
  },
  currentStep: 0,
  canDecide: false,
  decisions: [],
  post: POST,
  client: { id: "client-1", name: "بردى باك" },
  campaign: { id: "campaign-1", name: "حملة رمضان" },
  createdAt: AT,
  resolvedAt: null,
};

describe("ApprovalTile", () => {
  it("isolates both names in the hover text, so an Arabic client and campaign keep their order", () => {
    const html = renderToStaticMarkup(
      createElement(ApprovalTile, {
        request: REQUEST,
        viewerId: null,
        selectable: false,
        selected: false,
        onSelectedChange: () => {},
      }),
    );
    expect(html).toContain('title="⁨بردى باك⁩ · ⁨حملة رمضان⁩"');
  });
});
