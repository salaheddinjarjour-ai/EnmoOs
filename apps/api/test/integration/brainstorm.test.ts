import type { Client } from "@enmo/db";
import type {
  BrainstormCommentDto,
  BrainstormItemDto,
  BrainstormListResponse,
  CreateBrainstormItemInput,
} from "@enmo/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { OEMBED_HOSTS, oembedRequestUrl } from "../../src/services/oembed";
import { browserHeaders, buildTestApp, type TestApp } from "../helpers/app";
import { sessionCookieFor, type CookieHeader } from "../helpers/auth";
import { testDb } from "../helpers/db";
import { createClient, createUser } from "../helpers/factories";

/*
 * The Brainstorm notebook (Phase 2, unit C): items of every kind, link previews from the
 * providers' oEmbed endpoints (and only those), comments, pin and archive, listing and paging,
 * and the refusals. No test touches a network: deps.fetch is a fake that records every request.
 */

const YOUTUBE = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
const INSTAGRAM = "https://www.instagram.com/p/Cabc123/";
const APP_ID = "meta-app-id";
const APP_SECRET = "meta-app-secret";

interface FakeRequest {
  url: URL;
  init: RequestInit | undefined;
}

const requests: FakeRequest[] = [];
let answer: (url: URL) => Response | Promise<Response> = () => new Response("{}", { status: 404 });

