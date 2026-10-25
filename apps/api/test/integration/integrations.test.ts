import { INTEGRATIONS, type IntegrationDto, type IntegrationsResponse } from "@enmo/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { browserHeaders, buildTestApp, type TestApp } from "../helpers/app";
import { sessionCookieFor, type CookieHeader } from "../helpers/auth";
import { testDb } from "../helpers/db";
import { createClient, createUser } from "../helpers/factories";

/*
 * GET /v1/integrations (Phase 2, unit J): each service's status follows which of its settings are
 * present, and no setting's value reaches the response in any form.
 */

// Distinct, recognisable strings: the response body is searched for every one of them.
const SECRETS = {
  META_APP_ID: "meta-app-id-7f3a91",
  META_APP_SECRET: "meta-app-secret-c04d52",
  WHATSAPP_ACCESS_TOKEN: "wa-access-token-a81e66",
  WHATSAPP_PHONE_NUMBER_ID: "wa-phone-id-5b27d0",
  ELEVENLABS_API_KEY: "xi-api-key-92cc1f",
  GOOGLE_CLIENT_ID: "google-client-id-3e8b74",
  TELEGRAM_BOT_TOKEN: "1234567:tg-bot-token-d19a03",
  META_SYSTEM_USER_TOKEN: "system-user-token-6a40be",
  GOOGLE_SERVICE_ACCOUNT_JSON: '{"private_key":"-----BEGIN PRIVATE KEY-----sa-key-e5d3a8"}',
  HIGGSFIELD_CREDENTIALS: "higgs-key-id-b6f012:higgs-key-secret-47ac9d",
  R2_ACCOUNT_ID: "r2-account-0c9e41",
} as const;

let cookies: Record<"admin" | "manager" | "editor", CookieHeader>;

/** Sessions are issued against real time, so a test app's clock is moved there first. */
async function signIn(t: TestApp) {
  t.clock.set(Date.now());
  cookies = {
    admin: await sessionCookieFor(await createUser({ role: "ADMIN" })),
    manager: await sessionCookieFor(await createUser({ role: "MANAGER" })),
    editor: await sessionCookieFor(await createUser({ role: "EDITOR" })),
  };
}

function get(t: TestApp, cookie?: CookieHeader) {
  return t.app.inject({ method: "GET", url: "/v1/integrations", headers: browserHeaders(cookie) });
}

async function integrations(t: TestApp, cookie: CookieHeader = cookies.manager) {
  const response = await get(t, cookie);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<IntegrationsResponse>();
}

const byId = (body: IntegrationsResponse, id: string): IntegrationDto => {
  const found = body.items.find((item) => item.id === id);
  if (!found) throw new Error(`No integration ${id}`);
  return found;
};

describe("with none of the new settings present", () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await buildTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(() => signIn(t));

  it("boots, lists the whole catalogue in order, and reads not_set everywhere", async () => {
    const body = await integrations(t);
    expect(body.items.map((item) => item.id)).toEqual(INTEGRATIONS.map((item) => item.id));
    for (const item of body.items) {
      expect(item.status, item.id).toBe("not_set");
      expect(
        item.settings.every((setting) => !setting.set),
        item.id,
      ).toBe(true);
    }
    expect(byId(body, "whatsapp").settings.map((setting) => setting.name)).toEqual([
      "WHATSAPP_BUSINESS_ACCOUNT_ID",
      "WHATSAPP_PHONE_NUMBER_ID",
      "WHATSAPP_ACCESS_TOKEN",
      "WHATSAPP_WEBHOOK_VERIFY_TOKEN",
    ]);
  });

  it("carries the catalogue's own words and marks", async () => {
    const body = await integrations(t);
    expect(byId(body, "instagram")).toMatchObject({ stage: "live", group: "Publishing" });
    expect(byId(body, "meta-ad-library")).toMatchObject({ stage: "reserved", group: "Ads" });
    expect(byId(body, "meta-business-suite").note).toContain("no separate Business Suite API");
    expect(byId(body, "anthropic").note).toBeNull();
  });

  it("admits managers and admins, and refuses editors and anonymous callers", async () => {
    expect((await get(t, cookies.manager)).statusCode).toBe(200);
    expect((await get(t, cookies.admin)).statusCode).toBe(200);
    const editor = await get(t, cookies.editor);
    expect(editor.statusCode).toBe(403);
    expect(editor.json()).toMatchObject({ error: { code: "FORBIDDEN" } });
    expect((await get(t)).statusCode).toBe(401);
  });

  it("counts the active clients that filled each id, and not the archived ones", async () => {
    await createClient({ name: "No ids" });
    const db = testDb();
    const withIds = await createClient({ name: "Has ids" });
    await db.client.update({
      where: { id: withIds.id },
      data: { connections: { metaAdAccountId: "act_1234567890", whatsappNumber: "+971501234567" } },
    });
    const second = await createClient({ name: "Has an ad account" });
    await db.client.update({
      where: { id: second.id },
      data: { connections: { metaAdAccountId: "act_99887766" } },
    });
    const archived = await createClient({ name: "Archived", archivedAt: new Date() });
    await db.client.update({
      where: { id: archived.id },
      data: { connections: { metaAdAccountId: "act_55555555", telegramChatId: "-100123" } },
    });

    const body = await integrations(t);
    expect(body.clientsTotal).toBe(3);
    expect(byId(body, "meta-marketing").clientFields).toEqual([
      { field: "metaAdAccountId", filled: 2 },
    ]);
    expect(byId(body, "whatsapp").clientFields).toEqual([{ field: "whatsappNumber", filled: 1 }]);
    expect(byId(body, "telegram").clientFields).toEqual([{ field: "telegramChatId", filled: 0 }]);
    expect(byId(body, "instagram").clientFields).toEqual([]);
  });
});

