#!/usr/bin/env node
// @ts-check
/*
 * Deploys dist-hostinger/ (scripts/hostinger-package.mjs) through Hostinger's API, the same steps as
 * "Upload new files" then "Save and redeploy" in hPanel (docs/HOSTINGER.md): the API first, because a
 * web app that runs ahead of its API still loads, then the web app. It stops at the first build that
 * fails or app that doesn't answer, so the web app never goes out ahead of a broken API. A failed
 * build leaves the running version in place.
 *
 *   HOSTINGER_API_TOKEN=… node scripts/hostinger-deploy.mjs
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const API = "https://developers.hostinger.com";
const ROOT = path.resolve(import.meta.dirname, "..");

export const APPS = [
  {
    domain: "api.enmo.marketing",
    zip: "enmo-api.zip",
    appType: "fastify",
    healthUrl: "https://api.enmo.marketing/readyz",
  },
  {
    domain: "app.enmo.marketing",
    zip: "enmo-web.zip",
    // Not next: that preset would run `npm run start` as its build step.
    appType: "express",
    healthUrl: "https://app.enmo.marketing/login",
  },
];

/** @param {number} ms */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * @param {string} token
 * @param {typeof fetch} fetcher
 */
function client(token, fetcher) {
  /**
   * @param {string} method
   * @param {string} route
   * @param {unknown} [body]
   */
  return async (method, route, body) => {
    const response = await fetcher(`${API}${route}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 500);
      throw new Error(`${method} ${route} answered ${response.status}: ${detail}`);
    }
    return response.json();
  };
}

/**
 * One app: upload its zip over TUS, start the build, wait for it, check the app answers.
 *
 * @param {(typeof APPS)[number]} app
 * @param {{
 *   token: string;
 *   archive: Uint8Array;
 *   fetcher?: typeof fetch;
 *   log?: (line: string) => void;
 *   pollMs?: number;
 *   buildTimeoutMs?: number;
 *   healthAttempts?: number;
 * }} options
 */
export async function deployApp(app, options) {
  const {
    token,
    archive,
    fetcher = fetch,
    log = console.log,
    pollMs = 10_000,
    buildTimeoutMs = 20 * 60_000,
    healthAttempts = 30,
  } = options;
  const call = client(token, fetcher);
  const { domain, zip } = app;

  const sites = await call("GET", `/api/hosting/v1/websites?domain=${domain}`);
  const username = sites.data?.find(
    (/** @type {{domain: string}} */ s) => s.domain === domain,
  )?.username;
  if (!username) throw new Error(`${domain} is not a website this token can see`);
  const base = `/api/hosting/v1/accounts/${username}/websites/${domain}/nodejs/builds`;

  log(`${domain}: uploading ${zip} (${archive.byteLength} bytes)`);
  const upload = await call("POST", "/api/hosting/v1/files/upload-urls", { username, domain });
  const target = `${upload.url.replace(/\/$/, "")}/${zip}?override=true`;
  const tus = {
    "X-Auth": upload.auth_key,
    "X-Auth-Rest": upload.rest_auth_key,
    "Tus-Resumable": "1.0.0",
  };
  const created = await fetcher(target, {
    method: "POST",
    headers: { ...tus, "Upload-Length": String(archive.byteLength), "Upload-Offset": "0" },
  });
  if (created.status !== 201)
    throw new Error(`${domain}: creating the upload answered ${created.status}`);
  const sent = await fetcher(target, {
    method: "PATCH",
    headers: { ...tus, "Content-Type": "application/offset+octet-stream", "Upload-Offset": "0" },
    body: archive,
  });
  if (sent.status !== 204 || sent.headers.get("upload-offset") !== String(archive.byteLength)) {
    throw new Error(`${domain}: the upload answered ${sent.status} and did not finish`);
  }

  // What hPanel saved for this app; a brand new app has none yet (404).
  const saved = await call("GET", `${base}/settings`).catch(() => null);
  const build = await call("POST", base, {
    node_version: saved?.node_version ?? 22,
    app_type: app.appType,
    root_directory: saved?.root_directory ?? ".",
    output_directory: saved?.output_directory ?? ".",
    build_script: saved?.build_script ?? "",
    entry_file: "start.mjs",
    package_manager: "npm",
    source_type: "archive",
    source_options: { archive_path: zip },
  });
  log(`${domain}: build ${build.uuid} started`);

  const deadline = Date.now() + buildTimeoutMs;
  for (;;) {
    const { state } = await call("GET", `${base}/${build.uuid}`);
    if (state === "completed") break;
    if (state === "failed") {
      const { logs } = await call("GET", `${base}/${build.uuid}/logs`);
      throw new Error(
        `${domain}: build failed; the running version stays\n${String(logs).slice(-2000)}`,
      );
    }
    if (Date.now() > deadline) throw new Error(`${domain}: build still ${state} at the time limit`);
    await wait(pollMs);
  }

  for (let attempt = 1; ; attempt += 1) {
    const answer = await fetcher(app.healthUrl, { redirect: "manual" }).catch(() => null);
    if (answer?.ok) break;
    if (attempt >= healthAttempts) {
      throw new Error(
        `${domain}: built, but ${app.healthUrl} answered ${answer?.status ?? "nothing"}`,
      );
    }
    await wait(pollMs);
  }
  log(`${domain}: live and answering`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const token = process.env.HOSTINGER_API_TOKEN;
  if (!token) throw new Error("HOSTINGER_API_TOKEN is not set");
  for (const app of APPS) {
    const archive = await readFile(path.join(ROOT, "dist-hostinger", app.zip));
    await deployApp(app, { token, archive });
  }
}