const fakeFetch: typeof globalThis.fetch = async (input, init) => {
  const url = new URL(
    typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
  );
  requests.push({ url, init });
  return answer(url);
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let t: TestApp;
let client: Client;
let other: Client;
let cookies: Record<"admin" | "manager" | "editor", CookieHeader>;
let editorId: string;

beforeAll(async () => {
  t = await buildTestApp({
    fetch: fakeFetch,
    env: { META_APP_ID: APP_ID, META_APP_SECRET: APP_SECRET },
  });
});

afterAll(async () => {
  await t.close();
});

beforeEach(async () => {
  t.clock.set(Date.now());
  requests.length = 0;
  answer = () => new Response("{}", { status: 404 });
  const admin = await createUser({ role: "ADMIN" });
  const manager = await createUser({ role: "MANAGER" });
  const editor = await createUser({ role: "EDITOR", name: "Layla Editor" });
  editorId = editor.id;
  cookies = {
    admin: await sessionCookieFor(admin),
    manager: await sessionCookieFor(manager),
    editor: await sessionCookieFor(editor),
  };
  client = await createClient({ name: "Qahwa Co" });
  other = await createClient({ name: "Dar Beauty" });
});

afterEach(() => {
  // Whatever a test did, the server only ever asked a provider's own endpoint host.
  const allowed = new Set<string>(Object.values(OEMBED_HOSTS));
  for (const { url } of requests) {
    expect(url.protocol).toBe("https:");
    expect(allowed.has(url.hostname)).toBe(true);
  }
});

/* ── helpers ── */

type Who = keyof typeof cookies | "nobody";

function call(method: "GET" | "POST" | "PATCH", url: string, who: Who, payload?: unknown) {
  return t.app.inject({
    method,
    url,
    headers: browserHeaders(who === "nobody" ? undefined : cookies[who]),
    ...(payload === undefined ? {} : { payload: payload as object }),
  });
}

const add = (body: CreateBrainstormItemInput | Record<string, unknown>, who: Who = "editor") =>
  call("POST", "/v1/brainstorm", who, body);

async function addOk(body: CreateBrainstormItemInput | Record<string, unknown>) {
  const response = await add(body);
  expect(response.statusCode, response.body).toBe(201);
  return response.json<BrainstormItemDto>();
}

const list = async (query = "", who: Who = "editor") => {
  const response = await call("GET", `/v1/brainstorm${query}`, who);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<BrainstormListResponse>();
};

const note = (clientId: string, text = "An idea", extra: Record<string, unknown> = {}) =>
  addOk({ clientId, kind: "NOTE", text, ...extra });

/** A row with a chosen age, for ordering tests. */
function seed(
  clientId: string,
  minutesAgo: number,
  fields: { pinned?: boolean; title?: string } = {},
) {
  return testDb().brainstormItem.create({
    data: {
      clientId,
      kind: "NOTE",
      title: fields.title ?? `Item ${minutesAgo}`,
      text: "x",
      pinned: fields.pinned ?? false,
      createdAt: new Date(Date.now() - minutesAgo * 60_000),
    },
  });
}

async function voiceUpload(clientId: string, fields: Record<string, unknown> = {}) {
  return testDb().upload.create({
    data: {
      clientId,
      kind: "VOICE_NOTE",
      status: "READY",
      fileName: "idea.webm",
      mimeType: "audio/webm",
      ...fields,
    },
  });
}

describe("adding items", () => {
  it("saves a note, an image and a plain link, with who added each", async () => {
    const saved = await note(client.id, "  Shoot the roastery at dawn  ", { title: "Dawn shoot" });
    expect(saved).toMatchObject({
      kind: "NOTE",
      title: "Dawn shoot",
      text: "Shoot the roastery at dawn",
      url: null,
      provider: null,
      embed: null,
      uploadId: null,
      pinned: false,
      commentCount: 0,
      archivedAt: null,
      client: { id: client.id, name: "Qahwa Co" },
      createdBy: { id: editorId, name: "Layla Editor" },
    });

    const image = await addOk({
      clientId: client.id,
      kind: "IMAGE",
      url: "https://cdn.example/moodboard/a.jpg",
      text: "Warm light",
    });
    expect(image).toMatchObject({ kind: "IMAGE", url: "https://cdn.example/moodboard/a.jpg" });

    const link = await addOk({
      clientId: client.id,
      kind: "LINK",
      url: "https://example.com/post",
    });
    expect(link).toMatchObject({ kind: "LINK", provider: null, embed: null, title: "" });
    expect(requests).toHaveLength(0);
    expect((await list(`?clientId=${client.id}`)).items).toHaveLength(3);
  });

  it("lets every team role add", async () => {
    for (const who of ["admin", "manager", "editor"] as const) {
      expect((await add({ clientId: client.id, kind: "NOTE", text: who }, who)).statusCode).toBe(
        201,
      );
    }
    expect((await add({ clientId: client.id, kind: "NOTE", text: "x" }, "nobody")).statusCode).toBe(
      401,
    );
  });

  it("tells open screens through entity.updated", async () => {
    const saved = await note(client.id);
    const events = await testDb().realtimeEvent.findMany({ where: { type: "entity.updated" } });
    expect(events.map((event) => event.payload)).toEqual([
      { entity: "brainstorm", id: saved.id, clientId: client.id, campaignId: null },
    ]);
  });

  it.each([
    [{ kind: "LINK", url: "javascript:alert(1)" }],
    [{ kind: "LINK", url: "ftp://example.com/a" }],
    [{ kind: "LINK", url: "not a link" }],
    [{ kind: "NOTE", text: "   " }],
    [{ kind: "IMAGE", url: "http://cdn.example/a.jpg" }],
    [{ kind: "VOICE" }],
    [{ kind: "LINK", url: "https://example.com", title: "t".repeat(201) }],
  ])("refuses %j", async (body) => {
    const response = await add({ clientId: client.id, ...body });
    expect(response.statusCode).toBe(400);
    expect(await testDb().brainstormItem.count()).toBe(0);
  });

  it("is a 404 for an unknown or archived client", async () => {
    expect((await add({ clientId: "nope", kind: "NOTE", text: "x" })).statusCode).toBe(404);
    const gone = await createClient({ archivedAt: new Date() });
    expect((await add({ clientId: gone.id, kind: "NOTE", text: "x" })).statusCode).toBe(404);
  });
});

describe("link previews", () => {
  it("shows a YouTube link's title, author and thumbnail, and keeps none of its html", async () => {
    answer = () =>
      jsonResponse({
        title: "How we roast",
        author_name: "Qahwa Co",
        thumbnail_url: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
        html: '<iframe src="https://evil.example"></iframe><script>alert(1)</script>',
        type: "video",
      });
    const item = await addOk({ clientId: client.id, kind: "LINK", url: YOUTUBE });
    expect(item.provider).toBe("YOUTUBE");
    expect(item.embed).toEqual({
      provider: "YOUTUBE",
      title: "How we roast",
      authorName: "Qahwa Co",
      thumbnailUrl: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
    });

    expect(requests).toHaveLength(1);
    const [request] = requests;
    expect(request?.url.origin).toBe("https://www.youtube.com");
    expect(request?.url.pathname).toBe("/oembed");
    expect(request?.url.searchParams.get("url")).toBe(YOUTUBE);
    // A redirect would leave the provider's host, and a slow provider must not hold the save.
    expect(request?.init?.redirect).toBe("error");
    expect(request?.init?.signal).toBeInstanceOf(AbortSignal);

    const row = await testDb().brainstormItem.findUniqueOrThrow({ where: { id: item.id } });
    expect(Object.keys(row.embed as object).sort()).toEqual([
      "authorName",
      "provider",
      "thumbnailUrl",
      "title",
    ]);
    expect(JSON.stringify(row)).not.toMatch(/iframe|script/);
    expect((await list(`?clientId=${client.id}`)).items[0]?.embed?.title).toBe("How we roast");
  });

  it.each([
    ["VIMEO", "https://vimeo.com/76979871", "https://vimeo.com", "/api/oembed.json"],
    [
      "TIKTOK",
      "https://www.tiktok.com/@qahwa/video/6718335390845095173",
      "https://www.tiktok.com",
      "/oembed",
    ],
  ])("asks %s's own endpoint", async (provider, url, origin, pathname) => {
    answer = () => jsonResponse({ title: "A clip", author_name: "qahwa" });
    const item = await addOk({ clientId: client.id, kind: "LINK", url });
    expect(item.embed).toMatchObject({ provider, title: "A clip", thumbnailUrl: null });
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url.origin).toBe(origin);
    expect(requests[0]?.url.pathname).toBe(pathname);
    expect(requests[0]?.url.searchParams.get("url")).toBe(url);
  });

  it.each([
    ["Instagram post", INSTAGRAM, "graph.facebook.com", "instagram_oembed"],
    [
      "Facebook post",
      "https://www.facebook.com/qahwa/posts/123",
      "graph.facebook.com",
      "oembed_post",
    ],
    [
      "Facebook video",
      "https://www.facebook.com/qahwa/videos/123",
      "graph.facebook.com",
      "oembed_video",
    ],
    ["Facebook reel", "https://www.facebook.com/reel/123", "graph.facebook.com", "oembed_video"],
    ["Threads post", "https://www.threads.net/@qahwa/post/Cabc", "graph.threads.net", null],
  ])("asks Meta's fixed endpoint for a %s", async (_name, url, host, endpoint) => {
    // What Meta answers today: the embed markup and no title, author or thumbnail.
    answer = () => jsonResponse({ provider_name: "Meta", html: "<blockquote>x</blockquote>" });
    const response = await add({ clientId: client.id, kind: "LINK", url });
    const item = response.json<BrainstormItemDto>();
    expect(item.embed).toMatchObject({ authorName: null, title: null, thumbnailUrl: null });
    expect(item.embed?.provider).toBe(item.provider);

    expect(requests).toHaveLength(1);
    const request = requests[0]?.url;
    expect(request?.origin).toBe(`https://${host}`);
    expect(request?.pathname).toBe(
      endpoint === null ? "/v1.0/oembed" : `/${t.deps.config.META_GRAPH_VERSION}/${endpoint}`,
    );
    expect(request?.searchParams.get("url")).toBe(url);
    // Meta answers public posts without a token, so the app's secret never leaves the server.
    expect(request?.searchParams.has("access_token")).toBe(false);
    expect(request?.href).not.toContain(APP_SECRET);
    expect(request?.href).not.toContain(APP_ID);
  });

  it.each([
    ["the request fails", () => Promise.reject(new TypeError("fetch failed"))],
    ["the provider is down", () => new Response("Bad gateway", { status: 502 })],
    ["the provider says the link is private", () => jsonResponse({ error: "forbidden" }, 403)],
    ["the answer isn't JSON", () => new Response("<html>hello</html>", { status: 200 })],
    ["the answer is a list", () => jsonResponse(["a", "b"])],
    [
      "the answer is far too big",
      () => new Response(JSON.stringify({ title: "x".repeat(200_000) }), { status: 200 }),
    ],
  ])("still saves the link when %s", async (_name, respond) => {
    answer = respond;
    const response = await add({
      clientId: client.id,
      kind: "LINK",
      url: YOUTUBE,
      title: "Keep me",
    });
    expect(response.statusCode, response.body).toBe(201);
    expect(response.json<BrainstormItemDto>()).toMatchObject({
      title: "Keep me",
      url: YOUTUBE,
      provider: "YOUTUBE",
      embed: null,
    });
    expect(await testDb().brainstormItem.count()).toBe(1);
  });

  it("needs no Meta app to preview a Meta link", () => {
    const bare = { META_GRAPH_VERSION: "v26.0" };
    expect(oembedRequestUrl(INSTAGRAM, bare)?.url).toBe(
      `https://graph.facebook.com/v26.0/instagram_oembed?omitscript=true&url=${encodeURIComponent(INSTAGRAM)}`,
    );
    expect(oembedRequestUrl(YOUTUBE, bare)?.url).toMatch(/^https:\/\/www\.youtube\.com\/oembed\?/);
    expect(oembedRequestUrl("https://example.com/post/1", bare)).toBeNull();
  });

  it("keeps only plain text and an https thumbnail of what a provider says", async () => {
    answer = () =>
      jsonResponse({
        title: `  ${"t".repeat(400)}  `,
        author_name: 42,
        thumbnail_url: "http://i.ytimg.com/vi/x/hq.jpg",
      });
    const item = await addOk({ clientId: client.id, kind: "LINK", url: YOUTUBE });
    expect(item.embed?.title).toBe("t".repeat(300));
    expect(item.embed?.authorName).toBeNull();
    expect(item.embed?.thumbnailUrl).toBeNull();
  });

  it.each([
    "https://evil.example/oembed?url=https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "http://169.254.169.254/latest/meta-data/",
    "https://www.youtube.com.evil.example/watch?v=dQw4w9WgXcQ",
    "https://evilyoutube.com/watch?v=dQw4w9WgXcQ",
    "https://user@www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://localhost:4000/v1/health",
    "http://127.0.0.1:6379/",
    "http://[::1]/",
  ])("never requests anything for %s", async (url) => {
    const item = await addOk({ clientId: client.id, kind: "LINK", url });
    expect(item).toMatchObject({ url, provider: null, embed: null });
    expect(requests).toHaveLength(0);
  });

  it("does not ask a provider about a note or an image that mentions its link", async () => {
    await note(client.id, YOUTUBE);
    await addOk({ clientId: client.id, kind: "IMAGE", url: "https://i.ytimg.com/vi/x/hq.jpg" });
    expect(requests).toHaveLength(0);
  });
});