describe("with some settings present", () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await buildTestApp({
      env: {
        ...SECRETS,
        // A blank value counts as unset, like in a .env file.
        WHATSAPP_BUSINESS_ACCOUNT_ID: "   ",
      },
    });
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(() => signIn(t));

  it("is connected when every required setting is present", async () => {
    const body = await integrations(t);
    // Instagram, Facebook Pages and the Marketing API share the one Meta app.
    expect(byId(body, "instagram").status).toBe("connected");
    expect(byId(body, "facebook-pages").status).toBe("connected");
    expect(byId(body, "meta-marketing").status).toBe("connected");
    expect(byId(body, "elevenlabs")).toMatchObject({ status: "connected", stage: "reserved" });
  });

  it("is partial when only some of the required settings are present", async () => {
    const body = await integrations(t);
    expect(byId(body, "whatsapp").status).toBe("partial");
    expect(byId(body, "whatsapp").settings).toEqual([
      { name: "WHATSAPP_BUSINESS_ACCOUNT_ID", set: false, optional: false },
      { name: "WHATSAPP_PHONE_NUMBER_ID", set: true, optional: false },
      { name: "WHATSAPP_ACCESS_TOKEN", set: true, optional: false },
      { name: "WHATSAPP_WEBHOOK_VERIFY_TOKEN", set: false, optional: false },
    ]);
    expect(byId(body, "telegram").status).toBe("partial");
    expect(byId(body, "meta-business-suite").status).toBe("partial");
    // R2 needs four settings; one is present.
    expect(byId(body, "cloudflare-r2").status).toBe("partial");
  });

  it("lists R2_PRIVATE_BUCKET as an optional R2 setting that is not set, and the catch about it", async () => {
    const r2 = byId(await integrations(t), "cloudflare-r2");
    expect(r2.settings.at(-1)).toEqual({ name: "R2_PRIVATE_BUCKET", set: false, optional: true });
    expect(r2.note).toContain("R2_PRIVATE_BUCKET");
    expect(r2.note).toContain("protected only by their unguessable link");
  });

  it("is not_set for a service none of whose settings are present", async () => {
    const body = await integrations(t);
    expect(byId(body, "linkedin").status).toBe("not_set");
    expect(byId(body, "canva").status).toBe("not_set");
    expect(byId(body, "meta-ad-library").status).toBe("not_set");
  });

  it("treats the service account as the required Drive setting and the OAuth pair as optional", async () => {
    const drive = byId(await integrations(t), "google-drive");
    expect(drive.status).toBe("connected");
    expect(drive.settings).toEqual([
      { name: "GOOGLE_SERVICE_ACCOUNT_JSON", set: true, optional: false },
      { name: "GOOGLE_CLIENT_ID", set: true, optional: true },
      { name: "GOOGLE_CLIENT_SECRET", set: false, optional: true },
    ]);
  });

  it("reads Higgsfield's key pair whichever way the server was given it", async () => {
    expect(byId(await integrations(t), "higgsfield").status).toBe("connected");
  });

  it("never returns a value, in any form, for a setting that is present", async () => {
    const response = await get(t, cookies.admin);
    const body = response.body;
    for (const [name, secret] of Object.entries(SECRETS)) {
      // HIGGSFIELD_CREDENTIALS is "<id>:<secret>": check each half too.
      for (const piece of secret.split(":")) {
        expect(body, `${name} leaked`).not.toContain(piece);
      }
      expect(body, `${name} leaked`).not.toContain(Buffer.from(secret).toString("base64"));
      expect(body, `${name} leaked`).not.toContain(Buffer.from(secret).toString("hex"));
    }
    expect(body).not.toContain("BEGIN PRIVATE KEY");
    // Only names and marks: every setting has exactly these three keys, and `set` is a boolean.
    for (const item of response.json<IntegrationsResponse>().items) {
      for (const setting of item.settings) {
        expect(Object.keys(setting).sort()).toEqual(["name", "optional", "set"]);
        expect(typeof setting.set).toBe("boolean");
      }
    }
  });
});
