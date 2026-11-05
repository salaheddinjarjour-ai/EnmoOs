import {
  AUDIT_ACTIONS,
  DEFAULT_APPROVAL_CHAIN,
  type ClientDto,
  type SessionResponse,
} from "@enmo/shared";
import type { InjectOptions } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { briefableClients, CLIENT_CREATE_HOURLY } from "../../src/services/client-setup";
import { browserHeaders, buildTestApp, type TestApp } from "../helpers/app";
import { sessionCookieFor, type CookieHeader } from "../helpers/auth";
import { testDb } from "../helpers/db";
import { createClient, createUser, type TestUser } from "../helpers/factories";

/*
 * Client setup (full experience plan, milestone 2): every signed-in member may create a client;
 * the person who created one may finish its setup (website, material, the proposed profile) and
 * open the project, and that is where their say over it ends; a client in setup takes no brief;
 * and each account is sent through the first sign-in prompt once.
 */

let t: TestApp;
let users: Record<"admin" | "manager" | "editor" | "otherEditor", TestUser>;
let cookies: Record<"admin" | "manager" | "editor" | "otherEditor", CookieHeader>;

beforeAll(async () => {
  t = await buildTestApp();
});

afterAll(async () => {
  await t.close();
});

beforeEach(async () => {
  t.clock.set(Date.now());
  users = {
    admin: await createUser({ role: "ADMIN" }),
    manager: await createUser({ role: "MANAGER" }),
    editor: await createUser({ role: "EDITOR" }),
    otherEditor: await createUser({ role: "EDITOR" }),
  };
  cookies = {
    admin: await sessionCookieFor(users.admin),
    manager: await sessionCookieFor(users.manager),
    editor: await sessionCookieFor(users.editor),
    otherEditor: await sessionCookieFor(users.otherEditor),
  };
});

type Method = NonNullable<InjectOptions["method"]>;

function send(method: Method, url: string, cookie?: CookieHeader, payload?: object) {
  return t.app.inject({ method, url, headers: browserHeaders(cookie), payload });
}

async function createGuided(cookie: CookieHeader, name = "Qahwa Co"): Promise<ClientDto> {
  const response = await send("POST", "/v1/clients", cookie, { name, guidedSetup: true });
  expect(response.statusCode, response.body).toBe(201);
  return response.json<ClientDto>();
}

describe("creating a client", () => {
  it("is open to every role, and records who did it", async () => {
    for (const role of ["admin", "manager", "editor"] as const) {
      const response = await send("POST", "/v1/clients", cookies[role], { name: `Co ${role}` });
      expect(response.statusCode, `${role}: ${response.body}`).toBe(201);
      expect(response.json<ClientDto>()).toMatchObject({
        name: `Co ${role}`,
        createdById: users[role].id,
        inSetup: false,
      });
    }
    expect(await testDb().client.count()).toBe(3);
  });

  it("still needs a session and a name", async () => {
    expect((await send("POST", "/v1/clients", undefined, { name: "X" })).statusCode).toBe(401);
    expect((await send("POST", "/v1/clients", cookies.editor, {})).statusCode).toBe(400);
    expect((await send("POST", "/v1/clients", cookies.editor, { name: "  " })).statusCode).toBe(
      400,
    );
    expect(await testDb().client.count()).toBe(0);
  });

  it("takes only the basics from someone without clients.write", async () => {
    const response = await send("POST", "/v1/clients", cookies.editor, {
      name: "Layali Tea",
      website: "https://layali.example",
      timezone: "Asia/Riyadh",
      guidedSetup: true,
      // None of these are an Editor's to set.
      slug: "chosen-slug",
      brandVoice: "Loud.",
      bannedWords: ["cheap"],
      enabledPlatforms: ["TIKTOK"],
    });
    expect(response.statusCode, response.body).toBe(201);
    const client = response.json<ClientDto>();
    expect(client).toMatchObject({
      name: "Layali Tea",
      website: "https://layali.example",
      timezone: "Asia/Riyadh",
      inSetup: true,
      slug: "layali-tea",
      brandVoice: "",
      bannedWords: [],
      enabledPlatforms: ["INSTAGRAM", "FACEBOOK", "TIKTOK"],
      approvalChain: DEFAULT_APPROVAL_CHAIN,
    });
  });

  it("takes the whole request from a manager, as before", async () => {
    const response = await send("POST", "/v1/clients", cookies.manager, {
      name: "Noor Bakery",
      brandVoice: "Warm.",
      enabledPlatforms: ["INSTAGRAM"],
    });
    expect(response.statusCode, response.body).toBe(201);
    expect(response.json<ClientDto>()).toMatchObject({
      brandVoice: "Warm.",
      enabledPlatforms: ["INSTAGRAM"],
      inSetup: false,
    });
  });

  it("does not make an Editor able to change clients", async () => {
    const mine = await createGuided(cookies.editor);
    const theirs = await createClient();
    for (const id of [mine.id, theirs.id]) {
      expect(
        (await send("PATCH", `/v1/clients/${id}`, cookies.editor, { brandVoice: "Mine now" }))
          .statusCode,
      ).toBe(403);
      expect(
        (
          await send("PUT", `/v1/clients/${id}/approval-chain`, cookies.editor, {
            approvalChain: DEFAULT_APPROVAL_CHAIN,
          })
        ).statusCode,
      ).toBe(403);
      expect((await send("POST", `/v1/clients/${id}/archive`, cookies.editor)).statusCode).toBe(
        403,
      );
    }
  });
});

