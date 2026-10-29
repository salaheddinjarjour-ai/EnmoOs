#!/usr/bin/env node
// @ts-check
/*
 * After a deploy: sends one brief to the live API as an admin and reports whether the Manager's
 * intake ran clean, so a model call the provider refuses (live review item 15) is caught by the
 * people who deployed rather than by the next client brief. It signs in, opens a campaign, waits
 * for the Manager's reply in its thread, prints each intake attempt (with the provider's words
 * when the call failed), then archives the campaign, so nothing more is spent on it and it leaves
 * the Command Center, and signs out.
 *
 *   SMOKE_API_URL=https://api.enmo.marketing SMOKE_ORIGIN=https://app.enmo.marketing \
 *   SMOKE_EMAIL=<an admin's email> SMOKE_PASSWORD=<their password> node scripts/smoke-brief.mjs
 *
 * Credentials are read from the environment only and never printed or written anywhere. Optional:
 * SMOKE_CLIENT_ID (the client to brief for; none by default, so the Manager may ask which one),
 * SMOKE_TIMEOUT_MS (default 180000) for the Manager's reply. It spends one intake call (up to
 * three when the model's output is sent back), and a plan call if the Manager locks the brief
 * before the archive lands.
 *
 * Exit code 0 when the Manager answered and its last intake attempt was OK, 1 otherwise.
 */
import { setTimeout as sleep } from "node:timers/promises";

const POLL_INTERVAL_MS = 2_000;

/** @param {string} name */
function required(name) {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(`[smoke-brief] ${name} is not set`);
    process.exit(1);
  }
  return value;
}

const API = required("SMOKE_API_URL").replace(/\/+$/, "");
const ORIGIN = required("SMOKE_ORIGIN").replace(/\/+$/, "");
const EMAIL = required("SMOKE_EMAIL");
const PASSWORD = required("SMOKE_PASSWORD");
const CLIENT_ID = process.env.SMOKE_CLIENT_ID?.trim() || undefined;
const TIMEOUT_MS =
  Number(process.env.SMOKE_TIMEOUT_MS) > 0 ? Number(process.env.SMOKE_TIMEOUT_MS) : 180_000;

/** @param {string} message */
function log(message) {
  console.log(`[smoke-brief] ${message}`);
}

let cookie = "";

/**
 * One API call as the signed-in admin; throws with the API's own error text on a non-2xx.
 * @param {"GET" | "POST"} method
 * @param {string} path
 * @param {unknown} [body]
 * @returns {Promise<any>}
 */
async function call(method, path, body) {
  /** @type {Record<string, string>} */
  const headers = { origin: ORIGIN };
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(`${API}/v1${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text.slice(0, 500)}`);
  const session = response.headers.getSetCookie().find((line) => line.includes("="));
  if (session) cookie = session.split(";")[0] ?? "";
  return text ? JSON.parse(text) : null;
}

/** "OK" or "API_ERROR: <why>" for one stored attempt. */
async function describeRun(/** @type {{ id: string; attempt: number; outcome: string }} */ run) {
  if (run.outcome === "OK") return `attempt ${run.attempt}: OK`;
  const detail = await call("GET", `/agent-runs/${encodeURIComponent(run.id)}`);
  const issues = (detail.validationErrors ?? []).map(
    (/** @type {{ path: string; message: string }} */ issue) =>
      `${issue.path || "(whole)"}: ${issue.message}`,
  );
  return `attempt ${run.attempt}: ${run.outcome}${issues.length ? `\n    ${issues.join("\n    ")}` : ""}`;
}

async function main() {
  log(`signing in to ${API} as an admin`);
  await call("POST", "/auth/login", { email: EMAIL, password: PASSWORD });

  const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
  const campaign = await call("POST", "/campaigns", {
    ...(CLIENT_ID ? { clientId: CLIENT_ID } : {}),
    message: `Smoke test after a deploy (${stamp} UTC): two Instagram posts next week. Before you plan anything, ask me one question about the dates.`,
  });
  log(`opened campaign ${campaign.id}; waiting for the Manager's reply`);

  let ok = false;
  try {
    const deadline = Date.now() + TIMEOUT_MS;
    /** @type {{ kind: string; content: string } | undefined} */
    let reply;
    while (!reply && Date.now() < deadline) {
      await sleep(POLL_INTERVAL_MS);
      const { items } = await call(
        "GET",
        `/threads/${encodeURIComponent(campaign.threadId)}/messages`,
      );
      reply = items.find(
        (/** @type {{ role: string; agent: string | null }} */ message) =>
          message.role === "AGENT" && message.agent === "MANAGER",
      );
    }
    const { items: runs } = await call(
      "GET",
      `/campaigns/${encodeURIComponent(campaign.id)}/agent-runs?agent=MANAGER`,
    );
    const intake = runs.filter((/** @type {{ action: string }} */ run) => run.action === "intake");
    for (const run of intake) log(await describeRun(run));
    if (!reply) {
      log(`no reply from the Manager within ${TIMEOUT_MS / 1000}s (are the workers running?)`);
    } else {
      log(`the Manager replied (${reply.kind}): ${reply.content.slice(0, 200)}`);
    }
    ok = Boolean(reply) && intake.at(-1)?.outcome === "OK";
  } finally {
    await call("POST", `/campaigns/${encodeURIComponent(campaign.id)}/archive`).then(
      () => log("archived the smoke-test campaign"),
      (/** @type {unknown} */ error) => log(`could not archive it: ${String(error)}`),
    );
    await call("POST", "/auth/logout").catch(() => undefined);
  }
  log(ok ? "PASS: the Manager's intake ran clean" : "FAIL: see the attempts above");
  process.exit(ok ? 0 : 1);
}

main().catch((error) => {
  console.error(`[smoke-brief] ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
