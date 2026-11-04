import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

/*
 * scripts/hostinger-deploy.mjs against a stand-in for Hostinger's API: the upload, the build and the
 * health check run in order, and a failed build never reports the app as live.
 */

interface App {
  domain: string;
  zip: string;
  appType: string;
  healthUrl: string;
}

const moduleUrl = pathToFileURL(
  path.resolve(import.meta.dirname, "../../../scripts/hostinger-deploy.mjs"),
).href;
const { APPS, deployApp } = (await import(moduleUrl)) as {
  APPS: App[];
  deployApp: (
    app: App,
    options: {
      token: string;
      archive: Uint8Array;
      fetcher: typeof fetch;
      log: (line: string) => void;
      pollMs: number;
      healthAttempts: number;
    },
  ) => Promise<void>;
};

const API = APPS[0]!;
const ARCHIVE = new Uint8Array([1, 2, 3, 4]);

function hostinger(states: string[], health = 200) {
  const calls: Array<{ method: string; url: string; body?: unknown }> = [];
  const fetcher = ((url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    calls.push({ method, url, body: init.body });
    const json = (value: unknown) => Promise.resolve(Response.json(value));
    if (url.includes("/websites?domain=")) {
      return json({ data: [{ domain: API.domain, username: "u1" }] });
    }
    if (url.endsWith("/files/upload-urls")) {
      return json({ url: "https://files.test/up/", auth_key: "a", rest_auth_key: "r" });
    }
    if (url.startsWith("https://files.test") && method === "POST") {
      return Promise.resolve(new Response(null, { status: 201 }));
    }
    if (url.startsWith("https://files.test")) {
      return Promise.resolve(
        new Response(null, { status: 204, headers: { "upload-offset": String(ARCHIVE.length) } }),
      );
    }
    if (url.endsWith("/builds/settings")) return json({ node_version: 22, root_directory: "./" });
    if (url.endsWith("/nodejs/builds")) return json({ uuid: "b1", state: "pending" });
    if (url.endsWith("/builds/b1/logs")) return json({ logs: "npm ERR! nope", lines: 1 });
    if (url.endsWith("/builds/b1")) return json({ uuid: "b1", state: states.shift() });
    if (url === API.healthUrl) return Promise.resolve(new Response("ok", { status: health }));
    return Promise.reject(new Error(`unexpected ${method} ${url}`));
  }) as typeof fetch;
  return { calls, fetcher };
}

const deploy = (fetcher: typeof fetch) =>
  deployApp(API, {
    token: "t",
    archive: ARCHIVE,
    fetcher,
    log: () => {},
    pollMs: 0,
    healthAttempts: 2,
  });

describe("hostinger-deploy", () => {
  it("deploys the API before the web app", () => {
    expect(APPS.map((app) => app.domain)).toEqual(["api.enmo.marketing", "app.enmo.marketing"]);
  });

  it("uploads the zip, builds from it, waits and checks the app answers", async () => {
    const { calls, fetcher } = hostinger(["running", "completed"]);
    await deploy(fetcher);

    const upload = calls.filter((call) => call.url.startsWith("https://files.test"));
    expect(upload.map((call) => [call.method, call.url])).toEqual([
      ["POST", "https://files.test/up/enmo-api.zip?override=true"],
      ["PATCH", "https://files.test/up/enmo-api.zip?override=true"],
    ]);
    const start = calls.find((call) => call.url.endsWith("/nodejs/builds"))!;
    expect(start.url).toContain("/accounts/u1/websites/api.enmo.marketing/");
    expect(JSON.parse(start.body as string)).toMatchObject({
      node_version: 22,
      root_directory: "./",
      app_type: "fastify",
      entry_file: "start.mjs",
      source_type: "archive",
      source_options: { archive_path: "enmo-api.zip" },
    });
    expect(calls.at(-1)!.url).toBe(API.healthUrl);
  });

  it("stops with the build's logs when the build fails", async () => {
    const { calls, fetcher } = hostinger(["failed"]);
    await expect(deploy(fetcher)).rejects.toThrow(/build failed.*\n.*npm ERR! nope/);
    expect(calls.some((call) => call.url === API.healthUrl)).toBe(false);
  });

  it("fails when the built app doesn't answer", async () => {
    const { fetcher } = hostinger(["completed"], 503);
    await expect(deploy(fetcher)).rejects.toThrow(/answered 503/);
  });
});
