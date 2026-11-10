/*
 * Milestone 0 proof harness (not shipped): ENMO's real design gateway (apps/api/src/design) in
 * front of the pinned OpenDesign daemon, plus a stand-in for an EnmoLab page that frames it.
 *
 *   daemon   127.0.0.1:7461   (~/bin/od-up.sh)
 *   gateway  localhost:7462   this file; the session is a test cookie set by /__enmo/enter
 *   host     localhost:7463   a page with ENMO-like chrome and the frame
 *
 * Run from apps/api:  PROOF_TOKEN=… pnpm exec tsx src/scripts/design-proof.ts
 * (scripts/design/proof-up.sh does it, with a token it generates.)
 * Synthetic content only. The cookie stands in for an ENMO session; the real wiring is Milestone 5.
 */
import { createServer, type IncomingMessage } from "node:http";
import { appendFileSync, writeFileSync } from "node:fs";
import { createDesignGateway, type DesignScope } from "../design/od-gateway";

const DAEMON = new URL(process.env.OD_UPSTREAM ?? "http://127.0.0.1:7461");
const GATEWAY_PORT = Number(process.env.PROOF_GATEWAY_PORT ?? 7462);
const HOST_PORT = Number(process.env.PROOF_HOST_PORT ?? 7463);
const TOKEN = process.env.PROOF_TOKEN ?? "";
const LOG = process.env.PROOF_LOG ?? "/tmp/od-proof-decisions.log";
if (TOKEN.length < 16) throw new Error("PROOF_TOKEN must be set (16+ characters)");
writeFileSync(LOG, "");

const COOKIE = "od_proof";

function cookieOf(request: IncomingMessage): string | null {
  for (const part of (request.headers.cookie ?? "").split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === COOKIE) return rest.join("=");
  }
  return null;
}

/** The test session: "<token>.<admin 0|1>.<project,project>". */
function authorize(request: IncomingMessage): Promise<DesignScope | null> {
  const value = cookieOf(request);
  if (!value) return Promise.resolve(null);
  const [token, admin, projects] = decodeURIComponent(value).split("|");
  if (token !== TOKEN) return Promise.resolve(null);
  return Promise.resolve({
    userId: "proof-user",
    projectIds: new Set((projects ?? "").split(",").filter(Boolean)),
    admin: admin === "1",
  });
}

const gateway = createDesignGateway({
  upstream: DAEMON,
  authorize,
  frameAncestors: [`http://localhost:${HOST_PORT}`],
  onDecision: (entry) => appendFileSync(LOG, `${JSON.stringify(entry)}\n`),
});

createServer((request, response) => {
  const url = new URL(request.url ?? "/", `http://localhost:${GATEWAY_PORT}`);
  if (url.pathname === "/__enmo/enter") {
    // Stands in for ENMO's one-time handover: sets the scope cookie and opens the project.
    if (url.searchParams.get("token") !== TOKEN) {
      response.writeHead(401, { "content-type": "text/plain" });
      response.end("no");
      return;
    }
    const projects = url.searchParams.get("projects") ?? "";
    const admin = url.searchParams.get("admin") === "1" ? "1" : "0";
    const first = projects.split(",")[0] ?? "";
    response.writeHead(302, {
      "set-cookie": `${COOKIE}=${encodeURIComponent(`${TOKEN}|${admin}|${projects}`)}; Path=/; HttpOnly; SameSite=Lax`,
      location: first ? `/projects/${encodeURIComponent(first)}` : "/",
      "cache-control": "no-store",
    });
    response.end();
    return;
  }
  if (url.pathname === "/__enmo/leave") {
    response.writeHead(204, { "set-cookie": `${COOKIE}=; Path=/; Max-Age=0` });
    response.end();
    return;
  }
  gateway.handle(request, response);
}).listen(GATEWAY_PORT, "127.0.0.1", () => console.log(`gateway on ${GATEWAY_PORT}`));

const PAGE = (src: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>EnmoLab · Design (proof)</title>
<style>
  html,body{margin:0;height:100%;font-family:system-ui,sans-serif;background:#f3f6f4;color:#14201a}
  .shell{display:flex;flex-direction:column;height:100dvh}
  header{height:56px;flex:none;display:flex;align-items:center;gap:16px;padding:0 16px;border-bottom:1px solid #dfe7e2;background:#fff;font-weight:600}
  .bar{flex:none;padding:8px 16px;border-bottom:1px solid #dfe7e2;background:#fff;font-size:14px}
  .work{flex:1;min-height:0;display:flex}
  iframe{flex:1;min-width:0;border:0;background:#fff}
  aside{width:68px;flex:none;border-left:1px solid #dfe7e2;background:#fff;font-size:10px;text-align:center;padding-top:12px}
</style></head>
<body><div class="shell">
<header>ENMO OS <span style="font-weight:400;color:#647067">Home · Brief · EnmoLab · Calendar · Results · Clients · More</span></header>
<div class="bar">Synthetic A / EnmoLab / Design workspace <b style="color:#a15c00">· proof harness, synthetic content</b></div>
<div class="work">
<iframe id="od" title="Design workspace" src="${src}"
  allow="clipboard-write; fullscreen"
  sandbox="allow-scripts allow-same-origin allow-forms allow-downloads allow-popups allow-modals"></iframe>
<aside>EnmoLab tools</aside>
</div></div></body></html>`;

createServer((request, response) => {
  const url = new URL(request.url ?? "/", `http://localhost:${HOST_PORT}`);
  const projects = url.searchParams.get("projects") ?? "enmo-synth-a";
  const admin = url.searchParams.get("admin") === "1" ? "&admin=1" : "";
  const src = `http://localhost:${GATEWAY_PORT}/__enmo/enter?token=${encodeURIComponent(TOKEN)}&projects=${encodeURIComponent(projects)}${admin}`;
  response.writeHead(200, {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
  });
  response.end(PAGE(src));
}).listen(HOST_PORT, "127.0.0.1", () => console.log(`host page on ${HOST_PORT}`));