describe("voice notes", () => {
  it("saves a finished recording of the same client", async () => {
    const upload = await voiceUpload(client.id);
    const item = await addOk({
      clientId: client.id,
      kind: "VOICE",
      uploadId: upload.id,
      title: "Hook idea",
    });
    expect(item).toMatchObject({
      kind: "VOICE",
      uploadId: upload.id,
      url: null,
      title: "Hook idea",
    });
  });

  it("refuses one that isn't ready, isn't a voice note, is archived or is another client's", async () => {
    const uploading = await voiceUpload(client.id, { status: "UPLOADING" });
    const footage = await voiceUpload(client.id, { kind: "FOOTAGE" });
    const archived = await voiceUpload(client.id, { archivedAt: new Date() });
    const theirs = await voiceUpload(other.id);
    const attempt = (uploadId: string) => add({ clientId: client.id, kind: "VOICE", uploadId });

    expect((await attempt(uploading.id)).statusCode).toBe(422);
    for (const upload of [footage, archived, theirs]) {
      expect((await attempt(upload.id)).statusCode).toBe(404);
    }
    expect((await attempt("nope")).statusCode).toBe(404);
    expect(await testDb().brainstormItem.count()).toBe(0);
  });
});

describe("listing", () => {
  it("puts pinned items first, then the newest", async () => {
    await seed(client.id, 30, { title: "oldest" });
    await seed(client.id, 20, { title: "pinned old", pinned: true });
    await seed(client.id, 10, { title: "newest" });
    await seed(client.id, 5, { title: "pinned new", pinned: true });
    const { items, nextCursor } = await list(`?clientId=${client.id}`);
    expect(items.map((item) => item.title)).toEqual([
      "pinned new",
      "pinned old",
      "newest",
      "oldest",
    ]);
    expect(nextCursor).toBeNull();
  });

  it("pages with a cursor, once through", async () => {
    for (let minutes = 1; minutes <= 5; minutes++) await seed(client.id, minutes);
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const query: string = `?clientId=${client.id}&limit=2${cursor ? `&cursor=${cursor}` : ""}`;
      const page: BrainstormListResponse = await list(query);
      seen.push(...page.items.map((item) => item.title));
      cursor = page.nextCursor;
      pages += 1;
    } while (cursor && pages < 10);
    expect(pages).toBe(3);
    expect(seen).toEqual(["Item 1", "Item 2", "Item 3", "Item 4", "Item 5"]);
  });

  it("filters by kind and leaves archived items out unless asked", async () => {
    await note(client.id, "a note");
    await addOk({ clientId: client.id, kind: "LINK", url: "https://example.com/a" });
    const away = await note(client.id, "put away");
    await call("PATCH", `/v1/brainstorm/${away.id}`, "editor", { archived: true });

    expect((await list(`?clientId=${client.id}&kind=LINK`)).items.map((item) => item.kind)).toEqual(
      ["LINK"],
    );
    expect((await list(`?clientId=${client.id}`)).items).toHaveLength(2);
    const all = await list(`?clientId=${client.id}&includeArchived=true`);
    expect(all.items).toHaveLength(3);
    expect(all.items.find((item) => item.id === away.id)?.archivedAt).not.toBeNull();
  });

  it("lists every active client's notebook without a client, and none of an archived client's", async () => {
    await note(client.id);
    await note(other.id);
    const gone = await createClient({ name: "Gone Co" });
    await note(gone.id);
    await testDb().client.update({ where: { id: gone.id }, data: { archivedAt: new Date() } });
    const clients = (await list()).items.map((item) => item.client.name).sort();
    expect(clients).toEqual(["Dar Beauty", "Qahwa Co"]);
  });

  it("is a 404 for an unknown or archived client, and a 400 for a bad query", async () => {
    expect((await call("GET", "/v1/brainstorm?clientId=nope", "editor")).statusCode).toBe(404);
    const gone = await createClient({ archivedAt: new Date() });
    expect((await call("GET", `/v1/brainstorm?clientId=${gone.id}`, "editor")).statusCode).toBe(
      404,
    );
    expect((await call("GET", "/v1/brainstorm?kind=POEM", "editor")).statusCode).toBe(400);
    expect((await call("GET", "/v1/brainstorm?limit=1000", "editor")).statusCode).toBe(400);
  });
});

