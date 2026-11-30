import { LOCAL_FILES_PATH } from "../config";
import type { ApiApp, RouteModule } from "../types";
import { agentRunsRoutes } from "./agent-runs";
import { agentTasksRoutes } from "./agent-tasks";
import { approvalsRoutes } from "./approvals";
import { assetsRoutes } from "./assets";
import { authRoutes } from "./auth";
import { budgetRoutes } from "./budget";
import { calendarRoutes } from "./calendar";
import { campaignsRoutes } from "./campaigns";
import { capabilitiesRoutes } from "./capabilities";
import { clientsRoutes } from "./clients";
import { designRoutes } from "./design";
import { dashboardRoutes } from "./dashboard";
import { e2eHooksRoutes } from "./e2e-hooks";
import { eventsRoutes } from "./events";
import { filesRoutes } from "./files";
import { healthRoutes } from "./health";
import { invitesRoutes } from "./invites";
import { oauthMetaRoutes } from "./oauth-meta";
import { oauthTikTokRoutes } from "./oauth-tiktok";
import { musicBedsRoutes } from "./music-beds";
import { postsRoutes } from "./posts";
import { publishJobsRoutes } from "./publish-jobs";
import { scheduleProposalsRoutes } from "./schedule-proposals";
import { socialAccountsRoutes } from "./social-accounts";
import { taskGraphsRoutes } from "./task-graphs";
import { threadsRoutes } from "./threads";
import { conversationsRoutes } from "./conversations";
import { uploadsRoutes } from "./uploads";
import { clipsRoutes } from "./clips";
import { brainstormRoutes } from "./brainstorm";
import { clientProfileRoutes } from "./client-profile";
import { clientOnboardingRoutes } from "./client-onboarding";
import { clientReviewsRoutes } from "./client-reviews";
import { publicReviewRoutes } from "./public-review";
import { resultsRoutes } from "./results";
import { reportsRoutes } from "./reports";
import { publicReportRoutes } from "./public-report";
import { contractsRoutes } from "./contracts";
import { publicContractRoutes } from "./public-contract";
import { mediaPlansRoutes } from "./media-plans";
import { providerUsageRoutes } from "./provider-usage";
import { integrationsRoutes } from "./integrations";
import { clientConnectionsRoutes } from "./client-connections";
import { shareLinksRoutes } from "./share-links";
import { usersRoutes } from "./users";
import { logoRoutes } from "./logos";
import { teamRoutes } from "./team";
import { teamTaskRoutes } from "./team-tasks";
import { projectRoutes } from "./projects";
import { systemRoutes } from "./system";

/** Every /v1 module. Each gets its own encapsulated scope, so hooks never leak between them. */
export const V1_ROUTES: readonly RouteModule[] = [
  healthRoutes,
  authRoutes,
  usersRoutes,
  invitesRoutes,
  clientsRoutes,
  designRoutes,
  socialAccountsRoutes,
  capabilitiesRoutes,
  // Phase 2
  campaignsRoutes,
  threadsRoutes,
  conversationsRoutes,
  taskGraphsRoutes,
  agentTasksRoutes,
  postsRoutes,
  musicBedsRoutes,
  approvalsRoutes,
  budgetRoutes,
  eventsRoutes,
  // Phase 3
  assetsRoutes,
  // Phase 4
  calendarRoutes,
  publishJobsRoutes,
  // The publishing plan: suggested times approved before they are scheduled (milestone 7).
  scheduleProposalsRoutes,
  oauthMetaRoutes,
  // Phase 5
  oauthTikTokRoutes,
  // Phase 6
  dashboardRoutes,
  // The live activity drawer
  agentRunsRoutes,
  // UI revision, Phase 2 (docs/PHASE_2_PLAN.md)
  shareLinksRoutes,
  uploadsRoutes,
  clipsRoutes,
  brainstormRoutes,
  clientProfileRoutes,
  clientOnboardingRoutes,
  clientReviewsRoutes,
  publicReviewRoutes,
  resultsRoutes,
  reportsRoutes,
  publicReportRoutes,
  contractsRoutes,
  publicContractRoutes,
  mediaPlansRoutes,
  providerUsageRoutes,
  integrationsRoutes,
  clientConnectionsRoutes,
  // The Team tab: the agent map and teaching the team (docs/ROADMAP_2026-10.md, items 5 and 6)
  teamRoutes,
  // Logo ideas: concept marks for a business, which may not be a client yet.
  logoRoutes,
  teamTaskRoutes,
  projectRoutes,
  // The health list and the server's own state (Fixer phase 0)
  systemRoutes,
  // Browser-test hooks: registers nothing unless ENMO_E2E=1 outside production.
  e2eHooksRoutes,
];

export async function registerRoutes(app: ApiApp): Promise<void> {
  // Unversioned probes for Render's health check and the Cloudflare keep-alive cron.
  await app.register(async (scope) => {
    await healthRoutes(scope);
  });

  // Local asset files, unversioned: their URLs are stored on Asset rows. R2 serves its own, except
  // the files stored on this disk before a move to R2, which SERVE_LOCAL_FILES keeps at their URLs.
  if (app.deps.config.STORAGE_DRIVER === "local" || app.deps.config.SERVE_LOCAL_FILES) {
    await app.register(
      async (scope) => {
        await filesRoutes(scope);
      },
      { prefix: LOCAL_FILES_PATH },
    );
  }

  await app.register(
    async (v1) => {
      for (const routes of V1_ROUTES) {
        await v1.register(async (scope) => {
          await routes(scope);
        });
      }
    },
    { prefix: "/v1" },
  );
}
