# Where the ENMO OS build stands

Last updated: 2026-09-26 23:40 UTC. This folder lives on the WIP branch only. Leave it out of the phase
commits on `claude/new-session-cwfhi7`.

## Branches

| Branch                          | What it holds                                                                                      |
| ------------------------------- | -------------------------------------------------------------------------------------------------- |
| `claude/new-session-cwfhi7`     | Deploy branch. Only finished phases and deploy fixes go here. Render and Cloudflare build from it. |
| `claude/new-session-cwfhi7-wip` | Work in progress: checkpoints, merges, and this folder.                                            |

The deploy branch has these commits, oldest first:

- Phase 1, Phase 2 and Phase 3
- the preview-deploy fixes: same-origin API proxy, shared Postgres schema, API_ORIGIN
- `7d8c7b8` sidebar redesign
- `64f1b9a` **Phase 4: Go live (Meta)**

## Phase status

- Phases 1–4: done, verified and live on the preview.
- **Phase 5: Everywhere.** In progress as workflow run `wf_53d57310-dd6`. The spec is in `phase5-args.json`: TikTok publishing, the Adapter with native sizes, Higgsfield, video assembly and variant tabs.
  - Units U1–U4 are done.
  - Integration round 1 was running at 23:34 UTC.
  - Review and fix rounds come after integration.
- Phase 6 (The loop): not started. Its plan is in `docs/DESIGN.md`, sections "Phase 6" and §I. Its args still need writing, in the same shape as `phase5-args.json`.
- Open follow-up: the live-update race when a new brief thread opens (`apps/web/src/lib/realtime.tsx`, where cursor and replay can leave a gap). The page can stick on "Manager is thinking".

## How to resume

1. **Restore the orchestration files.** The workflow expects them in the session scratchpad. If a new container lost `/tmp`, copy these three from this folder back to the scratchpad:
   - `enmo-phase.js`: the phase workflow script
   - `orchestrator-verify.sh`: the full check. Fix its `LOG=` path if the scratchpad path changed.
   - `phase5-args.json`: the Phase 5 spec
2. **Start the local services.** Run `scripts/services.sh up` from the repo root. It starts Postgres on :54329 and Redis on :63799.
3. **Resume Phase 5.**
   - If the workflow journal still exists, resume with `Workflow({scriptPath: <scratchpad>/enmo-phase.js, resumeFromRunId: "wf_53d57310-dd6", args: <phase5-args.json>})`. The args must be identical to the original run's.
   - If the journal is gone, start a new run with the same args. The tree already holds the units' work, so Step A and the units will mostly confirm what is already there.
4. **When the workflow finishes:**
   1. Run `orchestrator-verify.sh`. It covers lint, typecheck, prettier, tests, builds, build:cf, the API smoke test and Playwright.
   2. Save a checkpoint to the WIP branch.
   3. Squash the phase onto the deploy branch. Do this in a separate worktree:

      ```
      git checkout --detach origin/claude/new-session-cwfhi7
      git merge --squash origin/claude/new-session-cwfhi7-wip
      git rm -r --cached .handoff && rm -rf .handoff
      git commit -m "Phase 5: Everywhere"
      git push origin HEAD:claude/new-session-cwfhi7
      ```

   4. Merge the deploy tip back into the WIP branch.
5. **Run Phase 6 the same way.** Afterwards, do a final full-suite pass and take screenshots of the six screens.

## Preview deployment (no secrets here)

- **API.** Render web service `enmo-api-preview` (`srv-dar6jvbncjis73cbacjg`) in workspace `tea-d69g0al6ubrc73aic72g`.
  - Deploys from `render.preview.yaml` on every push to the deploy branch.
  - Migrations run at start.
  - The database is a shared Postgres in schema `enmo`.
- **Web.** Cloudflare Worker `enmo-web` on workers.dev, deployed by Workers Builds on every push.
  - Build: `pnpm --filter @enmo/web run build:cf`
  - Deploy: `pnpm --filter @enmo/web exec wrangler deploy`
- **Security.** Credentials stay in the Render and Cloudflare dashboards and are never committed. The preview admin should change the password they were given.
- **GitHub Actions CI** has failed before any step runs since Phase 2, with no logs. That points to account billing or Actions minutes. The checks run locally instead.