describe("changing an item", () => {
  it("edits the title and text, pins and archives, and brings it back", async () => {
    const saved = await note(client.id, "first");
    const patch = (body: object) =>
      call("PATCH", `/v1/brainstorm/${saved.id}?clientId=${client.id}`, "manager", body);

    const edited = await patch({ title: "  Renamed ", text: "second" });
    expect(edited.json<BrainstormItemDto>()).toMatchObject({ title: "Renamed", text: "second" });

    expect((await patch({ pinned: true })).json<BrainstormItemDto>().pinned).toBe(true);

    t.clock.set(Date.UTC(2026, 9, 11, 9, 0, 0));
    const archived = (await patch({ archived: true })).json<BrainstormItemDto>();
    expect(archived.archivedAt).toBe("2026-10-11T09:00:00.000Z");
    // Archiving twice keeps the first time.
    t.clock.set(Date.UTC(2026, 9, 12, 9, 0, 0));
    expect((await patch({ archived: true })).json<BrainstormItemDto>().archivedAt).toBe(
      archived.archivedAt,
    );
    expect((await list(`?clientId=${client.id}`)).items).toHaveLength(0);

    expect((await patch({ archived: false })).json<BrainstormItemDto>().archivedAt).toBeNull();
    expect((await list(`?clientId=${client.id}`)).items).toHaveLength(1);

    const events = await testDb().realtimeEvent.count({ where: { type: "entity.updated" } });
    expect(events).toBe(6);
  });

  it("lets a link's title be cleared but never a note's text", async () => {
    const link = await addOk({
      clientId: client.id,
      kind: "LINK",
      url: "https://example.com",
      title: "Named",
    });
    const cleared = await call("PATCH", `/v1/brainstorm/${link.id}`, "editor", {
      title: "",
      text: "",
    });
    expect(cleared.json<BrainstormItemDto>()).toMatchObject({ title: "", text: "" });

    const saved = await note(client.id, "keep");
    const refused = await call("PATCH", `/v1/brainstorm/${saved.id}`, "editor", { text: "  " });
    expect(refused.statusCode).toBe(422);
    expect(
      (await testDb().brainstormItem.findUniqueOrThrow({ where: { id: saved.id } })).text,
    ).toBe("keep");
  });

  it("is a 404 for another client's item, an unknown one, or an archived client's", async () => {
    const mine = await note(client.id);
    const wrongClient = await call(
      "PATCH",
      `/v1/brainstorm/${mine.id}?clientId=${other.id}`,
      "editor",
      { pinned: true },
    );
    const unknown = await call("PATCH", `/v1/brainstorm/nope?clientId=${other.id}`, "editor", {
      pinned: true,
    });
    expect(wrongClient.statusCode).toBe(404);
    expect(wrongClient.json()).toEqual(unknown.json());
    expect(
      (await testDb().brainstormItem.findUniqueOrThrow({ where: { id: mine.id } })).pinned,
    ).toBe(false);

    await testDb().client.update({ where: { id: client.id }, data: { archivedAt: new Date() } });
    expect(
      (await call("PATCH", `/v1/brainstorm/${mine.id}`, "editor", { pinned: true })).statusCode,
    ).toBe(404);
  });

  it("refuses an empty change", async () => {
    const saved = await note(client.id);
    expect((await call("PATCH", `/v1/brainstorm/${saved.id}`, "editor", {})).statusCode).toBe(400);
  });
});

