import { describe, expect, it } from "vitest";
import {
  CLIENT_CONNECTION_FIELDS,
  ClientConnections,
  INTEGRATIONS,
  INTEGRATION_GROUPS,
  integrationStatus,
} from "../src";

describe("INTEGRATIONS", () => {
  it("lists every service once, with a lowercase hyphenated id", () => {
    const ids = INTEGRATIONS.map((integration) => integration.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    const names = INTEGRATIONS.map((integration) => integration.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("names a client field only if ClientConnections has it", () => {
    const known = new Set<string>(Object.keys(ClientConnections.shape));
    expect(known).toEqual(new Set(CLIENT_CONNECTION_FIELDS));
    for (const integration of INTEGRATIONS) {
      for (const field of integration.clientFields) expect(known.has(field), field).toBe(true);
    }
  });

  it("gives every client field to exactly one service", () => {
    const owners = INTEGRATIONS.flatMap((integration) => integration.clientFields);
    expect([...owners].sort()).toEqual([...CLIENT_CONNECTION_FIELDS].sort());
  });

  it("links every service to https documentation", () => {
    for (const integration of INTEGRATIONS) {
      expect(integration.docsUrl, integration.id).toMatch(
        /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/\S*)?$/,
      );
    }
  });

  it("fills in what a card shows", () => {
    for (const integration of INTEGRATIONS) {
      expect(INTEGRATION_GROUPS, integration.id).toContain(integration.group);
      expect(integration.usedFor.trim(), integration.id).not.toBe("");
      expect(integration.showsUpIn.length, integration.id).toBeGreaterThan(0);
      expect(integration.needs.length, integration.id).toBeGreaterThan(0);
      expect(integration.envKeys.length, integration.id).toBeGreaterThan(0);
    }
  });

  it("uses upper-case setting names, each owned by one service unless it is the shared Meta app", () => {
    const owners = new Map<string, string[]>();
    for (const integration of INTEGRATIONS) {
      for (const key of [...integration.envKeys, ...(integration.optionalEnvKeys ?? [])]) {
        expect(key, integration.id).toMatch(/^[A-Z][A-Z0-9_]+$/);
        owners.set(key, [...(owners.get(key) ?? []), integration.id]);
      }
    }
    const shared = [...owners].filter(([, ids]) => ids.length > 1).map(([key]) => key);
    expect(shared.sort()).toEqual(["META_APP_ID", "META_APP_SECRET"]);
  });

  it("lists the private bucket as an optional setting of Cloudflare R2, and says what it protects", () => {
    const r2 = INTEGRATIONS.find((integration) => integration.id === "cloudflare-r2");
    expect(r2?.optionalEnvKeys).toEqual(["R2_PRIVATE_BUCKET"]);
    expect(r2?.envKeys).not.toContain("R2_PRIVATE_BUCKET");
    expect(r2?.note).toMatch(/R2_PRIVATE_BUCKET.*recordings.*clips.*link/);
    expect(r2?.needs.join(" ")).toContain("R2_PRIVATE_BUCKET");
  });

  it("has a group for every service, and every group is used", () => {
    const used = new Set(INTEGRATIONS.map((integration) => integration.group));
    expect([...used].sort()).toEqual([...INTEGRATION_GROUPS].sort());
  });
});

describe("integrationStatus", () => {
  const setting = (set: boolean, optional = false) => ({ set, optional });

  it("is connected when every required setting is present", () => {
    expect(integrationStatus([setting(true), setting(true)])).toBe("connected");
    expect(integrationStatus([setting(true), setting(false, true)])).toBe("connected");
  });

  it("is partial when only some settings are present", () => {
    expect(integrationStatus([setting(true), setting(false)])).toBe("partial");
    expect(integrationStatus([setting(false), setting(true, true)])).toBe("partial");
  });

  it("is not_set when nothing is present", () => {
    expect(integrationStatus([setting(false), setting(false)])).toBe("not_set");
    expect(integrationStatus([])).toBe("not_set");
  });
});

describe("ClientConnections", () => {
  it("accepts an empty object and trims what it is given", () => {
    expect(ClientConnections.parse({})).toEqual({});
    expect(ClientConnections.parse({ metaAdAccountId: "  act_1234567890 " })).toEqual({
      metaAdAccountId: "act_1234567890",
    });
  });

  it.each([
    ["metaAdAccountId", "1234567890"],
    ["metaAdAccountId", "act_12ab"],
    ["linkedinOrganizationId", "acme-corp"],
    ["tiktokAdvertiserId", "12"],
    ["whatsappNumber", "0501234567"],
    ["whatsappNumber", "+0501234567"],
    ["whatsappNumber", "+971 50 123 4567"],
    ["telegramChatId", "@ab"],
    ["googleDriveFolderId", "https://drive.google.com/drive/folders/abcdefghijklmnop"],
    ["canvaBrandTemplateId", "has space"],
    ["elevenLabsVoiceId", "short"],
    ["elevenLabsVoiceId", ""],
  ])("refuses %s = %j", (field, value) => {
    expect(ClientConnections.safeParse({ [field]: value }).success).toBe(false);
  });

  it.each([
    ["metaAdAccountId", "act_1234567890123"],
    ["linkedinOrganizationId", "12345678"],
    ["linkedinOrganizationId", "urn:li:organization:12345678"],
    ["tiktokAdvertiserId", "7012345678901234567"],
    ["whatsappNumber", "+971501234567"],
    ["telegramChatId", "-1001234567890"],
    ["telegramChatId", "@enmo_team"],
    ["googleDriveFolderId", "1AbCdEfGhIjKlMnOpQrStUvWxYz012345"],
    ["canvaBrandTemplateId", "EAFxyz123abc"],
    ["elevenLabsVoiceId", "21m00Tcm4TlvDq8ikWAM"],
  ])("accepts %s = %j", (field, value) => {
    expect(ClientConnections.safeParse({ [field]: value }).success).toBe(true);
  });

  it("caps a long value", () => {
    expect(ClientConnections.safeParse({ googleDriveFolderId: "a".repeat(101) }).success).toBe(
      false,
    );
  });
});