describe("a client in setup", () => {
  it("takes no brief until its project is opened", async () => {
    const client = await createGuided(cookies.editor);
    const blocked = await send("POST", "/v1/campaigns", cookies.editor, {
      clientId: client.id,
      message: "One post about our cold drinks",
    });
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json()).toMatchObject({
      error: { message: expect.stringContaining("Finish setting up Qahwa Co") as string },
    });
    expect(await testDb().campaign.count()).toBe(0);

    const opened = await send("POST", `/v1/clients/${client.id}/setup/complete`, cookies.editor);
    expect(opened.statusCode, opened.body).toBe(200);
    expect(opened.json<ClientDto>().inSetup).toBe(false);

    const allowed = await send("POST", "/v1/campaigns", cookies.editor, {
      clientId: client.id,
      message: "One post about our cold drinks",
    });
    expect(allowed.statusCode, allowed.body).toBe(201);
  });

  it("can be shaped by its creator: the website, the material, and opening the project", async () => {
    const client = await createGuided(cookies.editor);

    const website = await send("PUT", `/v1/clients/${client.id}/setup/website`, cookies.editor, {
      website: "https://qahwa.example",
    });
    expect(website.statusCode, website.body).toBe(200);
    expect(website.json<ClientDto>().website).toBe("https://qahwa.example");

    const read = await send("POST", `/v1/clients/${client.id}/onboarding`, cookies.editor);
    expect(read.statusCode, read.body).toBe(202);

    const opened = await send("POST", `/v1/clients/${client.id}/setup/complete`, cookies.editor);
    expect(opened.statusCode).toBe(200);

    const audits = await testDb().auditLog.findMany({
      where: { action: AUDIT_ACTIONS.clientSetupComplete },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ actorId: users.editor.id, entityId: client.id });
  });

  it("is shut to another Editor", async () => {
    const client = await createGuided(cookies.editor);
    for (const [method, path, payload] of [
      ["PUT", "setup/website", { website: "https://evil.example" }],
      ["POST", "onboarding", undefined],
      ["POST", "setup/complete", undefined],
    ] as const) {
      const response = await send(
        method,
        `/v1/clients/${client.id}/${path}`,
        cookies.otherEditor,
        payload,
      );
      expect(response.statusCode, `${method} ${path}`).toBe(403);
    }
    const row = await testDb().client.findUniqueOrThrow({ where: { id: client.id } });
    expect(row).toMatchObject({ inSetup: true, website: null });
  });

  it("ends the creator's say once the project is open", async () => {
    const client = await createGuided(cookies.editor);
    expect(
      (await send("POST", `/v1/clients/${client.id}/setup/complete`, cookies.editor)).statusCode,
    ).toBe(200);

    const website = await send("PUT", `/v1/clients/${client.id}/setup/website`, cookies.editor, {
      website: "https://later.example",
    });
    expect(website.statusCode).toBe(403);
    expect(website.json()).toMatchObject({
      error: { message: expect.stringContaining("setup is finished") as string },
    });
    expect(
      (await send("POST", `/v1/clients/${client.id}/onboarding`, cookies.editor)).statusCode,
    ).toBe(403);
    // Opening it again is not an error, and changes nothing.
    expect(
      (await send("POST", `/v1/clients/${client.id}/setup/complete`, cookies.editor)).statusCode,
    ).toBe(200);
    expect(
      await testDb().auditLog.count({ where: { action: AUDIT_ACTIONS.clientSetupComplete } }),
    ).toBe(1);
  });

  it("can be finished by a manager on the creator's behalf", async () => {
    const client = await createGuided(cookies.editor);
    expect(
      (
        await send("PUT", `/v1/clients/${client.id}/setup/website`, cookies.manager, {
          website: "https://qahwa.example",
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await send("POST", `/v1/clients/${client.id}/setup/complete`, cookies.manager)).statusCode,
    ).toBe(200);
  });

  it("leaves a client made the old way alone: an Editor cannot shape it", async () => {
    const client = await createClient();
    expect(
      (
        await send("PUT", `/v1/clients/${client.id}/setup/website`, cookies.editor, {
          website: "https://x.example",
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await send("POST", `/v1/clients/${client.id}/onboarding`, cookies.editor)).statusCode,
    ).toBe(403);
    // …and a manager still can.
    expect(
      (await send("POST", `/v1/clients/${client.id}/onboarding`, cookies.manager)).statusCode,
    ).toBe(202);
  });

  it("answers 404 for a client that does not exist and 409 for an archived one", async () => {
    expect(
      (await send("POST", "/v1/clients/nope/setup/complete", cookies.manager)).statusCode,
    ).toBe(404);
    const client = await createGuided(cookies.manager);
    await testDb().client.update({ where: { id: client.id }, data: { archivedAt: new Date() } });
    expect(
      (await send("POST", `/v1/clients/${client.id}/setup/complete`, cookies.manager)).statusCode,
    ).toBe(409);
  });

  it("refuses a website that is not https", async () => {
    const client = await createGuided(cookies.editor);
    const response = await send("PUT", `/v1/clients/${client.id}/setup/website`, cookies.editor, {
      website: "http://qahwa.example",
    });
    expect(response.statusCode).toBe(400);
  });
});

describe("a client in setup, by every other door", () => {
  it("is never offered to the Manager for a brief that names no client", async () => {
    const open = await createClient({ name: "Open Co" });
    await createClient({ name: "Archived Co", archivedAt: new Date() });
    const guided = await createGuided(cookies.editor, "Setup Co");

    expect((await briefableClients(testDb())).map((client) => client.name)).toEqual(["Open Co"]);

    // A brief with no client picked is taken; the client in setup is simply not on the list the
    // Manager chooses from (orchestrator/intake.ts), and the validator holds it to that list.
    const brief = await send("POST", "/v1/campaigns", cookies.editor, {
      message: "Three posts for Setup Co",
    });
    expect(brief.statusCode, brief.body).toBe(201);

    await send("POST", `/v1/clients/${guided.id}/setup/complete`, cookies.editor);
    expect((await briefableClients(testDb())).map((client) => client.name)).toEqual([
      "Open Co",
      "Setup Co",
    ]);
    expect(open.inSetup).toBe(false);
  });

  it("does not have clips looked for or rendered from its footage", async () => {
    const guided = await createGuided(cookies.editor);
    const upload = await testDb().upload.create({
      data: {
        clientId: guided.id,
        kind: "FOOTAGE",
        status: "READY",
        fileName: "launch.mp4",
        mimeType: "video/mp4",
      },
    });
    for (const path of ["/v1/clips/find", "/v1/clips/render"]) {
      const response = await send("POST", path, cookies.editor, {
        uploadId: upload.id,
        clientId: guided.id,
      });
      expect(response.statusCode, `${path}: ${response.body}`).toBe(409);
      expect(response.json()).toMatchObject({
        error: { message: expect.stringContaining("Finish setting up") as string },
      });
    }
  });
});

describe("how many clients someone may start", () => {
  it("is capped per hour for those without clients.write, and not for managers", async () => {
    for (let index = 0; index < CLIENT_CREATE_HOURLY; index += 1) {
      const response = await send("POST", "/v1/clients", cookies.editor, { name: `Co ${index}` });
      expect(response.statusCode, response.body).toBe(201);
    }
    const over = await send("POST", "/v1/clients", cookies.editor, { name: "One too many" });
    expect(over.statusCode).toBe(429);
    expect(over.json()).toMatchObject({ error: { code: "RATE_LIMITED" } });
    // Someone else's count is their own.
    expect(
      (await send("POST", "/v1/clients", cookies.otherEditor, { name: "Another person" }))
        .statusCode,
    ).toBe(201);

    // An hour on, the Editor may start another.
    t.clock.advance(61 * 60_000);
    expect((await send("POST", "/v1/clients", cookies.editor, { name: "Later" })).statusCode).toBe(
      201,
    );

    for (let index = 0; index < CLIENT_CREATE_HOURLY + 1; index += 1) {
      const response = await send("POST", "/v1/clients", cookies.manager, { name: `M ${index}` });
      expect(response.statusCode, response.body).toBe(201);
    }
  });
});

describe("the first sign-in prompt", () => {
  it("is due for a new account and never again once it was handled", async () => {
    const before = await send("GET", "/v1/auth/me", cookies.editor);
    expect(before.json<SessionResponse>().welcome).toBe(true);

    const handled = await send("POST", "/v1/auth/welcomed", cookies.editor);
    expect(handled.statusCode, handled.body).toBe(200);
    expect(handled.json<SessionResponse>()).toMatchObject({
      welcome: false,
      user: { id: users.editor.id },
    });
    const stamp = (await testDb().user.findUniqueOrThrow({ where: { id: users.editor.id } }))
      .welcomedAt;
    expect(stamp).not.toBeNull();

    // A second call keeps the first time.
    t.clock.advance(60_000);
    expect((await send("POST", "/v1/auth/welcomed", cookies.editor)).statusCode).toBe(200);
    expect(
      (await testDb().user.findUniqueOrThrow({ where: { id: users.editor.id } })).welcomedAt,
    ).toEqual(stamp);
    expect((await send("GET", "/v1/auth/me", cookies.editor)).json<SessionResponse>().welcome).toBe(
      false,
    );
  });

  it("is one person's: another account is still due", async () => {
    await send("POST", "/v1/auth/welcomed", cookies.editor);
    expect(
      (await send("GET", "/v1/auth/me", cookies.otherEditor)).json<SessionResponse>().welcome,
    ).toBe(true);
  });

  it("needs a session", async () => {
    expect((await send("POST", "/v1/auth/welcomed")).statusCode).toBe(401);
  });
});