describe("comments", () => {
  it("lists them oldest first and counts them on the item", async () => {
    const saved = await note(client.id);
    const post = (text: string, who: Who) =>
      call("POST", `/v1/brainstorm/${saved.id}/comments`, who, { text });
    const first = await post("  Love the dawn light  ", "editor");
    expect(first.statusCode, first.body).toBe(201);
    expect(first.json<BrainstormCommentDto>()).toMatchObject({
      itemId: saved.id,
      text: "Love the dawn light",
      author: { id: editorId, name: "Layla Editor" },
    });
    await post("Can we do it Friday?", "manager");

    const comments = await call(
      "GET",
      `/v1/brainstorm/${saved.id}/comments?clientId=${client.id}`,
      "admin",
    );
    expect(
      comments.json<{ items: BrainstormCommentDto[] }>().items.map((item) => item.text),
    ).toEqual(["Love the dawn light", "Can we do it Friday?"]);
    expect((await list(`?clientId=${client.id}`)).items[0]?.commentCount).toBe(2);

    const events = await testDb().realtimeEvent.findMany({ where: { type: "entity.updated" } });
    expect(events.map((event) => (event.payload as { id: string }).id)).toEqual([
      saved.id,
      saved.id,
      saved.id,
    ]);
  });

  it("refuses an empty or over-long comment", async () => {
    const saved = await note(client.id);
    const post = (text: string) =>
      call("POST", `/v1/brainstorm/${saved.id}/comments`, "editor", { text });
    expect((await post("   ")).statusCode).toBe(400);
    expect((await post("x".repeat(2001))).statusCode).toBe(400);
    expect(await testDb().brainstormComment.count()).toBe(0);
  });

  it("is a 404 for another client's item, an unknown one, or an archived client's", async () => {
    const mine = await note(client.id);
    for (const url of [
      `/v1/brainstorm/${mine.id}/comments?clientId=${other.id}`,
      "/v1/brainstorm/nope/comments",
    ]) {
      expect((await call("GET", url, "editor")).statusCode).toBe(404);
      expect((await call("POST", url, "editor", { text: "hi" })).statusCode).toBe(404);
    }
    await testDb().client.update({ where: { id: client.id }, data: { archivedAt: new Date() } });
    expect((await call("GET", `/v1/brainstorm/${mine.id}/comments`, "editor")).statusCode).toBe(
      404,
    );
    expect(await testDb().brainstormComment.count()).toBe(0);
  });
});
