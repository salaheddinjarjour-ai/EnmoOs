import { afterEach, describe, expect, it, vi } from "vitest";
import { apiUrl, mediaUrl, resolveApiUrl, SAME_ORIGIN_API } from "./api";

describe("resolveApiUrl", () => {
  it("defaults to the local API and trims trailing slashes", () => {
    expect(resolveApiUrl(undefined)).toBe("http://localhost:4000");
    expect(resolveApiUrl("https://api.enmo.marketing/")).toBe("https://api.enmo.marketing");
  });

  it("turns same-origin into relative calls", () => {
    expect(resolveApiUrl(SAME_ORIGIN_API)).toBe("");
    expect(resolveApiUrl(` ${SAME_ORIGIN_API} `)).toBe("");
  });
});

describe("apiUrl", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("keeps an absolute API base", () => {
    expect(apiUrl("/v1/events", "https://api.enmo.marketing").toString()).toBe(
      "https://api.enmo.marketing/v1/events",
    );
  });

  it("resolves same-origin calls against the page's origin", () => {
    vi.stubGlobal("window", { location: { origin: "https://enmoos.example.workers.dev" } });
    expect(apiUrl("/v1/auth/me", "").toString()).toBe(
      "https://enmoos.example.workers.dev/v1/auth/me",
    );
  });
});

describe("mediaUrl", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("resolves an API path against the API, so a player or a link reaches it with the session", () => {
    expect(mediaUrl("/v1/uploads/u1/file", {}, "http://localhost:4000")).toBe(
      "http://localhost:4000/v1/uploads/u1/file",
    );
    vi.stubGlobal("window", { location: { origin: "https://enmoos.example.workers.dev" } });
    expect(mediaUrl("/v1/clips/k1/file", {}, "")).toBe(
      "https://enmoos.example.workers.dev/v1/clips/k1/file",
    );
  });

  it("asks for a download only when told to", () => {
    expect(mediaUrl("/v1/clips/k1/file", { download: true }, "http://localhost:4000")).toBe(
      "http://localhost:4000/v1/clips/k1/file?download=1",
    );
    expect(mediaUrl("/v1/clips/k1/file", { download: false }, "http://localhost:4000")).toBe(
      "http://localhost:4000/v1/clips/k1/file",
    );
  });

  it("has no address for nothing, or for anything that is not an API path", () => {
    expect(mediaUrl(null)).toBeNull();
    expect(mediaUrl("https://files.example/clients/c1/uploads/u1.mp4")).toBeNull();
    expect(mediaUrl("//evil.example/v1/x")).toBeNull();
    expect(mediaUrl("")).toBeNull();
  });
});
