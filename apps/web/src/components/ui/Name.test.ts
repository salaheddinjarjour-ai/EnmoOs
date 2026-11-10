import type { CalendarGhostItem, CampaignDto, ChatMessageDto } from "@enmo/shared";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MessageList } from "@/components/chat/MessageList";
import { ArsenalIdle } from "@/components/command/ArsenalIdle";
import { EventChip } from "@/components/calendar/CalendarEvent";
import { ScanSummary } from "@/components/profile/BrandKitReview";

/*
 * Names people type sit inside our English copy, and many are Arabic. Each is isolated in a <bdi>,
 * so the separators and numbers after it stay where the line puts them instead of joining its
 * right-to-left run ("Barada Pack - 0 · بردى باك campaigns").
 */

const AT = "2026-10-25T14:05:00.000Z";

describe("a name inside a line of text", () => {
  it("is isolated in the Command Center's empty state", () => {
    const html = renderToStaticMarkup(
      createElement(ArsenalIdle, { client: { id: "client-1", name: "بردى باك" } }),
    );
    // The screen isolates it with UserText, a <bdi> that also says dir="auto".
    expect(html).toContain('No campaigns for <bdi dir="auto">بردى باك</bdi> yet.');
  });

  it("is isolated from the time after a teammate's message", () => {
    const message: ChatMessageDto = {
      id: "message-1",
      threadId: "thread-1",
      role: "USER",
      agent: null,
      author: { id: "user-1", name: "منى سمير" },
      content: "حملة رمضان، 12 منشور",
      createdAt: AT,
      updatedAt: AT,
      kind: "TEXT",
      payload: null,
    };
    const html = renderToStaticMarkup(
      createElement(MessageList, {
        campaign: { id: "campaign-1", status: "BRIEFING" } as CampaignDto,
        messages: [message],
        posts: undefined,
        tasks: undefined,
        clarifyReply: null,
      }),
    );
    expect(html).toMatch(/<bdi>منى سمير<\/bdi> · <time /);
    // The brief itself takes its direction from its first letter.
    expect(html).toContain('dir="auto"');
  });

  it("is isolated from the counts after a scanned website's title", () => {
    const html = renderToStaticMarkup(
      createElement(ScanSummary, {
        findings: { title: "بردى باك", colors: [], fonts: [], logos: [] },
        clientName: "بردى باك",
      }),
    );
    expect(html).toContain("“<bdi>بردى باك</bdi>” · 0 colours");
    expect(html).toContain("What <bdi>بردى باك</bdi> already has is kept");
  });

  it("keeps a calendar chip's two names apart, and lets one name alone take its direction", () => {
    const item: CalendarGhostItem = {
      kind: "ghost",
      id: "ghost:post-1:INSTAGRAM",
      postId: "post-1",
      campaignId: "campaign-1",
      clientId: "client-1",
      clientName: "بردى باك",
      platform: "INSTAGRAM",
      postType: "STATIC",
      date: "2026-10-01",
      timezone: "Asia/Riyadh",
      title: "عرض رمضان 2",
      thumbUrl: null,
      postStatus: "PENDING_APPROVAL",
    };
    const chip = (roomy: boolean) =>
      renderToStaticMarkup(
        createElement(EventChip, {
          entry: { item, date: item.date, moving: false },
          viewerZone: "UTC",
          roomy,
        }),
      );
    expect(chip(true)).toContain(
      '<bdi dir="auto">بردى باك</bdi> · <bdi dir="auto">عرض رمضان 2</bdi>',
    );
    // Alone in a cell that cuts it short, the name sets the line's direction, so it loses its end.
    expect(chip(false)).toMatch(/<span dir="auto" class="[^"]*truncate[^"]*">بردى باك<\/span>/);
  });
});
