# GitNexus Engineering Plan

> Task: Build a controlled OpenDesign design workspace inside EnmoLab for one existing post-linked image asset, then expand it through explicit milestones.
> Evidence verified at commit 4b6c5060cdf204e0d939c14416d9b530fd497c59 on `/home/moe/EnmoOs-easy` (`main`); GitNexus has no index for this checkout, so this is a **source-derived fallback plan** with no graph or PDG claims. OpenDesign baseline: release `open-design-v0.27.0`, commit [`77b8eb889cf8a27a50d3325029d1b3bee5da0910`](https://github.com/nexu-io/open-design/tree/77b8eb889cf8a27a50d3325029d1b3bee5da0910); verify a deployed image digest in step 0.
> Evidence provenance schema 2; global dirty digest `0a9c85780067d9afcd0764f307b60891e3cee927ee11eaeb5ec7826d10fd82cd`; cited-path manifest 26 sorted entries; exact generated plan path excluded.

## 1. Objective

Deliver the approved [EnmoLab design workspace concept](https://github.com/nexu-io/open-design) as a working **internal pilot**. A signed-in ENMO staff member opens one existing, ready, post-linked `IMAGE` take, asks OpenDesign to create or revise a 4:5 brand graphic, sees a bounded preview and run state in EnmoLab, and sends the selected draft into the **same ENMO asset lineage** for normal approval. ENMO remains the source of truth for client access, version selection, approval, download and publishing. This plan does not deploy to Production or enable live provider spending.

The implementation agent should finish the first vertical slice before extending to video, standalone assets, shared canvas tools, or every OpenDesign feature. Keep the currently running app and the user's existing work intact.

## 2. Current Behaviour

- [verified] `LabScreen` composes Deliverables, Shots/Assets, Footage and Rendering tabs, then opens `AssetDrawer` for a take (`apps/web/src/components/lab/LabScreen.tsx:257`, `:309`). `AssetDrawer` displays the media, lineage, revision chat, a regeneration form and a download action (`apps/web/src/components/vault/AssetDrawer.tsx:182`, `:224`, `:251`).
- [verified] `useRegenerateAsset` posts to `/assets/:id/regenerate` and patches the lineage optimistically; asset events invalidate Lab, post and approval queries (`apps/web/src/hooks/useAssets.ts:81`). The API route is guarded by `assets.regenerate` (`apps/api/src/routes/assets.ts:46`).
- [verified] An `Asset` already records `clientId`, post/campaign links, parent/root IDs, version, current status and storage metadata (`packages/db/prisma/schema.prisma:616`). `AssetParams` recognizes only `direct`, `review` and `vault` origins today (`packages/shared/src/dto/asset.ts:13`).
- [verified] `regenerateAsset` checks post/shot context, archive/frozen states, slot coverage, active tasks and lineage in flight, then locks campaign → approval rounds → post and creates a noncurrent trial version (`apps/api/src/services/assets.ts:227`). `promoteVaultTake` swaps current versions and either re-cuts platform frames or reopens the approval round (`apps/api/src/orchestrator/vault-takes.ts:267`, `:314`). The approval hash includes current asset IDs (`apps/api/src/orchestrator/approval-round.ts:69`).
- [verified] Normal rendered assets use public storage URLs; the storage abstraction has a separate private space whose R2 availability depends on configuration (`packages/providers/src/storage/types.ts:5`, `:78`). `AssetDrawer` currently offers Download for any READY take with a URL (`apps/web/src/components/vault/AssetDrawer.tsx:224`). A strict “download only after approval” rule needs a separate access design; hiding a button alone does not enforce it.

## 3. Relevant Architecture

- [verified] ENMO web uses Next.js/React and shared Zod DTOs; Fastify routes under `/v1` use `requireCap` and service functions (`apps/api/src/routes/index.ts:47`, `apps/api/src/routes/assets.ts:24`). The API injects config, Prisma, queues, storage, fetch and realtime through `Deps` (`apps/api/src/deps.ts:73`, `:288`). Background processors are registered by job name in `apps/api/src/jobs/queues.ts` and `apps/api/src/jobs/registry.ts`.
- [verified] `Client` holds active brand voice and visual tokens (`packages/db/prisma/schema.prisma:261`); `ClientSkill` is immutable, numbered Markdown history, and `currentSkillContent` reads the newest version (`apps/api/src/services/client-skill.ts:18`, `:103`). Brand-kit scans are proposals until a person applies them (`apps/api/src/services/brand-kit.ts:28`). Build a **snapshot** of active fields and the selected skill version for each design run; never treat unaccepted proposals as brand authority.
- [verified] Everyone with an ENMO team role currently has `assets.read` and `assets.regenerate`; plan and content approval eligibility is separately checked (`packages/shared/src/rbac.ts:54`). The pilot may reuse `assets.regenerate` for submitting design drafts and `assets.read` for viewing, while the existing chain decides final approval. Do not invent client-specific membership roles that the current app lacks.
- [verified external] OpenDesign's [external orchestration contract](https://github.com/nexu-io/open-design/blob/77b8eb889cf8a27a50d3325029d1b3bee5da0910/docs/external-media-orchestration.md) recommends HTTP/SSE and leaves caller auth, budgets, provider policy and final handoff with the external service. Its [headless run guide](https://github.com/nexu-io/open-design/blob/77b8eb889cf8a27a50d3325029d1b3bee5da0910/docs/headless-byok.md) documents `POST /api/runs`, a `202` response, later status checks and `clientRequestId`. Its [Docker guide](https://github.com/nexu-io/open-design/blob/77b8eb889cf8a27a50d3325029d1b3bee5da0910/deploy/README.md) says the daemon token is single-tenant and the image does not bundle agent CLIs. Keep the daemon private and the token server-side.
- [inferred] OpenDesign is a project/run/artifact runtime, while ENMO's `VisualProvider` is a global `submit/status` render abstraction with only prompt, aspect, brand and shot metadata (`packages/providers/src/visual/types.ts:32`, `:75`). Make a **separate OpenDesign bridge** for the pilot. Do not turn OpenDesign into `VISUAL_PROVIDER` or mount its private React 18 web package as if it were a supported editor SDK.

## 4. GitNexus Findings

GitNexus `list_repos` found four indexed repositories and **none for `/home/moe/EnmoOs-easy`**; no `.gitnexus/run.cjs` or installed `gitnexus` runner exists in that checkout. Graph clusters, processes, context, impact and direct-dependent lists are therefore unavailable. The relationships below are source-derived, not graph claims:

- [verified] `LabScreen` → `AssetDrawer` → `useAsset`/`useRegenerateAsset` → `assetsRoutes` → `getAsset`/`regenerateAsset` (`apps/web/src/components/lab/LabScreen.tsx:350`; `apps/web/src/hooks/useAssets.ts:47`; `apps/api/src/routes/assets.ts:37`).
- [verified] `regenerateAsset` → `createTake` and, for planned posts, `routeVisualRevision`; accepted trial takes later reach `promoteVaultTake`, which emits asset events and reopens or holds approval (`apps/api/src/services/assets.ts:301`; `apps/api/src/orchestrator/takes.ts:217`; `apps/api/src/orchestrator/vault-takes.ts:314`).
- [verified] A new route module must be added to `V1_ROUTES`; a new durable background job needs a payload/queue mapping and processor registration (`apps/api/src/routes/index.ts:47`; `apps/api/src/jobs/queues.ts:39`; `apps/api/src/jobs/registry.ts:47`).

## 5. Statement-Level PDG Findings

No ENMO PDG is indexed. Source control-flow constraints for implementation:

1. [verified] A design request must reject a non-`SHOT` or non-image take, a take without a post/shot, archived or frozen posts, changed scene/slide coverage, active post work, and another in-flight lineage revision before sending material to OpenDesign (`apps/api/src/services/assets.ts:233`, `:267`, `:278`, `:286`). Recheck on **apply**, because these facts can change during a long OpenDesign run.
2. [verified] Take creation is versioned under the lineage (`createTake`, `apps/api/src/orchestrator/takes.ts:217`). A failed OpenDesign run must not change `isCurrent`; the proposed draft stays outside the live asset until a validated apply step.
3. [verified] `promoteVaultTake` has the concurrency and approval side effects the new path needs: under locks it refuses a superseded or published post, clears the prior current take, promotes the new one, then re-cuts frames or reopens approval (`apps/api/src/orchestrator/vault-takes.ts:271`, `:291`, `:314`, `:328`). Do not reproduce these writes in the new service.
4. [verified] Approval hashes cover current asset IDs (`apps/api/src/orchestrator/approval-round.ts:68`). Tests must show the design version invalidates prior sign-off and cannot ride an old scheduled job.

## 6. Proposed Changes

| Area | Responsibility and constraints |
| --- | --- |
| OpenDesign contract spike | Pin release `open-design-v0.27.0` and its actual container digest; run a **synthetic** 4:5 design task on a private local daemon. Verify project creation, file upload, `POST /api/runs` with `clientRequestId` and `mediaExecution.mode=disabled`, recovery/status/events, cancellation, and retrieval of both **editable source and a preview/export**. Record actual request/response shapes. If the pinned release cannot return usable editable source plus preview, stop the build and revise the artifact contract instead of inventing an export endpoint. |
| Config and client | Add opt-in OpenDesign configuration in `apps/api/src/config.ts` and an injected, typed HTTP client in `apps/api/src/deps.ts` plus a new integration module. No browser-visible daemon token. Require a fixed private base URL, bounded timeout/body/file sizes, allowlisted output paths and a ready agent runtime in the daemon. `OPEN_DESIGN_ENABLED=false` is the default. Do not add OpenDesign to the global `VisualProvider` switch. |
| Persistence and DTO | Add a small `DesignWorkspace` mapping (one private OpenDesign project per ENMO `rootAssetId`) and append-only `DesignRun` rows (client/root/source IDs, actor, idempotency key, external project/conversation/run IDs, brand snapshot/version, state, artifact file/digest, error, timestamps). Add a Prisma migration and Zod request/status DTOs. Extend `AssetOrigin` with `open_design` and typed provenance only when a draft becomes an ENMO `Asset` version. Keep failed/canceled draft rows for recovery and audit. |
| API and worker | Add authenticated design start/status/cancel/apply routes under `/v1/assets/:id/design/...`, registered in `V1_ROUTES`. Start requires `assets.regenerate`; status requires `assets.read`. The service checks the asset's actual client/post links, captures current approved brand context, persists a `DesignRun`, and enqueues a deterministic BullMQ job. The processor creates/reuses the OD workspace, uploads only selected inputs, starts a run once per idempotency key, resumes from saved external IDs after retries, and records bounded meaningful progress in ENMO realtime. Never persist API keys or raw agent thinking in project metadata or browser events. |
| Draft and import | Keep OpenDesign output as a staged draft. Validate file path, MIME, dimensions, size, embedded/external references and rendering before preview. A self-contained HTML/SVG draft needs a sandboxed preview and a proven raster export; do not trust arbitrary agent HTML in ENMO's origin. When the user chooses **Send for review**, recheck the source post, create a noncurrent trial Asset version from the selected parent, store the validated image in ENMO storage, and use the established `promoteVaultTake` approval/recut path after acceptance. Never set `isCurrent` directly. A stale, failed, canceled or superseded draft leaves the incumbent unchanged. |
| EnmoLab UI | Add a focused `/lab/design/[assetId]` workspace and a **Design** entry on eligible image takes in `AssetDrawer`. Show the original take, the editable design/preview, run state, request chat, source/version provenance, cancel and Send for review. Keep existing Lab filtering, AssetDrawer lineage and Studio cut editor. Initially support agent-driven layout changes; precise drag/edit controls are a later milestone after the output contract is proven. The right-side tools in the approved concept may be added incrementally without changing global navigation. |

The first release target is a post-linked `IMAGE` with a valid shot and active campaign. Standalone images, video design, public sharing, collaboration and a generic plugin marketplace are deferred to §12.

## 7. Implementation Sequence

1. **Contract gate:** In an isolated local environment, run the pinned OpenDesign release with a configured agent CLI/BYOK runtime and synthetic media. Save a small verified API transcript, output manifest and actual container digest outside client data. Prove the editable-source + preview/export handoff. If it fails, report the exact missing capability and stop before touching ENMO schema or UI.
2. **Server seam:** Add configuration, injected fakeable OpenDesign client, health/readiness check and typed contract tests. Make an off-by-default no-network mode. Verify invalid endpoint, auth failure, timeout, body limit and cancellation behavior.
3. **Durable state:** Add schema/migration and DTOs; use a unique idempotency key and a unique workspace mapping per root asset. Add routes and an ENMO job that can resume after worker restart without starting a second OD run. Use the same request ID for a transport retry; persist external IDs before streaming progress.
4. **Draft flow:** Snapshot brand fields/skill version, stage selected input and output, validate files and render a safe preview. Return clear queued/running/ready/failed states. A failed run leaves the current take, approval and scheduled job unchanged.
5. **Apply flow:** Implement the source/post/lineage rechecks and locked apply. Preserve the old current version until the imported output is validated and accepted. Reuse `createTake`, `promoteVaultTake`, approval hashes, asset events and variant recut behavior. Add audit records for start, cancel, failure and apply.
6. **UI slice:** Add the Design entry and workspace with request chat, preview, version/source context and Send for review. Test 1440×900 and 390×844, keyboard access, long client names and Arabic copy. Do not port OpenDesign's whole web app in this slice.
7. **Milestone:** Run focused tests, one real local OD run, then the isolated browser story. Capture before/after asset IDs, approval round and publish job state. Only after this slice is accepted should the agent plan manual canvas controls, more asset kinds or production deployment.

## 8. Test Strategy

- **Client contract:** Fake HTTP/SSE server returns queued → running → succeeded, failed, canceled, truncated stream, duplicate event IDs, wrong MIME, too-large file and out-of-project path. Verify bounded reconnect and exactly one logical run for a repeated `clientRequestId`.
- **DB and API:** Extend `apps/api/test/integration/assets.test.ts` or add `design-runs.test.ts` using the existing isolated integration project (`apps/api/test/helpers/db.ts:4`). Cases: no session/origin, insufficient capability, wrong client/source pair, postless/video/archived/published/stale asset, concurrent run, worker restart, failed/canceled run, mismatched output, and a source that changed while OD was working.
- **Lineage/approval:** From an approved and scheduled post, apply one validated design: old asset remains current until apply; the new asset becomes the only current take of the slot; prior round is canceled/reopened and pending publish job held/canceled according to existing logic. A stale OD draft never promotes. Existing `assets.test.ts` and `approval-round.test.ts` contain adjacent scenarios (`apps/api/test/integration/assets.test.ts:534`; `apps/api/src/orchestrator/approval-round.test.ts:44`).
- **Web:** Add a focused model test for status/permission/action labels and a browser story for Design → run → preview → revision → Send for review → approval state, with test data and fake OD transport. Check mobile overflow and right-tool focus; preserve the current Lab tab URL behavior (`apps/web/src/components/lab/LabScreen.tsx:340`).
- **Verified commands:** `pnpm --filter @enmo/shared test`, `pnpm --filter @enmo/api test:unit`, `pnpm --filter @enmo/api test:integration`, `pnpm --filter @enmo/web test`, `pnpm --filter @enmo/api typecheck`, `pnpm --filter @enmo/web typecheck`, `pnpm --filter @enmo/api build`, and `pnpm format:check`. Run Playwright through `pnpm --filter @enmo/web test:e2e` only against its isolated E2E database and free reserved ports; check its config before the run. Do not point integration tests at the demo database.

## 9. Risk and Impact Analysis

- **Approval safety:** Direct Asset updates would bypass current-take exclusivity, content hashing, frame recut and schedule cancellation. The apply service must call the established helper and test an already approved/scheduled post.
- **Long-running work:** OD `202` means accepted, not delivered; persist run identity and reconcile terminal state after disconnect. Do not infer completion from an SSE socket closing. Queue processors must be idempotent.
- **Client material:** The OD Docker token is single-tenant. Run the daemon privately, keep its token only in the API/worker, and send only the chosen client snapshot/files. ENMO's present roles are agency-wide, so guard object ID relationships server-side rather than assuming tenant membership.
- **Untrusted output:** Limit and validate OD paths and file types. Sandboxed preview and raster export need a real contract test. Drafts should remain private; ENMO's current ready asset URL and Download control are public/available before final approval, so strict approved-only download is a separate release gate.
- **Deployment:** The published OD container omits agent CLI executables, requires persistent daemon data and a model/runtime configuration, and its API must be reachable only from ENMO. Pin a verified image digest rather than a mutable tag. No live client material or provider spending in the contract spike.
- **Source drift:** OpenDesign changes quickly; pin the tested release and record any deviations from its docs. ENMO source evidence is pinned to this plan's HEAD; the implementation agent reanchors against current HEAD and dirty files before edits. GitNexus index freshness is unavailable in this plan.

## 10. Files Expected to Change

| Existing area or new file | Purpose |
| --- | --- |
| `apps/api/src/config.ts`, `config.test.ts`, `deps.ts` | Feature flag, server-only endpoint/token and fakeable client dependency. |
| `apps/api/src/integrations/open-design.ts` **new** | Typed, bounded OpenDesign HTTP/SSE client at the pinned release contract. |
| `packages/db/prisma/schema.prisma`, new migration | Workspace/run mapping and durable state; no change to existing Asset identity. |
| `packages/shared/src/dto/design-run.ts` **new**, `index.ts`, `dto/asset.ts` | Zod API contracts, import provenance and origin. |
| `apps/api/src/routes/design-runs.ts` **new**, `routes/index.ts` | RBAC-protected start/status/cancel/apply routes. |
| `apps/api/src/services/design-runs.ts` **new**, `services/assets.ts`, `orchestrator/takes.ts`, `orchestrator/vault-takes.ts` | Guarded draft creation and import using existing take/approval logic. Change existing helpers only where the pilot's source-verified path requires it. |
| `apps/api/src/jobs/queues.ts`, `jobs/registry.ts`, new processor | Durable submission/reconciliation and deduplication. |
| `apps/web/src/components/vault/AssetDrawer.tsx`, new `components/lab/design/`, new `app/(app)/lab/design/[assetId]/page.tsx`, `hooks/useAssets.ts` | Entry, responsive workspace and client-side state. |
| Existing and new focused API/web tests | Contract, state, approval, permission and browser story. |

## 11. Reusable Implementation Context

```json
{
  "implementation_context": {
    "task_summary": "Integrate a private pinned OpenDesign runtime with ENMO EnmoLab for one existing post-linked IMAGE asset; stage editable design drafts, apply one validated draft as a versioned ENMO asset, and preserve approval/publishing rules.",
    "acceptance_criteria": [
      "Eligible staff can start, resume, cancel, revise, preview, and send one image design for review in EnmoLab.",
      "OD run/request identity is durable and idempotent across reload, retry, and worker restart.",
      "Failed/stale/canceled work leaves the incumbent take, approval round, and publish jobs unchanged.",
      "Validated apply creates exactly one child Asset version, uses existing promotion/approval logic, and records provenance.",
      "OD credentials never reach the browser; cross-client object relations and untrusted outputs are checked."
    ],
    "evidence_provenance": {
      "schema_version": 2,
      "head_commit": "4b6c5060cdf204e0d939c14416d9b530fd497c59",
      "generated_plan_path": "docs/plans/2026-11-05-gitnexus-plan-open-design-lab-integration.md",
      "global_dirty_digest": {
        "algorithm": "sha256",
        "canonicalization": "gitnexus-evidence-provenance-v2 NUL-framed UTF-8 records",
        "value": "0a9c85780067d9afcd0764f307b60891e3cee927ee11eaeb5ec7826d10fd82cd"
      },
      "cited_path_manifest": [
        {
          "path": "apps/api/package.json",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:0bcf21ea2425e3516fe5b8d59dc1b0de6db7a4d343d94ff9f1c7626da074c12d",
          "index_digest": "sha256:0bcf21ea2425e3516fe5b8d59dc1b0de6db7a4d343d94ff9f1c7626da074c12d",
          "worktree_digest": "sha256:0bcf21ea2425e3516fe5b8d59dc1b0de6db7a4d343d94ff9f1c7626da074c12d",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/api/src/config.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:3336d03f161ccd482e143214badab4c1f3cb737b2a54dbcbd4720d56089de9b9",
          "index_digest": "sha256:3336d03f161ccd482e143214badab4c1f3cb737b2a54dbcbd4720d56089de9b9",
          "worktree_digest": "sha256:3336d03f161ccd482e143214badab4c1f3cb737b2a54dbcbd4720d56089de9b9",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/api/src/deps.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:94c090069db9a030c491c4fab40254e3a02f7279d979b6151f59a0c537f79200",
          "index_digest": "sha256:94c090069db9a030c491c4fab40254e3a02f7279d979b6151f59a0c537f79200",
          "worktree_digest": "sha256:94c090069db9a030c491c4fab40254e3a02f7279d979b6151f59a0c537f79200",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/api/src/jobs/queues.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:11c665ec04305ed8ba0ff344598a49593ee2051d7cdc92a3b5beb680adbab822",
          "index_digest": "sha256:11c665ec04305ed8ba0ff344598a49593ee2051d7cdc92a3b5beb680adbab822",
          "worktree_digest": "sha256:11c665ec04305ed8ba0ff344598a49593ee2051d7cdc92a3b5beb680adbab822",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/api/src/jobs/registry.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:d7080ac213b3bd03e1f9b8f951408b360db64c53c646f1ede53ce83880ec5677",
          "index_digest": "sha256:d7080ac213b3bd03e1f9b8f951408b360db64c53c646f1ede53ce83880ec5677",
          "worktree_digest": "sha256:d7080ac213b3bd03e1f9b8f951408b360db64c53c646f1ede53ce83880ec5677",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/api/src/orchestrator/approval-round.test.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:e2d1fd1b6b8e02758249eeb1f0bcd0436fee76b9bf742724a2dab0b74e41b28e",
          "index_digest": "sha256:e2d1fd1b6b8e02758249eeb1f0bcd0436fee76b9bf742724a2dab0b74e41b28e",
          "worktree_digest": "sha256:e2d1fd1b6b8e02758249eeb1f0bcd0436fee76b9bf742724a2dab0b74e41b28e",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/api/src/orchestrator/approval-round.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:f770134f0aa179ef8a033599d05fb46d0212561ee2896b17908ac5409ee2dfbc",
          "index_digest": "sha256:f770134f0aa179ef8a033599d05fb46d0212561ee2896b17908ac5409ee2dfbc",
          "worktree_digest": "sha256:f770134f0aa179ef8a033599d05fb46d0212561ee2896b17908ac5409ee2dfbc",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/api/src/orchestrator/takes.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:9ece8408d20bea9add59418c85a80e1d9e4b935f0d844b55e2c1fda3e70a752a",
          "index_digest": "sha256:9ece8408d20bea9add59418c85a80e1d9e4b935f0d844b55e2c1fda3e70a752a",
          "worktree_digest": "sha256:9ece8408d20bea9add59418c85a80e1d9e4b935f0d844b55e2c1fda3e70a752a",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/api/src/orchestrator/vault-takes.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:c87f565dc39093e86d617f419b7dedaf1aa431a507ea0aa69b04479de74a88ef",
          "index_digest": "sha256:c87f565dc39093e86d617f419b7dedaf1aa431a507ea0aa69b04479de74a88ef",
          "worktree_digest": "sha256:c87f565dc39093e86d617f419b7dedaf1aa431a507ea0aa69b04479de74a88ef",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/api/src/routes/assets.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:2c544ddd52ac0d550c84936de983eaec89d7a0ca61d373b1fc1c51b2d998c44b",
          "index_digest": "sha256:2c544ddd52ac0d550c84936de983eaec89d7a0ca61d373b1fc1c51b2d998c44b",
          "worktree_digest": "sha256:2c544ddd52ac0d550c84936de983eaec89d7a0ca61d373b1fc1c51b2d998c44b",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/api/src/routes/index.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:53d5b804df0f670841053526938df8465e7bbca640f5a6e27b9f3c404d3ff017",
          "index_digest": "sha256:53d5b804df0f670841053526938df8465e7bbca640f5a6e27b9f3c404d3ff017",
          "worktree_digest": "sha256:53d5b804df0f670841053526938df8465e7bbca640f5a6e27b9f3c404d3ff017",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/api/src/services/assets.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:f6d5ff84010068096bdebfe8bcae63d9fd78de994d567e8d190eb9e7cdc9b9ad",
          "index_digest": "sha256:f6d5ff84010068096bdebfe8bcae63d9fd78de994d567e8d190eb9e7cdc9b9ad",
          "worktree_digest": "sha256:f6d5ff84010068096bdebfe8bcae63d9fd78de994d567e8d190eb9e7cdc9b9ad",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/api/src/services/brand-kit.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:5391c53222d157a4b21e511fdc1ca4b99bbbd4d4131aedcb694a2f12945885b4",
          "index_digest": "sha256:5391c53222d157a4b21e511fdc1ca4b99bbbd4d4131aedcb694a2f12945885b4",
          "worktree_digest": "sha256:5391c53222d157a4b21e511fdc1ca4b99bbbd4d4131aedcb694a2f12945885b4",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/api/src/services/client-skill.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:124b5c456e26e64f3a1968045a114be47e76b434e69dd6bbd9ea277baf931c22",
          "index_digest": "sha256:124b5c456e26e64f3a1968045a114be47e76b434e69dd6bbd9ea277baf931c22",
          "worktree_digest": "sha256:124b5c456e26e64f3a1968045a114be47e76b434e69dd6bbd9ea277baf931c22",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/api/test/helpers/db.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:e636f33a95c2d81da0e881fcb4bf317956d2c32c5e543c7d25f26cc07117ce2b",
          "index_digest": "sha256:e636f33a95c2d81da0e881fcb4bf317956d2c32c5e543c7d25f26cc07117ce2b",
          "worktree_digest": "sha256:e636f33a95c2d81da0e881fcb4bf317956d2c32c5e543c7d25f26cc07117ce2b",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/api/test/integration/assets.test.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:f5ea9b861c8b26162ba4604aa26576edacb2f33d796b298aad448c2ca9a0f37c",
          "index_digest": "sha256:f5ea9b861c8b26162ba4604aa26576edacb2f33d796b298aad448c2ca9a0f37c",
          "worktree_digest": "sha256:f5ea9b861c8b26162ba4604aa26576edacb2f33d796b298aad448c2ca9a0f37c",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/web/package.json",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:d3af40e488e9db6cba8de2817cd0e95d030cccfd0d65c344b236ff3cb19480a5",
          "index_digest": "sha256:d3af40e488e9db6cba8de2817cd0e95d030cccfd0d65c344b236ff3cb19480a5",
          "worktree_digest": "sha256:d3af40e488e9db6cba8de2817cd0e95d030cccfd0d65c344b236ff3cb19480a5",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/web/src/components/lab/LabScreen.tsx",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:b0dd7157757461653cf424a523bc58bd5f547e93b0207616912ee063463ae6c0",
          "index_digest": "sha256:b0dd7157757461653cf424a523bc58bd5f547e93b0207616912ee063463ae6c0",
          "worktree_digest": "sha256:b0dd7157757461653cf424a523bc58bd5f547e93b0207616912ee063463ae6c0",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/web/src/components/vault/AssetDrawer.tsx",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:318372b06ea0a3524441f44f4caf4b161385e5a7907be72846548d355d23e848",
          "index_digest": "sha256:318372b06ea0a3524441f44f4caf4b161385e5a7907be72846548d355d23e848",
          "worktree_digest": "sha256:318372b06ea0a3524441f44f4caf4b161385e5a7907be72846548d355d23e848",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/web/src/hooks/useAssets.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:94b127ea77a7ca4adb8bc886893cee7d713258c4f09975ec9718510be6f7c359",
          "index_digest": "sha256:94b127ea77a7ca4adb8bc886893cee7d713258c4f09975ec9718510be6f7c359",
          "worktree_digest": "sha256:94b127ea77a7ca4adb8bc886893cee7d713258c4f09975ec9718510be6f7c359",
          "untracked_digest": "absent"
        },
        {
          "path": "packages/db/prisma/schema.prisma",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:bed45768ef253e34cb185c94096431e0c340957a9db7ef6377a5170247aeb1e8",
          "index_digest": "sha256:bed45768ef253e34cb185c94096431e0c340957a9db7ef6377a5170247aeb1e8",
          "worktree_digest": "sha256:bed45768ef253e34cb185c94096431e0c340957a9db7ef6377a5170247aeb1e8",
          "untracked_digest": "absent"
        },
        {
          "path": "packages/providers/src/storage/types.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:42af75104ef1da5ba2a184aafd4d7295ef2e699bc2cf2d15f62ecaa174629eeb",
          "index_digest": "sha256:42af75104ef1da5ba2a184aafd4d7295ef2e699bc2cf2d15f62ecaa174629eeb",
          "worktree_digest": "sha256:42af75104ef1da5ba2a184aafd4d7295ef2e699bc2cf2d15f62ecaa174629eeb",
          "untracked_digest": "absent"
        },
        {
          "path": "packages/providers/src/visual/types.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:f4a6fcdb934efd272112c0b4251953a861aaf77d7fcbf2a1435573c826497671",
          "index_digest": "sha256:f4a6fcdb934efd272112c0b4251953a861aaf77d7fcbf2a1435573c826497671",
          "worktree_digest": "sha256:f4a6fcdb934efd272112c0b4251953a861aaf77d7fcbf2a1435573c826497671",
          "untracked_digest": "absent"
        },
        {
          "path": "packages/shared/src/dto/asset.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:41ef9fc55fb9bc2ae74c0d91286f877393a31e1ab6f673229bef41e164348744",
          "index_digest": "sha256:41ef9fc55fb9bc2ae74c0d91286f877393a31e1ab6f673229bef41e164348744",
          "worktree_digest": "sha256:41ef9fc55fb9bc2ae74c0d91286f877393a31e1ab6f673229bef41e164348744",
          "untracked_digest": "absent"
        },
        {
          "path": "packages/shared/src/index.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:31e6496c2a6ff57da52e8315e68776d67b4c892e54131d547fb55233843a7408",
          "index_digest": "sha256:31e6496c2a6ff57da52e8315e68776d67b4c892e54131d547fb55233843a7408",
          "worktree_digest": "sha256:31e6496c2a6ff57da52e8315e68776d67b4c892e54131d547fb55233843a7408",
          "untracked_digest": "absent"
        },
        {
          "path": "packages/shared/src/rbac.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:657dac3708fd683fe4b7bc85bba907726f1ddac757877612aa231e4c05e8cd13",
          "index_digest": "sha256:657dac3708fd683fe4b7bc85bba907726f1ddac757877612aa231e4c05e8cd13",
          "worktree_digest": "sha256:657dac3708fd683fe4b7bc85bba907726f1ddac757877612aa231e4c05e8cd13",
          "untracked_digest": "absent"
        }
      ]
    },
    "external_baseline": {
      "repository": "https://github.com/nexu-io/open-design",
      "release": "open-design-v0.27.0",
      "commit": "77b8eb889cf8a27a50d3325029d1b3bee5da0910",
      "license": "Apache-2.0",
      "runtime_contract": "HTTP/SSE project and run APIs; validate exact artifact export in step 0"
    },
    "primary_symbols": [
      {
        "symbol": "LabScreen",
        "file": "apps/web/src/components/lab/LabScreen.tsx",
        "lines": "257-352",
        "role": "EnmoLab tabs and AssetDrawer entry"
      },
      {
        "symbol": "AssetDrawer",
        "file": "apps/web/src/components/vault/AssetDrawer.tsx",
        "lines": "182-283",
        "role": "Existing preview, lineage, revision chat and download UI"
      },
      {
        "symbol": "regenerateAsset",
        "file": "apps/api/src/services/assets.ts",
        "lines": "227-355",
        "role": "Guard and lock model for mutable shot revisions"
      },
      {
        "symbol": "createTake",
        "file": "apps/api/src/orchestrator/takes.ts",
        "lines": "194-257",
        "role": "Versioned noncurrent Asset creation"
      },
      {
        "symbol": "promoteVaultTake",
        "file": "apps/api/src/orchestrator/vault-takes.ts",
        "lines": "267-370",
        "role": "Current-take promotion, variant recut and approval reopen"
      }
    ],
    "related_symbols": [
      {
        "symbol": "currentContentHash",
        "relationship": "reads current Asset IDs for approval",
        "relevance": "apps/api/src/orchestrator/approval-round.ts:68-97"
      },
      {
        "symbol": "assetsRoutes",
        "relationship": "existing RBAC-protected asset API",
        "relevance": "apps/api/src/routes/assets.ts:24-68"
      },
      {
        "symbol": "V1_ROUTES",
        "relationship": "registers new API module",
        "relevance": "apps/api/src/routes/index.ts:47-101"
      },
      {
        "symbol": "currentSkillContent",
        "relationship": "active client brand text snapshot",
        "relevance": "apps/api/src/services/client-skill.ts:103-111"
      },
      {
        "symbol": "Storage",
        "relationship": "public/private output handling",
        "relevance": "packages/providers/src/storage/types.ts:61-97"
      },
      {
        "symbol": "useRegenerateAsset",
        "relationship": "realtime/query invalidation pattern",
        "relevance": "apps/web/src/hooks/useAssets.ts:81-124"
      }
    ],
    "execution_path": [
      "Browser opens eligible image from /lab and navigates to /lab/design/[assetId].",
      "ENMO API validates session, capability, asset/client/post state, brand snapshot, and idempotency key.",
      "Durable ENMO job creates/reuses a private OD project for the root asset, submits one OD run, and reconciles status/events.",
      "OD returns editable source and a validated preview; ENMO stages the draft without changing the current Asset.",
      "User revises the draft or sends it for review; apply rechecks mutable state and creates one child Asset take.",
      "Existing promoteVaultTake/approval/variant path selects current content and invalidates prior approval as appropriate."
    ],
    "pdg_constraints": [],
    "architectural_patterns": [
      {
        "pattern": "Fastify route -> service -> transaction with requireCap",
        "example_location": "apps/api/src/routes/assets.ts:24; apps/api/src/services/assets.ts:267",
        "usage_guidance": "Keep OD credentials in injected server dependency and enforce object relationship checks in service."
      },
      {
        "pattern": "Noncurrent trial take -> reviewed promotion",
        "example_location": "apps/api/src/orchestrator/takes.ts:217; apps/api/src/orchestrator/vault-takes.ts:267",
        "usage_guidance": "Do not set isCurrent or approval state directly."
      },
      {
        "pattern": "Durable queue processor registration",
        "example_location": "apps/api/src/jobs/queues.ts:39; apps/api/src/jobs/registry.ts:47",
        "usage_guidance": "Persist external OD IDs before retries or event forwarding."
      },
      {
        "pattern": "Client skill version as agent context",
        "example_location": "apps/api/src/services/client-skill.ts:63-111",
        "usage_guidance": "Snapshot active approved client fields and skill version, exclude unapplied brand proposals."
      }
    ],
    "files_to_modify": [
      {
        "file": "apps/api/src/config.ts",
        "symbols": [
          "EnvSchema",
          "resolveConfig"
        ],
        "intended_change": "Off-by-default OD endpoint/token/readiness config."
      },
      {
        "file": "apps/api/src/deps.ts",
        "symbols": [
          "Deps",
          "createDeps"
        ],
        "intended_change": "Inject fakeable server-only OD client."
      },
      {
        "file": "packages/db/prisma/schema.prisma",
        "symbols": [
          "Client",
          "Asset"
        ],
        "intended_change": "Add DesignWorkspace/DesignRun relations and migration without replacing Asset IDs."
      },
      {
        "file": "packages/shared/src/dto/asset.ts",
        "symbols": [
          "AssetOrigin",
          "AssetParams"
        ],
        "intended_change": "Represent open_design source/provenance for applied take."
      },
      {
        "file": "apps/api/src/routes/index.ts",
        "symbols": [
          "V1_ROUTES"
        ],
        "intended_change": "Register new design routes."
      },
      {
        "file": "apps/api/src/jobs/queues.ts",
        "symbols": [
          "JOB",
          "JOB_PAYLOADS"
        ],
        "intended_change": "Durable idempotent OD reconciliation job."
      },
      {
        "file": "apps/api/src/jobs/registry.ts",
        "symbols": [
          "processors"
        ],
        "intended_change": "Register design processor."
      },
      {
        "file": "apps/web/src/components/vault/AssetDrawer.tsx",
        "symbols": [
          "AssetDrawer"
        ],
        "intended_change": "Add eligible Design entry."
      },
      {
        "file": "apps/web/src/hooks/useAssets.ts",
        "symbols": [
          "useAsset",
          "useRegenerateAsset"
        ],
        "intended_change": "Add design run queries/mutations and appropriate invalidation; preserve existing regeneration."
      },
      {
        "file": "apps/api/src/integrations/open-design.ts",
        "symbols": [],
        "intended_change": "New typed HTTP/SSE adapter."
      },
      {
        "file": "apps/api/src/services/design-runs.ts",
        "symbols": [],
        "intended_change": "New staging/apply service."
      },
      {
        "file": "apps/api/src/routes/design-runs.ts",
        "symbols": [],
        "intended_change": "New start/status/cancel/apply endpoints."
      },
      {
        "file": "apps/web/src/app/(app)/lab/design/[assetId]/page.tsx",
        "symbols": [],
        "intended_change": "New native EnmoLab design workspace."
      }
    ],
    "tests": [
      {
        "file": "apps/api/test/integration/assets.test.ts",
        "scenarios": [
          "approved/scheduled post -> apply validated OD design -> only one current take, approval reopened and schedule held",
          "stale/published/archived/concurrent source -> apply refused without current-state mutation"
        ]
      },
      {
        "file": "apps/api/test/integration/design-runs.test.ts",
        "scenarios": [
          "unauthenticated or cross-client attachment -> denied",
          "retry with same idempotency key -> one OD run",
          "OD failure/cancel -> incumbent Asset untouched",
          "wrong path/MIME/oversize output -> rejected"
        ]
      },
      {
        "file": "apps/api/src/integrations/open-design.test.ts",
        "scenarios": [
          "fake HTTP/SSE server -> bounded retry/reconnect, correct mediaExecution disabled and no browser token"
        ]
      },
      {
        "file": "apps/web/src/components/lab/design/design-model.test.ts",
        "scenarios": [
          "eligible state and status labels; draft versus applied version; disabled action while stale"
        ]
      },
      {
        "file": "apps/web/e2e/enmolab-open-design.spec.ts",
        "scenarios": [
          "Design -> start -> preview -> revise -> send for review -> approval state with fake OD and isolated E2E DB"
        ]
      }
    ],
    "verification_commands": [
      "pnpm --filter @enmo/shared test",
      "pnpm --filter @enmo/api test:unit",
      "pnpm --filter @enmo/api test:integration",
      "pnpm --filter @enmo/web test",
      "pnpm --filter @enmo/api typecheck",
      "pnpm --filter @enmo/web typecheck",
      "pnpm --filter @enmo/api build",
      "pnpm format:check",
      "pnpm --filter @enmo/web test:e2e (isolated E2E environment only)"
    ],
    "risks": [
      "No ENMO GitNexus graph/PDG index; source-derived blast radius must be rechecked during execution.",
      "OpenDesign release and export contract must be verified against actual pinned daemon before schema/UI work.",
      "OD token is single-tenant; ENMO API must be sole caller and validate client/asset linkage.",
      "Arbitrary agent HTML is untrusted; previews/export require sandbox and content bounds.",
      "Current ENMO ready asset URLs are public, so approved-only downloads need a separate storage/access decision."
    ],
    "assumptions": [
      "Pinned OD release can run locally with an installed agent runtime; prove in step 0.",
      "Editable source and preview/export can be retrieved programmatically; prove in step 0.",
      "Pilot uses one post-linked IMAGE shot, a mutable campaign, and synthetic data.",
      "Private staging storage is available; verify hasPrivateSpace before client data."
    ],
    "open_questions": [
      "Will approved-only download be a security guarantee or a UI flow?",
      "Which OD runtime/provider and persistent private deployment will be operated after pilot?",
      "Should later OD workspaces be per client rather than per asset root?"
    ],
    "avoid": [
      "Do not repeat full repository discovery; use cited source and reanchor at current HEAD.",
      "Do not mount the OD web app or expose its daemon token to browsers.",
      "Do not add OD as a global VisualProvider in the first slice.",
      "Do not let OD set current Asset, approve content, schedule, publish, or bypass ENMO's lock order.",
      "Do not send real client files or incur provider spend during contract spike."
    ]
  }
}
```

## 12. Assumptions and Open Questions

- [assumed] The pilot can run a pinned OpenDesign daemon with an agent runtime in a local/private environment. Step 0 proves this; no endpoint or model credential is assumed to exist today.
- [assumed] The pinned release can deliver both an editable source artifact and a renderable/exportable 4:5 preview. Step 0 proves the exact format and file API; if absent, select and verify a bounded renderer before coding the import path.
- [assumed] One OpenDesign project per ENMO asset root is acceptable for the pilot. It simplifies isolation and recovery; a per-client OD project can be reconsidered after actual usage and storage costs are measured.
- [assumed] The selected demo asset is a post-linked IMAGE with a valid shot and a mutable campaign. The agent should use synthetic data and choose a verified fixture before a real client.
- [assumed] ENMO can use private draft storage in the pilot environment. Production must verify `hasPrivateSpace` and a protected preview route before client data is sent to OD.
- [open] Does the client require a security-enforced ban on downloading unapproved media, or is the requested “download after approval” a product flow? Current public asset URLs make the former a separate storage/access project.
- [open] Which OpenDesign runtime/model and deployment will be funded and operated? The pilot can use a synthetic local run; live provider calls and Production deployment require separate operational choices.
- **Deferred:** video editing, standalone postless image generation, full OpenDesign web UI embedding, manual freeform canvas controls, client-portal access, multi-user real-time collaboration, provider marketplace and generalized campaign orchestration. None belongs in the first pilot.

## 13. Definition of Done

1. A signed-in eligible staff member can open **Design** from one eligible EnmoLab image, submit a request, see persisted run state and an editable-source/preview result, ask for a revision in the same design workspace, and send the selected draft for ENMO review.
2. A repeated request, page reload, worker restart or stream disconnect does not create duplicate OD runs or duplicate ENMO versions. Failed/canceled runs leave the incumbent asset and approvals unchanged.
3. Applying a validated draft creates exactly one lineage version, preserves the parent/root links, records OpenDesign provenance, and reopens or holds the existing approval/variant schedule correctly. Published, archived, stale and concurrently edited cases refuse safely.
4. The browser never receives an OD API token; client A IDs and source files cannot be attached to client B's design run. Untrusted output is bounded and previewed without script or network escape.
5. Targeted API/web tests, typechecks, build and one isolated browser story pass. One local pinned OpenDesign smoke proves actual source and preview handoff. The result is labeled **local pilot**, with Production readiness and approved-only download policy still open.
