import { applyAccountsFor, CLIENT_CONNECTION_FIELDS } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { CONNECTION_FIELD_INFO } from "@/components/integrations/connection-fields";
import {
  connectionRows,
  draftErrors,
  draftToRequest,
  isDirty,
  splitConnectionRows,
  toDraft,
} from "./connections-model";

const EMPTY = toDraft({});

describe("toDraft and draftToRequest", () => {
  it("gives every field a box, empty when the client has none", () => {
    expect(Object.keys(EMPTY).sort()).toEqual([...CLIENT_CONNECTION_FIELDS].sort());
    expect(Object.values(EMPTY).every((value) => value === "")).toBe(true);
  });

  it("sends only the filled boxes, trimmed", () => {
    const draft = { ...EMPTY, metaAdAccountId: "  act_1234567890 ", telegramChatId: "   " };
    expect(draftToRequest(draft)).toEqual({ metaAdAccountId: "act_1234567890" });
    expect(draftToRequest(EMPTY)).toEqual({});
  });

  it("round-trips what the API stored", () => {
    const stored = { whatsappNumber: "+971501234567", elevenLabsVoiceId: "21m00Tcm4TlvDq8ikWAM" };
    expect(draftToRequest(toDraft(stored))).toEqual(stored);
  });
});

describe("draftErrors", () => {
  it("is quiet for blank boxes and valid ids", () => {
    expect(draftErrors(EMPTY)).toEqual({});
    expect(draftErrors({ ...EMPTY, whatsappNumber: " +971501234567 " })).toEqual({});
  });

  it("names the problem in the shape's words, field by field", () => {
    const errors = draftErrors({
      ...EMPTY,
      metaAdAccountId: "1234567890",
      whatsappNumber: "0501234567",
      googleDriveFolderId: "https://drive.google.com/drive/folders/abc",
    });
    expect(Object.keys(errors).sort()).toEqual([
      "googleDriveFolderId",
      "metaAdAccountId",
      "whatsappNumber",
    ]);
    expect(errors.metaAdAccountId).toContain("act_");
    expect(errors.whatsappNumber).toContain("international");
  });
});

describe("isDirty", () => {
  it("ignores surrounding spaces and notices a real change", () => {
    const saved = toDraft({ telegramChatId: "@enmo_team" });
    expect(isDirty({ ...saved, telegramChatId: " @enmo_team " }, saved)).toBe(false);
    expect(isDirty({ ...saved, telegramChatId: "" }, saved)).toBe(true);
    expect(isDirty({ ...saved, metaAdAccountId: "act_1" }, saved)).toBe(true);
  });
});

describe("connectionRows and field labels", () => {
  it("lists every field once, under the service that keeps it", () => {
    const fields = connectionRows().flatMap((row) => row.fields);
    expect([...fields].sort()).toEqual([...CLIENT_CONNECTION_FIELDS].sort());
  });

  it("keeps apart the ids a media plan already shows and the ones only reserved", () => {
    const { inUse, reserved } = splitConnectionRows(connectionRows());
    const used = inUse.flatMap((row) => row.fields).sort();
    expect(used).toEqual(["metaAdAccountId", "tiktokAdvertiserId"]);
    expect(reserved.flatMap((row) => row.fields).sort()).toEqual(
      CLIENT_CONNECTION_FIELDS.filter((field) => !used.includes(field)).sort(),
    );
    // The same two ids are what the media plan reads, and no other id makes it name an account.
    const platforms = ["INSTAGRAM", "FACEBOOK", "TIKTOK"] as const;
    const both = { metaAdAccountId: "act_1", tiktokAdvertiserId: "7" };
    expect(applyAccountsFor(platforms, both)).toHaveLength(3);
    expect(applyAccountsFor(platforms, { whatsappNumber: "+971501234567" })).toEqual([]);
  });

  it("labels, explains and gives an example for every field that validates", () => {
    for (const field of CLIENT_CONNECTION_FIELDS) {
      const info = CONNECTION_FIELD_INFO[field];
      expect(info.label, field).not.toBe("");
      expect(info.hint, field).not.toBe("");
      // The placeholder is an example of the shape the field accepts.
      expect(draftErrors({ ...EMPTY, [field]: info.placeholder }), field).toEqual({});
    }
  });
});
