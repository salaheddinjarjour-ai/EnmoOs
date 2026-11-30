import { describe, expect, it } from "vitest";
import { notificationMessage, taskMessage, whatsappDigits, whatsappHref } from "./whatsapp";

const ORIGIN = "https://app.enmo.marketing";

describe("whatsapp links", () => {
  it("keeps only the digits, country code first", () => {
    expect(whatsappDigits("+20 100 123-4567")).toBe("201001234567");
    expect(whatsappDigits("00971 (50) 123 4567")).toBe("971501234567");
  });

  it("opens a chat with the person, or lets WhatsApp ask whom", () => {
    expect(whatsappHref("+20 100 123 4567", "Hi & bye")).toBe(
      "https://wa.me/201001234567?text=Hi%20%26%20bye",
    );
    expect(whatsappHref("", "Hi")).toBe("https://wa.me/?text=Hi");
  });
});

describe("messages", () => {
  const task = {
    id: "t1",
    number: 12,
    title: "Send Barada the report",
    status: "TODO" as const,
    dueDate: "2026-11-27",
    priority: "URGENT" as const,
    client: { id: "c1", name: "Barada Pack" },
  };

  it("says what the task is, when it is due, and links to it", () => {
    expect(taskMessage(task, { name: "Sara Haddad" }, ORIGIN)).toBe(
      [
        "Hi Sara, a task for you on ENMO:",
        "#12 Send Barada the report",
        "Due Fri 27 Nov · Urgent · Barada Pack",
        "https://app.enmo.marketing/tasks?task=t1",
      ].join("\n"),
    );
  });

  it("asks for an approval when the task waits for one", () => {
    expect(taskMessage({ ...task, status: "WAITING" }, null, ORIGIN)).toMatch(
      /^a task waiting for your approval on ENMO:/,
    );
  });

  it("passes a notification on with its link", () => {
    expect(
      notificationMessage(
        { label: "Render failed", text: "Reel 3", href: "/lab" },
        { name: "Omar" },
        ORIGIN,
      ),
    ).toBe("Hi Omar, from ENMO: Render failed\nReel 3\nhttps://app.enmo.marketing/lab");
  });
});
