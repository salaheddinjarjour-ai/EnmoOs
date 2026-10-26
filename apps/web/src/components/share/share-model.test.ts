import { describe, expect, it } from "vitest";
import { absoluteShareUrl, linkStatusLine, shareMessage, whatsappShareUrl } from "./share-model";

describe("share links", () => {
  it("joins the origin and the path into the address the client opens", () => {
    expect(absoluteShareUrl("https://os.enmo.marketing", "/review/abc")).toBe(
      "https://os.enmo.marketing/review/abc",
    );
    expect(absoluteShareUrl("https://os.enmo.marketing/", "report/abc")).toBe(
      "https://os.enmo.marketing/report/abc",
    );
  });

  it("words the message for what the link opens", () => {
    const url = "https://os.enmo.marketing/review/abc";
    expect(shareMessage("APPROVAL", "Barada Pack", url)).toBe(
      `Hello Barada Pack. Your posts are ready to review. Approve each one, or tell us what to change:\n${url}`,
    );
    expect(shareMessage("CONTRACT", "Barada Pack", url)).toContain("read and accept");
    expect(shareMessage("REPORT", "Barada Pack", url)).toContain("report is ready");
  });

  it("hands the message to WhatsApp, encoded", () => {
    expect(whatsappShareUrl("Hello باردا\nhttps://x.test/a?b=1")).toBe(
      "https://wa.me/?text=Hello%20%D8%A8%D8%A7%D8%B1%D8%AF%D8%A7%0Ahttps%3A%2F%2Fx.test%2Fa%3Fb%3D1",
    );
  });

  it("says where a link stands", () => {
    expect(linkStatusLine({ state: "ACTIVE", openCount: 0 })).toBe("Active · not opened yet");
    expect(linkStatusLine({ state: "ACTIVE", openCount: 1 })).toBe("Active · opened once");
    expect(linkStatusLine({ state: "ACTIVE", openCount: 4 })).toBe("Active · opened 4 times");
    expect(linkStatusLine({ state: "EXPIRED", openCount: 4 })).toBe("Expired");
    expect(linkStatusLine({ state: "REVOKED", openCount: 0 })).toBe("Revoked");
  });
});
