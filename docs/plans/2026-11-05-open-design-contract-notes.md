# OpenDesign v0.27.0: embedding contract, read from source

Milestone 0 working notes for `2026-11-05-gitnexus-plan-enmo-full-experience-integration.md`.
Source: `nexu-io/open-design` tag `open-design-v0.27.0`, commit
`77b8eb889cf8a27a50d3325029d1b3bee5da0910`, cloned to `~/od-pin/src` on 2026-11-05. The sections
up to "Other hazards" were read from source; "What the running system showed" was observed on the
daemon built from that commit, through ENMO's gateway, on 2026-11-05.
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

## What the running system showed (2026-11-05)

The gate's question was whether the whole OpenDesign web UI can run inside EnmoLab under ENMO's
own sign-in without a fork. **It can.** The gateway (`apps/api/src/design/od-gateway.ts`, policy in
`od-policy.ts`) sits on its own origin in front of the daemon; a stand-in EnmoLab page frames it.
`apps/web/scripts/design-proof.mjs` checks the result in a real browser at 1440×900 and 390×844:
75 checks, all passing. Synthetic content only.

- Without a session nothing loads, not the page, not a script. A wrong handover token is refused.
- The workspace opens on the client's project. The project list holds that project only; another
  client's project, files and runs are refused; listing every run is refused.
- Refused on the caller's own project too: terminal, deploy, media generation, delete. Refused for
  everyone: project creation from the browser, folder import, daemon control, shared memory, the
  shared `/artifacts` folder. Workspace settings and installs pass for an admin scope only.
- Files written into the project appear in the open workspace without a reload (the project's
  event stream runs through the gateway), previews render, the archive downloads as a zip, and a
  download started inside the frame reaches the browser.
- A run's event stream arrives event by event and ends with `AGENT_UNAVAILABLE`; the same from the
  workspace's own composer.
- Home, Design systems (152 official presets), Plugins and Settings render inside the frame.
- With the daemon stopped the gateway answers 502 with a plain message, and recovers on restart.
- The session secret is not in the frame's address, page, storage or script-readable cookies.

What had to be learned by running it, and is now in the policy:

1. **The UI reads a refused start-up call as "signed out".** `GET /api/workspace/directory`
   answering 403 sends it to its own sign-in page. That call, `/api/workspace/context` and
   `/api/integrations/vela/status` pass (they return nothing of anyone's).
2. **Its default agent is OpenDesign's own cloud.** Unless the daemon's app config names another
   agent, the UI asks people to sign in to OpenDesign. ENMO presets the daemon's app config
   server-side: `onboardingCompleted`, `agentId`, telemetry off, the privacy decision recorded.
3. **Telemetry.** The daemon's default is telemetry on. The gateway answers
   `/api/analytics/config` itself as disabled and swallows `/api/observability/event`, whatever
   the daemon is set to.
4. **Previews are frames inside the frame**, so the framing rule is
   `frame-ancestors 'self' <ENMO origins>`; with ENMO's origin alone every preview was blank.
5. **The UI waits for `GET /api/projects/:id/workspace-scope`** before it opens the project's
   event stream.
6. **At phone width the workspace shows one pane at a time.** The conversation, or the files and
   viewer after its own "collapse the conversation" button. It works; it is not a phone-first
   layout.

Not solved by the gateway, and the owner's to decide:

- OpenDesign's own brand and offers are visible inside the frame: a GitHub star badge, "Switch to
  OpenDesign Cloud" and "Contact us" on a failed run. The gateway refuses what they would do;
  hiding them means injecting a stylesheet or keeping a small fork.
- Design systems, templates, skills and plugins are one shared catalog for every client on a
  daemon. ENMO writes each client's brand into its own project; "Your systems" is admin-only.
- There is no agent runtime here, so no design was generated. Which runtime, under whose account
  and budget, is still open.

## Repeating the check

```bash
scripts/design/od-up.sh start      # the pinned daemon on 127.0.0.1:7461, isolated home and PATH
scripts/design/proof-up.sh start   # gateway on :7462, stand-in EnmoLab page on :7463
cd apps/web && node scripts/design-proof.mjs
```

`od-up.sh` expects the pinned build under `~/od-pin` (clone at the tag, Node 24, the frozen
install and the web build, as in "Running it" above). Two synthetic projects, `enmo-synth-a` and
`enmo-synth-b`, must exist; the daemon's app config must carry the preset from point 2.

## Inside ENMO (milestone 5, 2026-11-08)

The proof harness's test cookie is replaced by ENMO's own sign-in:

- `POST /v1/clients/:id/design/session` (`design.use`) makes the client's project on the daemon on
  first use (`enmo-<clientId>`), writes `ENMO-BRAND.md` on every opening, and returns a one-time
  link to the gateway, good for 60 seconds.
- The gateway (`apps/api/src/design/gateway-server.ts`) runs beside the API on its own port. It
  spends the link for a cookie per project, `od_s_<projectId>`, and serves a request with the
  projects of the live cookies it carries that belong to one person: whoever opened a workspace in
  that browser most recently.
- Sessions are rows (`DesignSession`) tied to the ENMO sign-in they came from; every lookup checks
  the account, the current role, the client and the time, with a 15-second cache.
- What the daemon answers was checked again on 2026-11-08: `GET /api/projects/:id` and
  `POST /api/projects` both answer `{ "project": { ... } }`; a missing project is 404
  `PROJECT_NOT_FOUND`; `POST /api/projects/:id/files` with `{name, content, overwrite}` replaces the
  file; `DELETE /api/projects/:id` removes the project.
- The daemon serves `raw` and `files` with no policy of its own, so the gateway adds
  `sandbox allow-scripts allow-forms allow-popups allow-downloads` and `nosniff` to them.
