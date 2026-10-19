import { afterEach, describe, expect, it, vi } from "vitest";
import { forwardedVisitor, proxyFromNode } from "./node-proxy";

const APP = "https://app.enmo.marketing";
const SECRET = "s".repeat(40);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("forwardedVisitor", () => {
  it("believes only the hop the host's own proxy appended", () => {
    const request = new Request(`${APP}/v1/auth/me`, {
      headers: { "x-forwarded-for": "6.6.6.6, 198.51.100.4" },
    });
    expect(forwardedVisitor(request)).toBe("198.51.100.4");
  });

  it("knows no visitor without X-Forwarded-For", () => {
    expect(forwardedVisitor(new Request(`${APP}/v1/auth/me`))).toBeNull();
    const blank = new Request(`${APP}/v1/auth/me`, { headers: { "x-forwarded-for": " , " } });
    expect(forwardedVisitor(blank)).toBeNull();
  });
});

describe("proxyFromNode", () => {
  it("forwards to API_ORIGIN for the visitor and drops the headers fetch already applied", async () => {
    vi.stubEnv("API_ORIGIN", "https://api.enmo.marketing");
    vi.stubEnv("EDGE_PROXY_SECRET", SECRET);
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init: RequestInit) => {
        calls.push({ url, init });
        return Promise.resolve(
          new Response('{"ok":true}', {
            headers: [
              ["content-type", "application/json"],
              ["content-encoding", "gzip"],
              ["content-length", "999"],
              ["set-cookie", "enmo_session=abc; Path=/; HttpOnly"],
            ],
          }),
        );
      }),
    );

    const response = await proxyFromNode(
      new Request(`${APP}/v1/auth/me?x=1`, { headers: { "x-forwarded-for": "198.51.100.4" } }),
    );

    expect(calls[0]!.url).toBe("https://api.enmo.marketing/v1/auth/me?x=1");
    const sent = calls[0]!.init.headers as Headers;
    expect(sent.get("x-enmo-client-ip")).toBe("198.51.100.4");
    expect(sent.get("x-enmo-edge-auth")).toBe(SECRET);
    // Hostinger routes on X-Forwarded-Host: the app's host would send the request back to the app.
    expect(sent.get("x-forwarded-host")).toBeNull();
    expect(sent.get("x-forwarded-proto")).toBe("https");
    expect(response.headers.get("content-encoding")).toBeNull();
    expect(response.headers.get("content-length")).toBeNull();
    expect(response.headers.getSetCookie()).toEqual(["enmo_session=abc; Path=/; HttpOnly"]);
    expect(await response.json()).toEqual({ ok: true });
  });

  it("answers 503 until API_ORIGIN is set", async () => {
    vi.stubEnv("API_ORIGIN", "");
    const response = await proxyFromNode(new Request(`${APP}/v1/auth/me`));
    expect(response.status).toBe(503);
  });
});
