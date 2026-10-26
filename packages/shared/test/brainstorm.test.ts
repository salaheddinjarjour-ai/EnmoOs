import { describe, expect, it } from "vitest";
import {
  BrainstormListQuery,
  CreateBrainstormCommentRequest,
  CreateBrainstormItemRequest,
  UpdateBrainstormItemRequest,
  brainstormLinkHost,
  brainstormProviderOf,
  youtubeEmbedSrc,
  youtubeVideoId,
} from "../src";

describe("brainstormProviderOf", () => {
  it.each([
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "YOUTUBE"],
    ["https://youtu.be/dQw4w9WgXcQ", "YOUTUBE"],
    ["https://m.youtube.com/shorts/dQw4w9WgXcQ", "YOUTUBE"],
    ["https://vimeo.com/76979871", "VIMEO"],
    ["https://www.tiktok.com/@scout2015/video/6718335390845095173", "TIKTOK"],
    ["https://www.instagram.com/p/Cabc123/", "INSTAGRAM"],
    ["https://www.facebook.com/page/posts/1", "FACEBOOK"],
    ["https://fb.watch/abc/", "FACEBOOK"],
    ["https://www.threads.net/@someone/post/Cabc", "THREADS"],
    ["HTTPS://WWW.YOUTUBE.COM/watch?v=dQw4w9WgXcQ", "YOUTUBE"],
    ["http://youtu.be:80/dQw4w9WgXcQ", "YOUTUBE"],
  ] as const)("reads %s as %s", (url, provider) => {
    expect(brainstormProviderOf(url)).toBe(provider);
  });

  it.each([
    "https://example.com/watch?v=dQw4w9WgXcQ",
    "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ",
    "https://evilyoutube.com/watch?v=dQw4w9WgXcQ",
    "https://example.com/?next=https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://user@www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://example.com\\@www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://www.youtube.com./watch?v=dQw4w9WgXcQ",
    "javascript:alert(1)//youtube.com",
    "ftp://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "www.youtube.com/watch?v=dQw4w9WgXcQ",
  ])("treats %s as a plain link", (url) => {
    expect(brainstormProviderOf(url)).toBeNull();
  });

  it("has no provider for a missing address", () => {
    expect(brainstormProviderOf(null)).toBeNull();
    expect(brainstormLinkHost("not a link")).toBeNull();
  });
});

describe("youtubeVideoId", () => {
  const ID = "dQw4w9WgXcQ";

  it.each([
    `https://www.youtube.com/watch?v=${ID}`,
    `https://www.youtube.com/watch?feature=share&v=${ID}&t=10s`,
    `https://youtu.be/${ID}?si=abc`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/live/${ID}?feature=share`,
    `https://www.youtube-nocookie.com/embed/${ID}`,
  ])("finds the id in %s", (url) => {
    expect(youtubeVideoId(url)).toBe(ID);
  });

  it.each([
    "https://www.youtube.com/watch?v=short",
    "https://www.youtube.com/watch?v=<script>alert(1)</script>",
    "https://www.youtube.com/channel/UCabc",
    "https://www.youtube.com/watch",
    `https://example.com/watch?v=${ID}`,
    `https://vimeo.com/${ID}`,
  ])("finds none in %s", (url) => {
    expect(youtubeVideoId(url)).toBeNull();
  });

  it("builds the player from the id alone, on the no-cookie host", () => {
    expect(youtubeEmbedSrc("dQw4w9WgXcQ")).toBe(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    );
  });
});

describe("CreateBrainstormItemRequest", () => {
  it("takes a link, a note, an image and a voice note", () => {
    const link = CreateBrainstormItemRequest.parse({
      clientId: "c1",
      kind: "LINK",
      url: " https://youtu.be/dQw4w9WgXcQ ",
    });
    expect(link).toMatchObject({ url: "https://youtu.be/dQw4w9WgXcQ", title: "", text: "" });
    expect(
      CreateBrainstormItemRequest.parse({ clientId: "c1", kind: "NOTE", text: " idea " }),
    ).toMatchObject({ text: "idea" });
    expect(
      CreateBrainstormItemRequest.parse({
        clientId: "c1",
        kind: "IMAGE",
        url: "https://cdn.example/a.jpg",
      }).kind,
    ).toBe("IMAGE");
    expect(
      CreateBrainstormItemRequest.parse({ clientId: "c1", kind: "VOICE", uploadId: "u1" }).kind,
    ).toBe("VOICE");
  });

  it.each([
    { kind: "LINK", url: "javascript:alert(1)" },
    { kind: "LINK", url: "ftp://example.com/file" },
    { kind: "LINK", url: "not a link" },
    { kind: "NOTE", text: "   " },
    { kind: "NOTE" },
    { kind: "IMAGE", url: "http://cdn.example/a.jpg" },
    { kind: "VOICE" },
    { kind: "POEM", text: "x" },
  ])("refuses %j", (body) => {
    expect(CreateBrainstormItemRequest.safeParse({ clientId: "c1", ...body }).success).toBe(false);
  });
});

describe("the other requests", () => {
  it("updates any subset, but not nothing", () => {
    expect(UpdateBrainstormItemRequest.safeParse({ pinned: true }).success).toBe(true);
    expect(UpdateBrainstormItemRequest.safeParse({ archived: false, title: "x" }).success).toBe(
      true,
    );
    expect(UpdateBrainstormItemRequest.safeParse({}).success).toBe(false);
  });

  it("needs a comment to say something", () => {
    expect(CreateBrainstormCommentRequest.safeParse({ text: "  " }).success).toBe(false);
    expect(CreateBrainstormCommentRequest.parse({ text: " nice " }).text).toBe("nice");
  });

  it("reads the list query's defaults and booleans", () => {
    expect(BrainstormListQuery.parse({})).toMatchObject({ includeArchived: false, limit: 60 });
    expect(BrainstormListQuery.parse({ includeArchived: "true", limit: "5" })).toMatchObject({
      includeArchived: true,
      limit: 5,
    });
    expect(BrainstormListQuery.safeParse({ kind: "POEM" }).success).toBe(false);
    expect(BrainstormListQuery.safeParse({ limit: "1000" }).success).toBe(false);
  });
});
