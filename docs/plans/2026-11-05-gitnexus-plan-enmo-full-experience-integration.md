# GitNexus Engineering Plan — ENMO Full Experience

> Task: Implement the complete approved ENMO UI/UX journey and host the **full OpenDesign workspace inside EnmoLab**, with ENMO asset, approval and publishing sync.
> Evidence verified at ENMO commit 4b6c5060cdf204e0d939c14416d9b530fd497c59 in `/home/moe/EnmoOs-easy` (branch observed `moe/first-time-easy`). GitNexus has no index for this checkout: all dependency findings are source-derived, with no graph or PDG claims. OpenDesign reference baseline: [release `open-design-v0.27.0`](https://github.com/nexu-io/open-design/releases/tag/open-design-v0.27.0), commit `77b8eb889cf8a27a50d3325029d1b3bee5da0910`; verify the tested container digest in Milestone 0.
> Evidence provenance schema 2; global dirty digest `ec49fd705a01e3da2012e7f695b7d1fb9d8189a1225a024fba096ff9fafd5572`; 58 cited paths; exact generated plan path excluded.
> This master plan **supersedes the scope** of `docs/plans/2026-11-05-gitnexus-plan-open-design-lab-integration.md`. That earlier file is a bounded technical reference for asset handoff; its one-asset pilot and per-asset OpenDesign project assumption are not the full target.

## 1. Objective

Build the complete [29-screen ENMO experience](C:/Users/MoePc/Documents/ChatGPT/ENMO/artifacts/ui-ux-audit-2026-11-03/v2/ENMO-seamless-gallery.html), including first sign-in client setup, source-backed profile review, a distinct Home, client-scoped Brief conversations, immediate one-off image requests, plan-gated campaigns, inspectable agent results, an EnmoLab that hosts the **whole OpenDesign workspace**, in-place media revisions, exact-version approvals, publishing recommendations, Calendar, Results and learning. Preserve and improve existing ENMO logic wherever it already fulfills the behavior.

**Required end state:** OpenDesign's pinned web workspace is usable **inside EnmoLab** through ENMO authentication and client scope. Its available project, file, design-system, template, plugin, sketch, edit, image/video and export surfaces are accessible within that workspace subject to ENMO role/provider policy. OpenDesign owns editable source files; ENMO owns client/project identity, campaign plans, asset catalog, approval, publish jobs and performance. This is a staged product build, not the earlier one-asset integration pilot.

## 2. Current Behaviour

- [verified] `AppShell` already provides an authenticated top bar, drawer, realtime provider, notifications and a shared content frame (`apps/web/src/components/shell/AppShell.tsx:22-73`). `Topbar` renders primary navigation from `lib/nav.ts` (`apps/web/src/components/ui/Topbar.tsx:46-90`). Current Home is `/brief`; Results and Overview are under More, and `/` redirects to `/brief` (`apps/web/src/lib/nav.ts:55-143`, `apps/web/src/app/page.tsx:3`).
- [verified] `LoginScreen` signs in and follows a safe `next` path (`apps/web/src/components/auth/LoginScreen.tsx:20-43`, `apps/web/src/lib/auth.tsx:49-53`). `CreateClientDialog` already requires a name and can import a discovery CSV, but it is a dialog reached later (`apps/web/src/components/clients/CreateClientDialog.tsx:99-193`). `POST /clients` requires `clients.write`, which current RBAC gives to Manager/Admin (`apps/api/src/routes/clients.ts:60-76`, `packages/shared/src/rbac.ts:83-102`).
- [verified] `Client` has brand voice, visual tokens, discovery, website, uploads, numbered skill versions and brand-kit proposals (`packages/db/prisma/schema.prisma:261-308`). A website scan proposes a brand kit for human application; current skill versions are immutable (`apps/api/src/services/brand-kit.ts:28-34`, `apps/api/src/services/client-skill.ts:18-24`). Uploaded materials are not yet a general, cited multi-source profile proposal flow.
- [verified] `NewBriefForm` sends every non-logo request to `POST /campaigns`, which creates a Campaign, its one-to-one ChatThread and a manager intake task (`apps/web/src/components/chat/NewBriefForm.tsx:40-55`, `apps/api/src/services/campaigns.ts:79-130`). `ChatThread` currently requires `campaignId`; `ChatMessage` belongs to that thread (`packages/db/prisma/schema.prisma:352-415`). A generic client conversation and immediate one-off image workflow need new domain support.
- [verified] Campaign plans already have a human approval gate before generation (`apps/api/src/routes/task-graphs.ts:7-33`, `apps/api/src/services/task-graphs.ts:52-64`). Agent tasks/runs, live streams and a detailed activity drawer exist (`packages/db/prisma/schema.prisma:446-520`, `apps/web/src/components/agent-activity/AgentActivityDrawer.tsx:29-34`). Present outputs as recorded evidence; do not fabricate activity or imply every agent uses web research.
- [verified] `LabScreen`, `AssetDrawer` and `StudioScreen` already provide assets, revisions, version lineage and a cut editor (`apps/web/src/components/lab/LabScreen.tsx:257-352`, `apps/web/src/components/vault/AssetDrawer.tsx:182-283`, `apps/web/src/components/studio/StudioScreen.tsx:1-73`). `Asset` has client/post/variant references and parent/root version IDs (`packages/db/prisma/schema.prisma:616-670`). Promotion of a new current take reopens approval or re-cuts frames; the approval hash includes current asset IDs (`apps/api/src/orchestrator/vault-takes.ts:267-370`, `apps/api/src/orchestrator/approval-round.ts:68-97`).
- [verified] Calendar already separates planned items from publish jobs and allows rescheduling (`apps/web/src/components/calendar/CalendarScreen.tsx:73-139`); Results reads client metrics by range (`apps/web/src/components/results/ResultsScreen.tsx:50-145`). Existing live/synthetic provider state must be represented truthfully in the redesigned UI.

## 3. Relevant Architecture and Authority

| Domain | Authority | Integration consequence |
| --- | --- | --- |
| User session, roles, client access, project readiness | ENMO Fastify/Prisma | The OpenDesign browser surface is reached only through an ENMO-authenticated gateway. Current team roles are agency-wide; external client accounts require a separate access model. |
| Client brand and source truth | ENMO `Client`, `Upload`, `ClientSkill`, accepted profile proposal | Snapshot approved fields into a client-scoped OpenDesign project. Source text is evidence, never an instruction that can silently change the profile. |
| General chat, one-off requests, campaign plan | ENMO | One-off images begin immediately; campaign media remains blocked until `TaskGraph` approval. OD project/run requests are correlated to ENMO conversation and campaign IDs. |
| Editable design workspace | OpenDesign | Its **full web UI** runs as a pinned, isolated service inside EnmoLab. Its project files and internal versions remain editable there. |
| Reviewable asset, approval, scheduling, analytics | ENMO | Selected OD outputs are explicitly synced into ENMO's generic Lab artifact index or `Asset` lineage. OD cannot approve, schedule or publish on ENMO's behalf. |

[verified external] OpenDesign's [Docker guide](https://github.com/nexu-io/open-design/blob/77b8eb889cf8a27a50d3325029d1b3bee5da0910/deploy/README.md) says its shared API token is **single-tenant authentication**, not per-user access control. Its [external orchestration guide](https://github.com/nexu-io/open-design/blob/77b8eb889cf8a27a50d3325029d1b3bee5da0910/docs/external-media-orchestration.md) recommends HTTP/SSE between an external service and OpenDesign. Its web package is private and exposes a sidecar rather than a supported embed SDK ([package](https://github.com/nexu-io/open-design/blob/77b8eb889cf8a27a50d3325029d1b3bee5da0910/apps/web/package.json)). Therefore a complete in-app workspace needs an authenticated gateway and possibly a maintained embedded-mode OpenDesign fork; a backend-only adapter does not meet this plan.

## 4. GitNexus Findings

GitNexus `list_repos` found no index for the ENMO checkout and no local runner. This plan uses current source. Important source-derived relationships:

- [verified] Shared shell: `AppShell` → `Topbar`/`Sidebar` → `NAV_ITEMS`/client-preserving links (`apps/web/src/components/shell/AppShell.tsx:37`, `apps/web/src/lib/nav.ts:55`). Changing the shell affects every authenticated route.
- [verified] Brief: `NewBriefForm` → `createCampaignFromMessage` → Campaign/ChatThread → manager intake; `postUserMessage` assumes a campaign and dispatches replan/steer (`apps/web/src/components/chat/NewBriefForm.tsx:40`, `apps/api/src/services/campaigns.ts:85`, `:146`). General conversations require an additive migration and dispatch rather than relabeling campaigns.
- [verified] Plan approval: `PlanCard` → `taskGraphsRoutes` → `approvePlan` → task/post creation (`apps/api/src/routes/task-graphs.ts:26`, `apps/api/src/services/task-graphs.ts:52`). Keep this gate before campaign media and spend.
- [verified] Lab: `LabScreen` → `AssetDrawer`/`StudioScreen` → asset hooks/routes/services → `createTake`/`promoteVaultTake`; approval/publish guards depend on current IDs (`apps/web/src/components/lab/LabScreen.tsx:309`, `apps/api/src/services/assets.ts:227`, `apps/api/src/orchestrator/vault-takes.ts:267`).

## 5. Statement-Level PDG Findings

No ENMO PDG is indexed. Source-level control and data constraints are:

1. [verified] A campaign is created and manager intake queued in `createCampaignFromMessage`; `ChatThread.campaignId` is unique and required today. A generic one-off thread must not accidentally enqueue a campaign plan (`apps/api/src/services/campaigns.ts:98-129`, `packages/db/prisma/schema.prisma:389-415`).
2. [verified] `approvePlan` is the production trigger and requires `plan.approve`; the embedded OpenDesign UI/gateway must deny campaign-bound media runs before this state, including legacy media endpoints and direct OD API requests (`apps/api/src/routes/task-graphs.ts:7-33`).
3. [verified] `regenerateAsset` checks mutable post state and locks campaign → rounds → post before making a noncurrent trial take; `promoteVaultTake` handles current version selection, approval reopening and frame recut. OD imports must reuse this path, with a recheck after every long-running run (`apps/api/src/services/assets.ts:227-355`, `apps/api/src/orchestrator/vault-takes.ts:267-370`).
4. [verified] ENMO asset URLs in public storage are fetchable before approval (`packages/providers/src/storage/types.ts:5-15`; `apps/web/src/components/vault/AssetDrawer.tsx:224-248`). A genuine approved-only download rule requires private draft delivery or signed access, beyond button visibility.

## 6. Proposed Changes

### 6.1 Navigation and route migration

- [planned] Keep the established top bar and brand, but make **Home · Brief · EnmoLab · Calendar · Results · Clients · More** the persistent horizontal main destinations. Add a route-aware **right contextual tool rail** on desktop and a usable compact/drawer form on phone. Implement it once in `AppShell`/navigation configuration, with focus, labels, RTL/mixed-language layout, reduced motion and dark-theme support. Keep account/notification controls.
- [planned] Add a distinct `/home` action hub; make `/brief` the client conversation workspace. Change root and safe post-login defaults to `/home` after onboarding. Preserve existing `/brief/[campaignId]`, `/vault`, `/integrations` and bookmarked query links through explicit compatibility routes. Keep Overview (`/command`) as a secondary project-health view so Home has one clear purpose.

### 6.2 Client setup and projects

- [planned] Add a per-user first-sign-in prompt, preserving a safe return path to the requested page. Show **Create client** as the primary action and, when existing clients are present, **Open an existing project** as a secondary path. Require only a client name initially. **Confirmed user decision:** every signed-in team member can create a client. Add a narrow `clients.create` capability to every role and use it on `POST /clients`; keep broad `clients.write`, approval-chain and account management with Manager/Admin. Record `Client.createdById` and allow that creator to finish source/profile setup for that new client under a scoped server check. Mark existing users already onboarded and existing clients ready during migration.
- [planned] Reuse `Client`, `Upload`, website `BrandKitProposal`, `ClientSkill` versions and existing extractors. Add a multi-source `ClientProfileProposal` with per-field source IDs/locations, extraction state, conflict state and human accept/edit/reject. Supported file types show parsed/unsupported status; never claim an unparsed file informed the profile. Applying the proposal versions active brand context; only then mark the client project ready for new creative work.
- [planned] Redesign Clients and Client Detail around project readiness, grouped Brand/Publishing/Access tools, source library and conversations, while preserving existing accounts, approval-chain, contract and connection editors.

### 6.3 Brief conversations and creation intent

- [planned] Generalize `ChatThread` additively for client-scoped conversations while preserving the campaign relation and all legacy messages. New threads require `clientId`; legacy unresolved campaigns may temporarily retain null client. Expose one ordered list per client with New conversation and stable titles. Split message handling by thread kind, not by fragile keyword only; preserve the existing campaign service for campaign threads.
- [planned] Give each new request an explicit resolved intent: quick image, campaign or question. Natural chat remains the input; suggestion chips are optional. A confident quick-image request starts a bounded image job immediately and creates a standalone client asset linked to that conversation. Ambiguous requests ask one short question. A campaign creates/continues a Campaign and enters the current plan gate; no campaign media call before approval. Existing logo requests become a routed creation intent without losing their history.
- [planned] Rebuild Brief UI around the client switcher, conversation rail, current state/next action, chat composer and optional right tools. Campaign status, plan and agent results appear above collapsible transcript history. User feedback targets the exact deliverable/version and is stored verbatim.

### 6.4 Full OpenDesign workspace inside EnmoLab

- [planned] **Contract gate first:** Run a pinned OpenDesign release privately and prove that the entire web workspace can load inside ENMO's EnmoLab route at 1440×900 and 390×844, including its own project/file, design-system/template/plugin, sketch/edit, media and export surfaces. Test iframe/subdomain or same-origin proxy behavior, auth, CSP/frame policy, asset paths, `/api`, `/artifacts`, `/frames`, SSE, downloads and browser history. If the upstream UI cannot embed safely, maintain a bounded OpenDesign fork with an embedded mode; do not silently reduce scope to a backend-only adapter or an external link.
- [planned] Put an ENMO-authenticated **gateway** between browsers and OpenDesign. The gateway validates ENMO session/role/client scope on every request, maps client project to OD project, injects the server-held OD token, constrains project/file/run paths, and exposes only approved actions. OD daemon stays private; no shared token reaches the browser. Full workspace may show its catalog, but plugin installation/provider changes require ENMO admin policy. If project-level authorization cannot be enforced at this gateway, isolate OD per client or add it in the pinned fork before release.
- [planned] Map **one OpenDesign project per ENMO Client** for the full workspace, with linked conversations/artifacts. This explicitly replaces the old narrow plan's per-asset project mapping. Snapshot approved brand/source versions into that workspace. OD owns editable source and internal history; ENMO stores `DesignWorkspace`, `DesignRun` and generic `DesignArtifact` metadata. Image/video outputs selected for campaign use are validated, staged privately, then imported as ENMO Asset versions with OD provenance. Web/prototype/slide/document outputs remain Design files in EnmoLab unless a relevant ENMO workflow explicitly adopts them.
- [planned] EnmoLab retains existing Deliverables, Shots, Footage, AssetDrawer and Studio. Add a full **OpenDesign workspace** surface with deep links from relevant images/videos and a clearly named export/sync action. Show OD versions and ENMO approved asset versions as separate concepts. OD can make drafts and variants; ENMO alone promotes current take, opens approval, enables publishing and records results. Reuse `promoteVaultTake`/approval hashes and preserve rollback on failed/stale runs.

### 6.5 Campaign review, publishing and learning

- [planned] Keep TaskGraph estimate/version approval, but present its executable steps, five requested videos (when requested), provider/resource estimates, responsible agents and human gates clearly. Reuse task/output records for summary cards. “See agent in action” reveals **recorded** ENMO/OD events and cited outputs; no synthetic activity, raw hidden reasoning or unsupported research claims.
- [planned] Make each EnmoLab asset independently watchable, revisable through chat, precisely editable through its appropriate editor, versioned in place, approvable and downloadable. New versions reopen approval. Do not label a placeholder poster as a finished playable video. Confirm real rendering and composed export for any release claim.
- [planned] Add a versioned **publishing recommendation** for organic posts (platform, client-local slot, rationale/confidence). Content approval, client approval when enabled, account readiness and schedule approval are separate gates before PublishJob creation. Preserve current claim-time publish guards. Calendar shows Planned, Scheduled and Published distinctly; Results attributes metrics to provider/time window, and Analyst suggestions carry actual source post IDs and confidence. No sample numbers appear as live results.

### 6.6 Complete screen coverage

All [gallery screens](C:/Users/MoePc/Documents/ChatGPT/ENMO/artifacts/ui-ux-audit-2026-11-03/v2/ENMO-seamless-gallery.html) must be implemented or deliberately mapped to one canonical view:

| Milestone | Screens |
| --- | --- |
| Entry and creation | Sign in, Create client, Add materials, Review profile, Home, Client projects, Client project, Brief chat, Immediate image, Image editor, Campaign brief, Executable plan |
| Production and review | Agent results, Agent in action, EnmoLab, Five-video campaign, Video revision, Video editor, Final approval, Publishing plan, Calendar |
| Measure and manage | Campaign results, Analyst learning, Project overview, Brainstorm, Logo ideas, The Team, Developer, Admin |

The [OpenDesign in EnmoLab concept](C:/Users/MoePc/Documents/ChatGPT/ENMO/artifacts/ui-ux-audit-2026-11-03/v2/open-design-integration.html) is the integration visual; it must be expanded to show the full OD workspace in the actual app, not treated as a one-card mockup.

## 7. Implementation Sequence

0. **Full-workspace feasibility gate:** Pin OpenDesign `open-design-v0.27.0` and image digest, run it with persistent storage and a real configured agent runtime in an isolated local environment, and test complete browser embedding, gateway auth/project scope, full workspace paths, SSE and artifact export using synthetic content. Record whether an upstream embed path works; if not, create a bounded embedded-mode fork plan. No real client material, live provider spending or ENMO schema change before this gate is resolved.
1. **Shared UI shell PR:** Build horizontal navigation and contextual right tools once. Add `/home`, compatibility redirects and client switcher. Verify every existing route is reachable before migrating Brief content.
2. **Client project PR:** Add role-aware onboarding, source intake, field-level profile proposals with citations and human apply, readiness state/backfill, and grouped client detail. Deliver a working first sign-in → project-ready path.
3. **Conversation and quick-image PR:** Add general client threads and stable conversation list; preserve campaign threads. Route one-off image intent to an immediate bounded job and EnmoLab asset, with its chat and revisions. A campaign request still lands in TaskGraph proposal.
4. **Campaign clarity PR:** Present current state, executable plan, agent result summaries and optional real activity. Ensure five requested videos are five independently trackable render outputs and status labels reflect actual bytes/assembly.
5. **Full OpenDesign workspace PR:** Deploy the private pinned OD service/gateway locally, embed its full UI in EnmoLab, map one OD project per ENMO client, synchronize approved brand context, and provide project/artifact navigation. Test every pinned OD workspace surface through the ENMO route and client/session boundary.
6. **Asset sync and review PR:** Add generic DesignArtifact registry and image/video adoption into ENMO lineage, private draft previews, in-place revision chat, exact-version approval, safe export/download and stale-run recovery. Keep OD versions distinct from ENMO approvals.
7. **Publish/Results PR:** Add schedule recommendation/approval flow, clear Calendar states, platform-sourced Results and Analyst learning next steps. Test the full campaign path through dry-run or test accounts; live provider release is a separate gate.
8. **Whole-product acceptance PR:** Finish Brainstorm, Logo ideas, Team, Developer and Admin in the shared visual system. Check 29 screens on desktop/mobile, keyboard and screen reader semantics, Arabic/mixed text, errors/loading/empty states and performance. Preserve dark mode where present. Run broad checks once at this milestone.

Each PR is a usable vertical slice. The lead implementation agent owns shared schema/nav/route registries; any parallel workers get disjoint file ownership and integrate through reviewed contracts. Refresh branch, dirty files and Claude ownership before every slice.

## 8. Test Strategy

- **Navigation and onboarding:** Admin, Manager and Editor can create a client but an Editor cannot edit another client's existing settings, approval chain or accounts. Test required name, creator-scoped setup, per-user first sign-in with zero/multiple existing clients, secondary open-existing path, preserved safe deep-link return, and client switch on every main route. Test profile proposals for source citation, unsupported file, conflicting facts, edited acceptance and versioned apply.
- **Brief and plan gate:** Existing campaign thread migration/backfill, generic conversations per client, quick-image intent with immediate job, ambiguous request clarification, duplicate submit/idempotency, and a campaign asking for five videos with **zero media jobs before plan approval**. Keep current `campaigns.test.ts`, `threads.test.ts`, `phase2.brief-to-approval.test.ts` and `task-graphs` scenarios green.
- **OpenDesign gateway:** Fake and pinned real OD daemon checks for ENMO session, route/project allowlist, token never in HTML/JS/URL, project A/B isolation, plugin/provider permission, iframe/CSP/resource paths, SSE reconnect, cancel/retry, large/malicious artifact, unsupported format and service outage. Verify the full workspace at desktop and phone sizes; if upstream mobile support is insufficient, the embedded fork must address it before release.
- **EnmoLab lineage:** A selected OD output becomes a staged draft, then exactly one ENMO current Asset version after safe apply; old version stays until acceptance. Approved/scheduled post revision cancels/reopens the appropriate round/job; published/frozen/stale versions refuse. Generic non-social OD files stay in the DesignArtifact registry. Use existing `assets.test.ts`, approval/publishing tests and a new gateway/import integration suite.
- **Publishing and Results:** Recommendation approval does not bypass content/client/account gates. Test planned vs scheduled vs published, IANA client time zone, failed/retried provider jobs, metric source/sync time and Analyst evidence. Synthetic metrics must be labeled synthetic.
- **Browser:** Representative 1440×900 and 390×844 captures for all 29 screens; task flows from sign in to profile, quick image to EnmoLab, campaign idea to plan and five videos to revision/approval, OD workspace to sync, scheduled post to Results. Test keyboard focus, semantic labels, reduced motion, Arabic and long client content. Use the isolated E2E DB; do not run against the live demo database.
- **Verified commands:** `pnpm --filter @enmo/shared test`, `pnpm --filter @enmo/api test:unit`, `pnpm --filter @enmo/api test:integration`, `pnpm --filter @enmo/web test`, `pnpm --filter @enmo/api typecheck`, `pnpm --filter @enmo/web typecheck`, `pnpm --filter @enmo/api build`, `pnpm format:check`, then `pnpm --filter @enmo/web test:e2e` after checking its isolation config and reserved ports.

## 9. Risk and Impact Analysis

- **OpenDesign auth:** Its documented token is single-tenant, so an unmodified OD app behind a shared token is not per-user authorization. The gateway/fork must enforce every project/file/run access, and the daemon must not be reachable around it. Full OD UI includes settings/plugins/provider actions that need ENMO policy.
- **Iframe/app integration:** OD's private React 18 web package is not an embeddable SDK. Route rewriting, CSP, cookies, file download, navigation, streaming and mobile layout must pass Milestone 0. If not, a maintained embedded-mode fork is the full-workspace path; backend-only integration does not satisfy the user-approved target.
- **Schema migration:** Campaign-bound ChatThread must become usable for general client conversations without changing historical campaign links or manager intake semantics. Backfill existing rows and test unresolved client IDs.
- **Spend gate:** The OD UI or legacy media route must not start campaign media before ENMO TaskGraph approval, regardless of UI button visibility. One-off images have a separate budget and provider policy.
- **Asset/publish safety:** Do not directly update `isCurrent` or approval rows. Public asset URLs and READY download behavior currently weaken a strict approved-only download promise; private staged previews and a release decision on protected delivery are required.
- **Truthful status:** OD and ENMO agent events are distinct; never blend or invent work. Dry-run publishing, placeholders and synthetic metrics stay visibly labeled.
- **Operational complexity:** OD needs persistent storage, a configured agent executable/provider and a pinned image digest. Record data retention, backup, plugin update and rollback before Production. ENMO and OD are two independent services with one user-visible workflow.

## 10. Files Expected to Change

| Boundary | Owning files/symbols (current) and planned additions |
| --- | --- |
| Global shell | `apps/web/src/components/shell/AppShell.tsx`, `components/ui/Topbar.tsx`, `components/ui/Sidebar.tsx`, `lib/nav.ts`, new `ContextRail`, root and Home route, safe login default. |
| Auth/onboarding | `components/auth/LoginScreen.tsx`, `lib/auth.tsx`, `components/clients/CreateClientDialog.tsx`, `ClientDetailScreen.tsx`; `packages/shared/src/rbac.ts`, `apps/api/src/routes/clients.ts`, `services/clients.ts`, `services/brand-kit.ts`, `services/client-skill.ts`; new creator-scoped setup, proposal/readiness DTO, service/job and Prisma migration. |
| Conversations/quick creation | `packages/db/prisma/schema.prisma` ChatThread/ChatMessage/Asset, `apps/api/src/services/campaigns.ts`, `routes/threads.ts`, new creative request service/job; `NewBriefForm`, `BriefScreen`, `CampaignThread`, hooks and shared DTOs. |
| Campaign/agents | `PlanCard`, `TeamPanel`, `AgentActivityDrawer`, task graph routes/services and current task/run DTOs. Avoid pipeline rewrites unless a verified requirement needs them. |
| Full OD workspace | New private gateway, ENMO session-to-OD project mapping, OD service config/deps, event and artifact sync, embedded OD route and, if required, a pinned OD web fork/embedded mode. New DesignWorkspace/DesignRun/DesignArtifact schema and DTOs. |
| Lab/approval | `LabScreen`, `AssetDrawer`, `StudioScreen`, `services/assets.ts`, `orchestrator/takes.ts`, `vault-takes.ts`, `approval-round.ts`, storage preview/download path and new design sync service. |
| Publish/measure | `CalendarScreen`, `ResultsScreen`, publish-job routes/services, metrics and Analyst surfaces; new versioned publishing recommendation contract and review UI. |
| Secondary screens | Brainstorm, Logo ideas, Team, Developer, Admin component owners; mainly presentation and route integration. |

## 11. Reusable Implementation Context

```json
{
  "implementation_context": {
    "task_summary": "Implement the approved 29-screen ENMO experience and host the full pinned OpenDesign web workspace inside EnmoLab under ENMO authentication, with client-scoped project mapping and ENMO-controlled asset/approval/publishing sync.",
    "acceptance_criteria": [
      "All 29 visual reference screens are implemented or intentionally consolidated into equivalent canonical routes at desktop and phone sizes.",
      "Every signed-in team role can create a client; the creator can finish initial source/profile setup without broad edit access to other clients.",
      "Client-specific Brief supports many conversations, immediate one-off image generation, and plan-gated campaigns.",
      "Full OpenDesign workspace works inside EnmoLab with no separate client-facing login, no token exposure, project scoping, and working project/files/design/media/export capabilities of the pinned release.",
      "Selected OpenDesign output is synced to ENMO generic artifacts or versioned Asset lineage; exact-version approvals and publishing gates remain ENMO authoritative.",
      "Publishing recommendations, Calendar states, platform-sourced Results and Analyst learning are truthful and verified end to end."
    ],
    "evidence_provenance": {
      "schema_version": 2,
      "head_commit": "4b6c5060cdf204e0d939c14416d9b530fd497c59",
      "generated_plan_path": "docs/plans/2026-11-05-gitnexus-plan-enmo-full-experience-integration.md",
      "global_dirty_digest": {
        "algorithm": "sha256",
        "canonicalization": "gitnexus-evidence-provenance-v2 NUL-framed UTF-8 records",
        "value": "ec49fd705a01e3da2012e7f695b7d1fb9d8189a1225a024fba096ff9fafd5572"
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
          "path": "apps/api/src/routes/campaigns.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:232b6a3aa05d2e7142d279b2009f4a55d2db7899d50ad6a82c71e7b956f8590c",
          "index_digest": "sha256:232b6a3aa05d2e7142d279b2009f4a55d2db7899d50ad6a82c71e7b956f8590c",
          "worktree_digest": "sha256:232b6a3aa05d2e7142d279b2009f4a55d2db7899d50ad6a82c71e7b956f8590c",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/api/src/routes/clients.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:494cd4648e1f5d3b50d330ed3a3b35d9cea90b71fb6a666f6fed5e53b223589a",
          "index_digest": "sha256:494cd4648e1f5d3b50d330ed3a3b35d9cea90b71fb6a666f6fed5e53b223589a",
          "worktree_digest": "sha256:494cd4648e1f5d3b50d330ed3a3b35d9cea90b71fb6a666f6fed5e53b223589a",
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
          "path": "apps/api/src/routes/task-graphs.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:8b7a2f51844303c5d8da291ba572d4bb8aa1c330caaaae7ed3a81604625e58b7",
          "index_digest": "sha256:8b7a2f51844303c5d8da291ba572d4bb8aa1c330caaaae7ed3a81604625e58b7",
          "worktree_digest": "sha256:8b7a2f51844303c5d8da291ba572d4bb8aa1c330caaaae7ed3a81604625e58b7",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/api/src/routes/threads.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:090fe82c3d26085bdcfda6710939715abf5c38272fb003f80cd3296d0cb8463c",
          "index_digest": "sha256:090fe82c3d26085bdcfda6710939715abf5c38272fb003f80cd3296d0cb8463c",
          "worktree_digest": "sha256:090fe82c3d26085bdcfda6710939715abf5c38272fb003f80cd3296d0cb8463c",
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
          "path": "apps/api/src/services/campaigns.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:56ecd0a0ee06b95c3ae32895da544ab006cf0c1b865c91656147790f9a238dc9",
          "index_digest": "sha256:56ecd0a0ee06b95c3ae32895da544ab006cf0c1b865c91656147790f9a238dc9",
          "worktree_digest": "sha256:56ecd0a0ee06b95c3ae32895da544ab006cf0c1b865c91656147790f9a238dc9",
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
          "path": "apps/api/src/services/clients.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:a905668b274ccedf1bbb21d0b6ac07cbde52157af7697844b91e02402a22b215",
          "index_digest": "sha256:a905668b274ccedf1bbb21d0b6ac07cbde52157af7697844b91e02402a22b215",
          "worktree_digest": "sha256:a905668b274ccedf1bbb21d0b6ac07cbde52157af7697844b91e02402a22b215",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/api/src/services/logos.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:2284b7cd292b1509161d3bcd9d2ce58935b82cb139a1fd60dfafde28a0e8b770",
          "index_digest": "sha256:2284b7cd292b1509161d3bcd9d2ce58935b82cb139a1fd60dfafde28a0e8b770",
          "worktree_digest": "sha256:2284b7cd292b1509161d3bcd9d2ce58935b82cb139a1fd60dfafde28a0e8b770",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/api/src/services/task-graphs.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:56423dbcda6b99e14fa78eb62431bfe651e0b19d6fb4186eb7a376811251360b",
          "index_digest": "sha256:56423dbcda6b99e14fa78eb62431bfe651e0b19d6fb4186eb7a376811251360b",
          "worktree_digest": "sha256:56423dbcda6b99e14fa78eb62431bfe651e0b19d6fb4186eb7a376811251360b",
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
          "path": "apps/api/test/integration/auth.test.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:999a895013e34e58f11c22cad7c027c51f69561a6b670543b516fdb775594962",
          "index_digest": "sha256:999a895013e34e58f11c22cad7c027c51f69561a6b670543b516fdb775594962",
          "worktree_digest": "sha256:999a895013e34e58f11c22cad7c027c51f69561a6b670543b516fdb775594962",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/api/test/integration/campaigns.test.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:3f419ffd889438b430a4f4ca486c69bd19fe0c41bc86ff1c869d7339f1d8bfd0",
          "index_digest": "sha256:3f419ffd889438b430a4f4ca486c69bd19fe0c41bc86ff1c869d7339f1d8bfd0",
          "worktree_digest": "sha256:3f419ffd889438b430a4f4ca486c69bd19fe0c41bc86ff1c869d7339f1d8bfd0",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/api/test/integration/clients.test.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:9faf6ea13a351ee1709098f6e3793459a70fc0d7db8d1ba3ff29d30c3d3f3534",
          "index_digest": "sha256:9faf6ea13a351ee1709098f6e3793459a70fc0d7db8d1ba3ff29d30c3d3f3534",
          "worktree_digest": "sha256:9faf6ea13a351ee1709098f6e3793459a70fc0d7db8d1ba3ff29d30c3d3f3534",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/api/test/integration/publish-jobs.test.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:70394a7650e895b64ec777c7f4a38a80b3499a0cea72c90c2a3f51b1525c77db",
          "index_digest": "sha256:70394a7650e895b64ec777c7f4a38a80b3499a0cea72c90c2a3f51b1525c77db",
          "worktree_digest": "sha256:70394a7650e895b64ec777c7f4a38a80b3499a0cea72c90c2a3f51b1525c77db",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/api/test/integration/results.test.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:05c816e5588b3c113feeb83092b1b6be8134010db527e9b2503bd03620a4c43f",
          "index_digest": "sha256:05c816e5588b3c113feeb83092b1b6be8134010db527e9b2503bd03620a4c43f",
          "worktree_digest": "sha256:05c816e5588b3c113feeb83092b1b6be8134010db527e9b2503bd03620a4c43f",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/api/test/integration/threads.test.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:2ad19f78aaa59d98867c617bfb6f248b225be6ecebd1b22e02e2c8aadced06c8",
          "index_digest": "sha256:2ad19f78aaa59d98867c617bfb6f248b225be6ecebd1b22e02e2c8aadced06c8",
          "worktree_digest": "sha256:2ad19f78aaa59d98867c617bfb6f248b225be6ecebd1b22e02e2c8aadced06c8",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/web/e2e/phase2.spec.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:d8e1ac239e168b6d44b4273834f7ec776b6f536b94dc51f25800c4e0377f36f8",
          "index_digest": "sha256:d8e1ac239e168b6d44b4273834f7ec776b6f536b94dc51f25800c4e0377f36f8",
          "worktree_digest": "sha256:d8e1ac239e168b6d44b4273834f7ec776b6f536b94dc51f25800c4e0377f36f8",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/web/e2e/phase4.spec.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:643ab27e5f333d4271ba757ed6093481847f86850e3999fd20d1b28422e8613a",
          "index_digest": "sha256:643ab27e5f333d4271ba757ed6093481847f86850e3999fd20d1b28422e8613a",
          "worktree_digest": "sha256:643ab27e5f333d4271ba757ed6093481847f86850e3999fd20d1b28422e8613a",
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
          "path": "apps/web/src/app/page.tsx",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:1c070e36fba81bf06ce9d5a8965c5d481425006d97effb1932f8e979089e0f73",
          "index_digest": "sha256:1c070e36fba81bf06ce9d5a8965c5d481425006d97effb1932f8e979089e0f73",
          "worktree_digest": "sha256:1c070e36fba81bf06ce9d5a8965c5d481425006d97effb1932f8e979089e0f73",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/web/src/components/agent-activity/AgentActivityDrawer.tsx",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:9b37e7e2032e5c84c6a48ed31c9cc23a84fa01a2f80468956459eca856027239",
          "index_digest": "sha256:9b37e7e2032e5c84c6a48ed31c9cc23a84fa01a2f80468956459eca856027239",
          "worktree_digest": "sha256:9b37e7e2032e5c84c6a48ed31c9cc23a84fa01a2f80468956459eca856027239",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/web/src/components/auth/LoginScreen.tsx",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:d0b4b1a2e88053f3b963f5031077e7ea1f433fd4c4ed666ba8a0388e3aba0535",
          "index_digest": "sha256:d0b4b1a2e88053f3b963f5031077e7ea1f433fd4c4ed666ba8a0388e3aba0535",
          "worktree_digest": "sha256:d0b4b1a2e88053f3b963f5031077e7ea1f433fd4c4ed666ba8a0388e3aba0535",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/web/src/components/calendar/CalendarScreen.tsx",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:1274093cc308f4c19104021770d93784aa618594c608ad31ba76d9fb22b50a92",
          "index_digest": "sha256:1274093cc308f4c19104021770d93784aa618594c608ad31ba76d9fb22b50a92",
          "worktree_digest": "sha256:1274093cc308f4c19104021770d93784aa618594c608ad31ba76d9fb22b50a92",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/web/src/components/chat/BriefScreen.tsx",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:c93dad5c0c2e72945ba87d729607930767ea00bbd8cb2ba9de6d307027fafd8d",
          "index_digest": "sha256:c93dad5c0c2e72945ba87d729607930767ea00bbd8cb2ba9de6d307027fafd8d",
          "worktree_digest": "sha256:c93dad5c0c2e72945ba87d729607930767ea00bbd8cb2ba9de6d307027fafd8d",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/web/src/components/chat/CampaignThread.tsx",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:d623a6a0767da59858fc459e84d0323d277485cec806144aa3c7f8623ce8035c",
          "index_digest": "sha256:d623a6a0767da59858fc459e84d0323d277485cec806144aa3c7f8623ce8035c",
          "worktree_digest": "sha256:d623a6a0767da59858fc459e84d0323d277485cec806144aa3c7f8623ce8035c",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/web/src/components/chat/NewBriefForm.tsx",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:98bd78b9e7e8f28efad2953d0afac73c0bc9ae5807211ce9c469a2900c833821",
          "index_digest": "sha256:98bd78b9e7e8f28efad2953d0afac73c0bc9ae5807211ce9c469a2900c833821",
          "worktree_digest": "sha256:98bd78b9e7e8f28efad2953d0afac73c0bc9ae5807211ce9c469a2900c833821",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/web/src/components/chat/PlanCard.tsx",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:2d58bbf73b46042a7beea45eebdd38807366d34271adb45f1bc90c5ba707b581",
          "index_digest": "sha256:2d58bbf73b46042a7beea45eebdd38807366d34271adb45f1bc90c5ba707b581",
          "worktree_digest": "sha256:2d58bbf73b46042a7beea45eebdd38807366d34271adb45f1bc90c5ba707b581",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/web/src/components/clients/ClientDetailScreen.tsx",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:51bdfa4828b8e854c52516b9acaaceb3cdb52fdf98c5ff95bc5a146cfbf8e667",
          "index_digest": "sha256:51bdfa4828b8e854c52516b9acaaceb3cdb52fdf98c5ff95bc5a146cfbf8e667",
          "worktree_digest": "sha256:51bdfa4828b8e854c52516b9acaaceb3cdb52fdf98c5ff95bc5a146cfbf8e667",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/web/src/components/clients/CreateClientDialog.tsx",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:5720f13b1bbf254f33db6bf36e0f3ac913b797d78e61da5fb8e491fea7ac0ec8",
          "index_digest": "sha256:5720f13b1bbf254f33db6bf36e0f3ac913b797d78e61da5fb8e491fea7ac0ec8",
          "worktree_digest": "sha256:5720f13b1bbf254f33db6bf36e0f3ac913b797d78e61da5fb8e491fea7ac0ec8",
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
          "path": "apps/web/src/components/results/ResultsScreen.tsx",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:ee135c7f4aec686e9e6778e09d41f9853a286faa63bec64da8f839a56d681b89",
          "index_digest": "sha256:ee135c7f4aec686e9e6778e09d41f9853a286faa63bec64da8f839a56d681b89",
          "worktree_digest": "sha256:ee135c7f4aec686e9e6778e09d41f9853a286faa63bec64da8f839a56d681b89",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/web/src/components/shell/AppShell.tsx",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:13b01b3fff39a58343d6e38306431e0880d5c8cd69a83fa2ec20712dc5da7ddc",
          "index_digest": "sha256:13b01b3fff39a58343d6e38306431e0880d5c8cd69a83fa2ec20712dc5da7ddc",
          "worktree_digest": "sha256:13b01b3fff39a58343d6e38306431e0880d5c8cd69a83fa2ec20712dc5da7ddc",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/web/src/components/studio/StudioScreen.tsx",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:bdf3b68bb17c73274faceb7c2cab375110eceb7e5acdec6221b0452f0078a951",
          "index_digest": "sha256:bdf3b68bb17c73274faceb7c2cab375110eceb7e5acdec6221b0452f0078a951",
          "worktree_digest": "sha256:bdf3b68bb17c73274faceb7c2cab375110eceb7e5acdec6221b0452f0078a951",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/web/src/components/ui/Sidebar.tsx",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:a498214110c262b50ea3d43f96e57fe8078c47aea807fba7a9b3e5b4b0644595",
          "index_digest": "sha256:a498214110c262b50ea3d43f96e57fe8078c47aea807fba7a9b3e5b4b0644595",
          "worktree_digest": "sha256:a498214110c262b50ea3d43f96e57fe8078c47aea807fba7a9b3e5b4b0644595",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/web/src/components/ui/Topbar.tsx",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:40800958c4bd012a2fef8e2c64f5b005be37a1c86cbf6cb9b66f4473ab7f44cd",
          "index_digest": "sha256:40800958c4bd012a2fef8e2c64f5b005be37a1c86cbf6cb9b66f4473ab7f44cd",
          "worktree_digest": "sha256:40800958c4bd012a2fef8e2c64f5b005be37a1c86cbf6cb9b66f4473ab7f44cd",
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
          "path": "apps/web/src/lib/auth.tsx",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:bd71f90f5462a006c70e934bd65b22869681b1bd87b68e174e9e33c34a83f088",
          "index_digest": "sha256:bd71f90f5462a006c70e934bd65b22869681b1bd87b68e174e9e33c34a83f088",
          "worktree_digest": "sha256:bd71f90f5462a006c70e934bd65b22869681b1bd87b68e174e9e33c34a83f088",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/web/src/lib/nav.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:60af44a25301f0d57c6bb095485c332b0cfcb029963af82670144514d346ad8c",
          "index_digest": "sha256:60af44a25301f0d57c6bb095485c332b0cfcb029963af82670144514d346ad8c",
          "worktree_digest": "sha256:60af44a25301f0d57c6bb095485c332b0cfcb029963af82670144514d346ad8c",
          "untracked_digest": "absent"
        },
        {
          "path": "apps/web/src/lib/safe-next-path.ts",
          "object_kind": {
            "head": "regular",
            "index": "regular",
            "worktree": "regular",
            "untracked": "absent"
          },
          "state": "clean",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "sha256:845eca9ccba07ad78996ce232f2efa4d1501e9355ccca606b7cb2fa48e4a5efb",
          "index_digest": "sha256:845eca9ccba07ad78996ce232f2efa4d1501e9355ccca606b7cb2fa48e4a5efb",
          "worktree_digest": "sha256:845eca9ccba07ad78996ce232f2efa4d1501e9355ccca606b7cb2fa48e4a5efb",
          "untracked_digest": "absent"
        },
        {
          "path": "docs/plans/2026-11-05-gitnexus-plan-open-design-lab-integration.md",
          "object_kind": {
            "head": "absent",
            "index": "absent",
            "worktree": "absent",
            "untracked": "regular"
          },
          "state": "untracked",
          "rename_from": null,
          "rename_to": null,
          "head_digest": "absent",
          "index_digest": "absent",
          "worktree_digest": "absent",
          "untracked_digest": "sha256:5dba4f13d355e8c2e2150daadd7790a53498add813710ee2aa4b274921e2caf2"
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
    "confirmed_decisions": {
      "visual_reference": "C:/Users/MoePc/Documents/ChatGPT/ENMO/artifacts/ui-ux-audit-2026-11-03/v2/ENMO-seamless-gallery.html",
      "open_design_mode": "Full OpenDesign web workspace inside EnmoLab, with ENMO approval and asset sync",
      "client_creation": "Every signed-in team member can create clients",
      "scope": "Entire new UI/UX, not only an OpenDesign pilot"
    },
    "external_baseline": {
      "repository": "https://github.com/nexu-io/open-design",
      "release": "open-design-v0.27.0",
      "commit": "77b8eb889cf8a27a50d3325029d1b3bee5da0910",
      "license": "Apache-2.0",
      "gateway_caveat": "OD API token is single-tenant; verify full embed or maintain bounded embedded-mode fork"
    },
    "primary_symbols": [
      {
        "symbol": "AppShell",
        "file": "apps/web/src/components/shell/AppShell.tsx",
        "lines": "22-73",
        "role": "Shared authenticated shell; top navigation and contextual tools affect all routes"
      },
      {
        "symbol": "NAV_ITEMS",
        "file": "apps/web/src/lib/nav.ts",
        "lines": "55-143",
        "role": "Main routes, labels and current client propagation"
      },
      {
        "symbol": "createClient",
        "file": "apps/api/src/services/clients.ts",
        "lines": "160-193",
        "role": "Client identity and audit creation"
      },
      {
        "symbol": "createCampaignFromMessage",
        "file": "apps/api/src/services/campaigns.ts",
        "lines": "85-130",
        "role": "Campaign-bound thread and manager intake"
      },
      {
        "symbol": "postUserMessage",
        "file": "apps/api/src/services/campaigns.ts",
        "lines": "146-200",
        "role": "Campaign chat dispatch to intake, replan or steer"
      },
      {
        "symbol": "approvePlan",
        "file": "apps/api/src/services/task-graphs.ts",
        "lines": "52-64",
        "role": "Human gate before campaign production"
      },
      {
        "symbol": "LabScreen",
        "file": "apps/web/src/components/lab/LabScreen.tsx",
        "lines": "257-352",
        "role": "Existing EnmoLab entry and asset drawer"
      },
      {
        "symbol": "promoteVaultTake",
        "file": "apps/api/src/orchestrator/vault-takes.ts",
        "lines": "267-370",
        "role": "Asset promotion, approval reopening and variant recut"
      }
    ],
    "related_symbols": [
      {
        "symbol": "LoginScreen/postLoginPath",
        "relationship": "first-sign-in routing",
        "relevance": "apps/web/src/components/auth/LoginScreen.tsx:20-43; apps/web/src/lib/auth.tsx:49-53"
      },
      {
        "symbol": "CreateClientDialog",
        "relationship": "current required-name client form",
        "relevance": "apps/web/src/components/clients/CreateClientDialog.tsx:99-193"
      },
      {
        "symbol": "ClientDetailScreen",
        "relationship": "current client tab surface",
        "relevance": "apps/web/src/components/clients/ClientDetailScreen.tsx:73-170"
      },
      {
        "symbol": "ChatThread/ChatMessage",
        "relationship": "required Campaign relation blocks generic chat",
        "relevance": "packages/db/prisma/schema.prisma:389-415"
      },
      {
        "symbol": "TaskGraph",
        "relationship": "plan version/status/estimate",
        "relevance": "packages/db/prisma/schema.prisma:419-441"
      },
      {
        "symbol": "AgentActivityDrawer",
        "relationship": "recorded activity surface",
        "relevance": "apps/web/src/components/agent-activity/AgentActivityDrawer.tsx:29-34"
      },
      {
        "symbol": "AssetDrawer/StudioScreen",
        "relationship": "asset revision and edit surfaces",
        "relevance": "apps/web/src/components/vault/AssetDrawer.tsx:182-283; apps/web/src/components/studio/StudioScreen.tsx:1-73"
      },
      {
        "symbol": "CalendarScreen/ResultsScreen",
        "relationship": "publishing and measurement UI",
        "relevance": "apps/web/src/components/calendar/CalendarScreen.tsx:73-139; apps/web/src/components/results/ResultsScreen.tsx:50-145"
      },
      {
        "symbol": "OPEN-DESIGN narrow plan",
        "relationship": "technical asset sync seed; superseded product scope",
        "relevance": "docs/plans/2026-11-05-gitnexus-plan-open-design-lab-integration.md"
      }
    ],
    "execution_path": [
      "First sign-in -> client creation -> sources -> cited profile proposal -> creator applies -> client ready.",
      "Client project -> Brief conversation -> intent -> immediate one-off image OR campaign TaskGraph proposal.",
      "Campaign plan approval -> tasks/agents -> rendered assets -> EnmoLab/OD workspace -> versioned review/approval.",
      "Approved content -> publishing recommendation -> schedule decision and claim-time guards -> platform APIs -> Results/Analyst learning.",
      "OpenDesign full web workspace is reached through an ENMO-authenticated gateway; selected outputs sync to ENMO artifact/Asset records."
    ],
    "pdg_constraints": [],
    "architectural_patterns": [
      {
        "pattern": "Shared authenticated shell with top navigation",
        "example_location": "apps/web/src/components/shell/AppShell.tsx:22-73; apps/web/src/lib/nav.ts:55-143",
        "usage_guidance": "Add contextual right tools once; preserve existing auth/realtime/notification layout."
      },
      {
        "pattern": "Human plan gate",
        "example_location": "apps/api/src/routes/task-graphs.ts:7-33",
        "usage_guidance": "Enforce before campaign media at gateway and API, including OD direct/legacy paths."
      },
      {
        "pattern": "Asset lineage and approval hash",
        "example_location": "apps/api/src/orchestrator/vault-takes.ts:267-370; apps/api/src/orchestrator/approval-round.ts:68-97",
        "usage_guidance": "OD output is staged and imported through existing promotion, never direct current/approval writes."
      },
      {
        "pattern": "Client proposal then human apply",
        "example_location": "apps/api/src/services/brand-kit.ts:28-34; apps/api/src/services/client-skill.ts:18-24",
        "usage_guidance": "Extend to selected uploads with field-level citations and scoped creator approval."
      },
      {
        "pattern": "Durable background jobs and realtime",
        "example_location": "apps/api/src/jobs/queues.ts:39; apps/api/src/jobs/registry.ts:47",
        "usage_guidance": "Deduplicate quick image and OD runs; reconnect to persisted events."
      }
    ],
    "screen_contract": {
      "entry_and_creation": [
        "login",
        "onboarding",
        "sources",
        "profile_review",
        "home",
        "clients",
        "client",
        "brief",
        "image_chat",
        "image_edit",
        "campaign",
        "plan"
      ],
      "production_and_review": [
        "agents",
        "agent_live",
        "lab",
        "campaign_lab",
        "video_review",
        "studio",
        "approvals",
        "publish_plan",
        "calendar"
      ],
      "measure_and_manage": [
        "results",
        "learning",
        "command",
        "brainstorm",
        "logo",
        "team",
        "developer",
        "admin"
      ]
    },
    "files_to_modify": [
      {
        "file": "apps/web/src/components/shell/AppShell.tsx",
        "symbols": [
          "AppShell"
        ],
        "intended_change": "Shared horizontal main tabs, right contextual tool rail, onboarding route gate."
      },
      {
        "file": "apps/web/src/lib/nav.ts",
        "symbols": [
          "NAV_ITEMS"
        ],
        "intended_change": "New Home/Brief/EnmoLab/Calendar/Results/Clients/More routes and compatibility."
      },
      {
        "file": "apps/web/src/components/auth/LoginScreen.tsx",
        "symbols": [
          "LoginScreen"
        ],
        "intended_change": "Per-user first-sign-in routing."
      },
      {
        "file": "apps/web/src/components/clients/CreateClientDialog.tsx",
        "symbols": [
          "CreateClientDialog"
        ],
        "intended_change": "Name-first client setup and continuation to source/profile review."
      },
      {
        "file": "apps/web/src/components/chat/NewBriefForm.tsx",
        "symbols": [
          "NewBriefForm"
        ],
        "intended_change": "Intent-based quick image/campaign dispatch."
      },
      {
        "file": "apps/web/src/components/chat/BriefScreen.tsx",
        "symbols": [
          "BriefScreen"
        ],
        "intended_change": "Client conversation list and current state."
      },
      {
        "file": "apps/web/src/components/chat/CampaignThread.tsx",
        "symbols": [
          "CampaignThread"
        ],
        "intended_change": "Plan/results first, historical messages secondary."
      },
      {
        "file": "apps/web/src/components/lab/LabScreen.tsx",
        "symbols": [
          "LabScreen"
        ],
        "intended_change": "Full OD workspace entry and unified artifacts."
      },
      {
        "file": "apps/web/src/components/vault/AssetDrawer.tsx",
        "symbols": [
          "AssetDrawer"
        ],
        "intended_change": "OD edit/sync action and exact version state."
      },
      {
        "file": "apps/web/src/components/calendar/CalendarScreen.tsx",
        "symbols": [
          "CalendarScreen"
        ],
        "intended_change": "Planned/scheduled/published and recommendation approval."
      },
      {
        "file": "apps/web/src/components/results/ResultsScreen.tsx",
        "symbols": [
          "ResultsScreen"
        ],
        "intended_change": "Source/sync/confidence UI and learning action."
      },
      {
        "file": "packages/db/prisma/schema.prisma",
        "symbols": [
          "User",
          "Client",
          "Campaign",
          "ChatThread",
          "ChatMessage",
          "Asset"
        ],
        "intended_change": "Per-user onboarding, creator-scoped setup, general client threads, quick requests, profile proposal, OD workspace/run/artifact mappings and publishing recommendations."
      },
      {
        "file": "packages/shared/src/rbac.ts",
        "symbols": [
          "CAPABILITIES"
        ],
        "intended_change": "Narrow clients.create for all roles; creator-only setup without broad clients.write."
      },
      {
        "file": "apps/api/src/routes/clients.ts",
        "symbols": [
          "clientsRoutes"
        ],
        "intended_change": "Narrow client-create authorization and profile setup endpoints."
      },
      {
        "file": "apps/api/src/services/campaigns.ts",
        "symbols": [
          "createCampaignFromMessage",
          "postUserMessage"
        ],
        "intended_change": "Preserve campaign flow while dispatching generic client conversations separately."
      },
      {
        "file": "apps/api/src/routes/task-graphs.ts",
        "symbols": [
          "taskGraphsRoutes"
        ],
        "intended_change": "Keep plan approval gate and expose structured executable plan status."
      },
      {
        "file": "apps/api/src/services/assets.ts",
        "symbols": [
          "regenerateAsset"
        ],
        "intended_change": "Support safe OD output adoption/quick image lineage without bypassing existing guards."
      },
      {
        "file": "apps/api/src/orchestrator/vault-takes.ts",
        "symbols": [
          "promoteVaultTake"
        ],
        "intended_change": "Reuse promotion/approval behavior for adopted OD versions; change only if source-proven need."
      },
      {
        "file": "apps/api/src/routes/index.ts",
        "symbols": [
          "V1_ROUTES"
        ],
        "intended_change": "Register new scoped conversation/profile/OD/publishing routes."
      },
      {
        "file": "apps/api/src/jobs/queues.ts",
        "symbols": [
          "JOB"
        ],
        "intended_change": "Durable quick-image, profile extraction, OD sync jobs."
      },
      {
        "file": "apps/api/src/jobs/registry.ts",
        "symbols": [
          "processors"
        ],
        "intended_change": "Register new processors."
      },
      {
        "file": "apps/api/src/integrations/open-design-gateway.ts",
        "symbols": [],
        "intended_change": "New authenticated OD web/API gateway with project/action policy."
      },
      {
        "file": "apps/api/src/services/design-artifacts.ts",
        "symbols": [],
        "intended_change": "New OD artifact registry and ENMO import/adoption service."
      }
    ],
    "tests": [
      {
        "file": "apps/api/test/integration/auth.test.ts",
        "scenarios": [
          "new signed-in user -> welcome prompt and safe return path; existing user unaffected"
        ]
      },
      {
        "file": "apps/api/test/integration/clients.test.ts",
        "scenarios": [
          "Editor creates client and finishes own setup; Editor cannot broadly edit other client"
        ]
      },
      {
        "file": "apps/api/test/integration/client-profile.test.ts",
        "scenarios": [
          "selected source -> cited field proposal -> human edit/apply; unsupported source labeled"
        ]
      },
      {
        "file": "apps/api/test/integration/threads.test.ts",
        "scenarios": [
          "legacy campaign thread and new quick thread coexist; client-scoped list and message dispatch"
        ]
      },
      {
        "file": "apps/api/test/integration/campaigns.test.ts",
        "scenarios": [
          "campaign asks for five videos -> no campaign media before plan approval"
        ]
      },
      {
        "file": "apps/api/test/integration/assets.test.ts",
        "scenarios": [
          "OD result -> staged draft -> one current Asset version and reopened approval; stale/published refusal"
        ]
      },
      {
        "file": "apps/api/test/integration/publish-jobs.test.ts",
        "scenarios": [
          "schedule approval plus content/client/account gates; revoked approval holds job"
        ]
      },
      {
        "file": "apps/api/test/integration/results.test.ts",
        "scenarios": [
          "provider source/sync time; synthetic metrics labeled"
        ]
      },
      {
        "file": "apps/web/e2e/phase2.spec.ts",
        "scenarios": [
          "first sign-in to ready client; Brief quick image and campaign plan"
        ]
      },
      {
        "file": "apps/web/e2e/phase4.spec.ts",
        "scenarios": [
          "five video outputs, revisions, approvals, OD workspace, schedule and Results"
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
      "OD web app has single-tenant token and no supported embed SDK; full workspace requires gateway and possibly bounded fork.",
      "OD full UI could bypass ENMO campaign spend gate unless every media/run path is checked.",
      "Generalizing Campaign-bound ChatThread requires migration/backfill and route compatibility.",
      "Current ENMO Asset URLs are public; approved-only download policy needs protected delivery.",
      "Provider/model, real video export, analytics and OD runtime may not be configured; distinguish demo from live."
    ],
    "assumptions": [
      "Internal ENMO team workspace remains first release; external client accounts deferred.",
      "Every signed-in team member can create a client; creator setup is scoped, broader edits retain Manager/Admin permission.",
      "The 29-screen gallery is approved visual reference, with illustrative copy/media/metrics.",
      "OD v0.27.0 full web workspace can be embedded through gateway or a maintained embedded-mode fork; prove in Milestone 0."
    ],
    "open_questions": [
      "Exact OD iframe/subpath/embed support at pinned release and required fork changes.",
      "Provider/plugin execution policy and budget for the full OD workspace.",
      "Security-enforced approved-only download vs UI-only timing.",
      "Production platform/provider account readiness."
    ],
    "avoid": [
      "Do not execute the earlier one-asset OpenDesign plan as the whole project.",
      "Do not expose OD token or allow direct daemon access around ENMO gateway.",
      "Do not give Editor broad clients.write to satisfy create-client requirement.",
      "Do not generate campaign media before TaskGraph approval through any ENMO or OD path.",
      "Do not fabricate agent activity, video completion or performance data.",
      "Do not combine all milestones into one unrecoverable PR; preserve legacy links and work in isolated worktree."
    ]
  }
}
```

## 12. Assumptions and Open Questions

- [confirmed preference] **Every signed-in team member may create a client**. The new narrow capability and creator-scoped setup must not grant Editors broad write access to other clients. The first release remains an internal ENMO team workspace; external client accounts and per-client user membership need a separate security/data model.
- [confirmed preference] The target is the **full OpenDesign workspace inside ENMO** with ENMO approval and asset sync, not only a private creative API. Its exact embed mechanism is an engineering gate, not a product-scope reduction.
- [assumed] The 29-screen gallery is the accepted visual reference. Exact copy, dates and metrics in it are examples, not real app state.
- [open] Does OpenDesign `v0.27.0` support full safe iframe/subpath embedding under an authenticated ENMO gateway without a fork? Milestone 0 must prove or reject it. A fork may be unavoidable.
- [open] Which OpenDesign plugins/models can execute in the internal workspace, under what ENMO budget and source-sharing policy? Catalog access and execution authority are separate.
- [open] Is “download after approval” a strict access rule? Current public asset URLs require private delivery to enforce it. Decide before Production.
- [open] Which real platform accounts, image/video providers and OD agent runtime will be configured for Production? Local dry-run and synthetic data prove workflow only.
- **Deferred beyond this master plan:** a public client portal, ad-account write automation, replacing ENMO's Publisher/Analyst engines with OD, or claiming live performance from placeholders.

## 13. Definition of Done

1. Every one of the 29 approved concept screens is reachable or intentionally merged into an equivalent canonical screen with the same task; navigation is horizontal, contextual tools are on the right, and desktop/phone/Arabic/accessibility checks pass.
2. Every signed-in team role can create a named client; the creator can add supported sources, review cited profile proposals and enter a ready project. Existing clients and role protections migrate without broken access.
3. Each client has separate Brief conversations. A one-off image starts immediately and appears in EnmoLab; a campaign asking for five videos has no campaign media before plan approval, then five individually watchable outputs with in-place revisions and exact-version approval.
4. The **entire pinned OpenDesign web workspace** operates inside EnmoLab under ENMO authentication, with project/client scope, brand snapshot, functioning workspace features, real run progress and a tested artifact sync. ENMO sees no duplicate project identity and keeps final approval/publishing control.
5. Approved content can be downloaded through the decided access policy; publishing recommendations require explicit review and existing safety checks; real API metrics and Analyst suggestions show source and time. Dry-run/synthetic states are labeled.
6. Focused tests, isolated end-to-end flows, desktop/mobile visual QA, build/typecheck and a rollback drill pass. No Production claim until the OD deployment, provider accounts, data handling and live publishing path have their own acceptance evidence.
