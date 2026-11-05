# OpenDesign v0.27.0: embedding contract, read from source

Milestone 0 working notes for `2026-11-05-gitnexus-plan-enmo-full-experience-integration.md`.
Source: `nexu-io/open-design` tag `open-design-v0.27.0`, commit
`77b8eb889cf8a27a50d3325029d1b3bee5da0910`, cloned to `~/od-pin/src` on 2026-11-05. Everything
below was read from source by a read-only pass; nothing here was observed on a running daemon yet.
Paths are relative to the OpenDesign repository.

## What decides the design

1. **The UI must sit at the root of its own origin.** `apps/web/next.config.ts` has no `basePath`
   or `assetPrefix`; the router reads `window.location.pathname` from the root
   (`apps/web/src/router.ts:76-176`); the API base is the relative `/api/...` (228 call sites).
   So the ENMO gateway is its own origin (a port locally, a subdomain in production), not a
   sub-path of the ENMO app.
2. **Nothing stops framing.** No global `X-Frame-Options`, CSP, COOP or COEP; no `window.top`
   check. Preview routes set their own sandbox CSP. The page has an inline script, so a gateway
   CSP needs `'unsafe-inline'`.
3. **No embed or single-project mode exists.** Home, settings, plugins and every project are
   reachable client-side. Holding the UI to one client's project is the gateway's job (and, for
   hiding chrome, a small injected script or a bounded fork).
4. **The token is single-tenant, and loopback peers skip it.** `apps/daemon/src/api-token-auth.ts`
   plus `server.ts:3329-3363`: a peer whose socket address is loopback is exempt
   (`X-Forwarded-For` is ignored). A gateway on the same host over 127.0.0.1 needs no token, and
   the daemon must never be reachable any other way.
5. **Origin guard on `/api`** (`server.ts:3498-3578`, `origin-validation.ts`): no `Origin` is
   allowed; otherwise it must be allow-listed (`OD_ALLOWED_ORIGINS`) or loopback on the daemon
   port. The gateway rewrites `Host` to `127.0.0.1:<port>` and strips `Origin`, `Referer` and the
   client-asserted `x-od-workspace-*` headers.
6. **No WebSocket.** SSE only: `POST /api/chat`, `GET /api/runs/:id/events`, `/agui`,
   `GET /api/projects/:id/events`, terminals stream, provider proxies, and a few global event
   feeds. The proxy must not buffer.
7. **Runs are not project-scoped by URL.** `POST /api/runs` and `POST /api/chat` carry
   `projectId` in the body; `/api/runs/:id/*` carries only the run id. The gateway checks the
   body and keeps a run-to-project map. `GET /api/projects` and `GET /api/runs` list everything,
   so the gateway filters them.
8. **Agent CLIs are auto-detected and executed** (`runtimes/detection.ts:860-875`,
   `runtimes/executables.ts:98-161`): any `codex` or `claude` on the daemon user's `PATH` or home
   is probed and then runs with that user's signed-in account. No switch disables it. The daemon
   therefore runs with a scrubbed `PATH` and its own `HOME`/`OD_AGENT_HOME`.

## Project-scoped routes the gateway allows (project id checked)

`/api/projects/:id` (GET/PATCH), `/events`, `/files*`, `/raw/*`, `/upload`, `/folders`, `/search`,
`/tabs`, `/preview-url`, `/preview/*`, `/text-preview/*`, `/conversations*`, `/export/*`,
`/archive`. Project ids match `[A-Za-z0-9._-]{1,128}`.

## Denied for everyone through the gateway

`/terminals*` (a host shell), `/browser-sessions*`, `/open-in`, `/working-dir`, `/deploy*`,
`/handoff`, `/collab/*`, `/api/import/*`, `/api/project-locations*`, `/api/dialog/*`,
`/api/dir-exists`, `/api/recent-dirs`, `/api/system/*`, `/api/editors`, `/api/daemon/*`,
`/api/diagnostics/*`, `/api/metrics`, `/api/workspace*`, `/api/mcp/*`, `/api/connectors/*`,
`/api/routines*`, `/api/automation-*`, `/api/memory*` (shared across projects),
`/api/artifacts/save` (writes to an unauthenticated global path), project create/delete from the
browser, and `metadata.linkedDirs` on any project write (it grants the agent host folders).

## Admin policy (ENMO `integrations.manage` only)

`/api/app-config`, `/api/media/config`, `/api/provider/*`, `/api/proxy/*`, `/api/agents*`,
`/api/plugins/*` writes, `/api/marketplaces*`, `/api/skills/{import,install}`,
`/api/design-systems/{install,import/*}`, `/api/library/*`. Reads of the catalogs
(`GET /api/design-systems`, `/api/templates`, `/api/skills`, `/api/plugins`) are allowed to every
signed-in member; they are shared across clients on one daemon.

## External orchestration calls ENMO makes server-side

- Create: `POST /api/projects {id, name, designSystemId?, customInstructions?, metadata?}`;
  the response carries `conversationId`.
- Write a file: `POST /api/projects/:id/files` (JSON `{name, content, encoding?, overwrite?}` or
  multipart `file`).
- List and read: `GET /api/projects/:id/files[?since=]`, bytes at `/files/<path>` or `/raw/<path>`.
- Run: `POST /api/runs {agentId, message, projectId, conversationId}` returns 202 `{runId,…}`;
  stream `GET /api/runs/:id/events` (`start`, `agent`, `stdout`, `stderr`, `diagnostic`, `error`,
  `end`); cancel `POST /api/runs/:id/cancel`; outputs `GET /api/runs/:id/result-package`.

## Running it

- Config: `OD_PORT` (7456), `OD_BIND_HOST` (127.0.0.1), `OD_DATA_DIR` (the one data root).
- From source (`deploy/Dockerfile`): Node 24, `pnpm@10.33.2`, `pnpm install --frozen-lockfile`,
  `pnpm --filter @open-design/daemon build`, `pnpm --filter @open-design/web build`, then
  `node apps/daemon/dist/cli.js --no-open`. Native modules: `better-sqlite3`, `node-pty`.
- Without an agent CLI a run ends with the SSE error `AGENT_UNAVAILABLE`.

## Other hazards

PostHog and Langfuse are off without their keys. The daemon makes outbound calls for release
notes, marketplace and community sync. The iframe needs `clipboard-write`, `fullscreen`, downloads
and popups. A `401` with `WWW-Authenticate: Basic` would raise a native prompt in the iframe, so
the gateway strips that header. Browser `localStorage` key `open-design:config` and the daemon's
app config, memory, design systems and templates are shared by every client on one daemon.
