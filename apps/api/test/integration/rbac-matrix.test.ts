import { ROLE_CAPABILITIES, defaultApprovalChain, type Role } from "@enmo/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RouteAccess } from "../../src/plugins/rbac";
import { browserHeaders, buildTestApp, type TestApp } from "../helpers/app";
import { sessionCookieFor } from "../helpers/auth";
import { createUser, type TestUser } from "../helpers/factories";
import { testCopy } from "../helpers/route-fixtures";

/*
 * The RBAC matrix (DESIGN §E) against every route: Phase 1's auth, users, audit, invites, clients,
 * social accounts, capabilities and health, Phase 2's campaigns, threads, plans, tasks, posts,
 * approvals, budget and the SSE stream, Phase 3's vault and local files, Phase 4's calendar,
 * publish jobs and Meta OAuth, Phase 5's TikTok OAuth, and Phase 6's dashboard and on-demand
 * Analyst.
 *
 * 1. Statically: the access rule each route declares (recorded by plugins/rbac.ts) must equal the
 *    table below, and every registered route must appear in it. A new route has to be added here.
 * 2. Behaviourally: for each route, no session → 401; each role → 403 exactly when
 *    ROLE_CAPABILITIES (the shared matrix) lacks the route's capability, otherwise the request gets
 *    past the guard. Requests carry valid bodies and point at missing ids, so an allowed call ends
 *    in 2xx/400/404 without side effects that matter, and a 403 can only come from the guard.
 * 3. Guards decide before validation: the same 401/403 answers come back when the query and body
 *    are invalid, so an unprivileged caller never sees a route's schema in a 400.
 */

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

interface Fixture {
  /** An active account with a known password, for the public login route. */
  loginUser: TestUser;
}

interface RouteCase {
  method: Method;
  /** The route pattern as registered. */
  route: string;
  access: RouteAccess;
  /** Concrete URL to call; defaults to `route`. */
  url?: string;
  payload?: (fixture: Fixture) => object;
}

const MISSING = "matrix-missing-id";

const ROUTES: readonly RouteCase[] = [
  // ── health (unversioned probes and their /v1 twins) ──
  { method: "GET", route: "/healthz", access: "public" },
  { method: "GET", route: "/readyz", access: "public" },
  { method: "GET", route: "/v1/healthz", access: "public" },
  { method: "GET", route: "/v1/readyz", access: "public" },

  // ── auth ──
  {
    method: "POST",
    route: "/v1/auth/login",
    access: "public",
    payload: ({ loginUser }) => ({ email: loginUser.email, password: loginUser.password }),
  },
  { method: "POST", route: "/v1/auth/logout", access: "public" },
  { method: "GET", route: "/v1/auth/me", access: "session" },
  { method: "POST", route: "/v1/auth/welcomed", access: "session" },
  {
    method: "PUT",
    route: "/v1/auth/language",
    access: "session",
    payload: () => ({ language: "ar" }),
  },
  {
    method: "POST",
    route: "/v1/auth/password",
    access: "session",
    payload: () => ({
      currentPassword: "not-the-current-password",
      newPassword: "a-different-passphrase",
    }),
  },
  // A wrong password: refused before anything is erased.
  {
    method: "POST",
    route: "/v1/auth/delete-account",
    access: "session",
    payload: () => ({ password: "not-the-current-password" }),
  },

  {
    method: "POST",
    route: "/v1/auth/password/forgot",
    access: "public",
    payload: () => ({ email: "matrix-forgot@enmo.test" }),
  },
  {
    method: "POST",
    route: "/v1/auth/password/reset/preview",
    access: "public",
    payload: () => ({ token: MISSING }),
  },
  {
    method: "POST",
    route: "/v1/auth/password/reset",
    access: "public",
    payload: () => ({ token: MISSING, password: "a-long-enough-passphrase" }),
  },

  // ── users and audit ──
  { method: "GET", route: "/v1/users", access: "users.manage" },
  // Read-only team directory for approval-chain editors (names and roles, no emails).
  { method: "GET", route: "/v1/users/directory", access: "clients.read" },
  {
    method: "PATCH",
    route: "/v1/users/:id",
    access: "users.manage",
    url: `/v1/users/${MISSING}`,
    payload: () => ({ role: "EDITOR" }),
  },
  // Anyone on the team may set their own number; the service lets only admins set someone else's.
  {
    method: "PUT",
    route: "/v1/users/:id/clients",
    access: "users.manage",
    url: `/v1/users/${MISSING}/clients`,
    payload: () => ({ clientAccess: "ALL" }),
  },
  {
    method: "PUT",
    route: "/v1/users/:id/whatsapp",
    access: "teamTasks.read",
    url: `/v1/users/${MISSING}/whatsapp`,
    payload: () => ({ phone: "" }),
  },
  { method: "GET", route: "/v1/users/password-resets", access: "users.manage" },
  {
    method: "POST",
    route: "/v1/users/:id/password-reset",
    access: "users.manage",
    url: `/v1/users/${MISSING}/password-reset`,
    payload: () => ({ currentPassword: "not-the-current-password" }),
  },
  {
    method: "DELETE",
    route: "/v1/users/:id/password-reset",
    access: "users.manage",
    url: `/v1/users/${MISSING}/password-reset`,
  },
  { method: "GET", route: "/v1/audit", access: "audit.read" },

  // ── invites ──
  {
    method: "POST",
    route: "/v1/invites",
    access: "invites.manage",
    payload: () => ({ email: "matrix-invitee@enmo.test", role: "EDITOR" }),
  },
  { method: "GET", route: "/v1/invites", access: "invites.manage" },
  {
    method: "DELETE",
    route: "/v1/invites/:id",
    access: "invites.manage",
    url: `/v1/invites/${MISSING}`,
  },
  {
    method: "GET",
    route: "/v1/invites/:token",
    access: "public",
    url: `/v1/invites/${MISSING}`,
  },
  {
    method: "POST",
    route: "/v1/invites/:token/accept",
    access: "public",
    url: `/v1/invites/${MISSING}/accept`,
    payload: () => ({ name: "Matrix Person", password: "a-long-enough-passphrase" }),
  },

  // ── clients ──
  { method: "GET", route: "/v1/clients", access: "clients.read" },
  {
    method: "GET",
    route: "/v1/clients/:id",
    access: "clients.read",
    url: `/v1/clients/${MISSING}`,
  },
  {
    method: "POST",
    route: "/v1/clients",
    access: "clients.create",
    payload: () => ({ name: "Matrix Co" }),
  },
  {
    method: "PUT",
    route: "/v1/clients/:id/setup/website",
    access: "clientProfile.setup",
    url: `/v1/clients/${MISSING}/setup/website`,
    payload: () => ({ website: "https://matrix.example" }),
  },
  {
    method: "POST",
    route: "/v1/clients/:id/setup/complete",
    access: "clientProfile.setup",
    url: `/v1/clients/${MISSING}/setup/complete`,
  },
  {
    method: "PATCH",
    route: "/v1/clients/:id",
    access: "clients.write",
    url: `/v1/clients/${MISSING}`,
    payload: () => ({ brandVoice: "Calm and precise." }),
  },
  {
    method: "PUT",
    route: "/v1/clients/:id/approval-chain",
    access: "clients.write",
    url: `/v1/clients/${MISSING}/approval-chain`,
    payload: () => defaultApprovalChain(),
  },
  {
    method: "POST",
    route: "/v1/clients/:id/archive",
    access: "clients.archive",
    url: `/v1/clients/${MISSING}/archive`,
  },

  // ── social accounts ──
  {
    method: "GET",
    route: "/v1/clients/:id/social-accounts",
    access: "clients.read",
    url: `/v1/clients/${MISSING}/social-accounts`,
  },
  {
    method: "POST",
    route: "/v1/clients/:id/social-accounts",
    access: "socialAccounts.manage",
    url: `/v1/clients/${MISSING}/social-accounts`,
    payload: () => ({
      platform: "INSTAGRAM",
      externalId: "17841400000000000",
      handle: "matrix.co",
      accessToken: "matrix-access-token",
    }),
  },
  {
    method: "DELETE",
    route: "/v1/social-accounts/:id",
    access: "socialAccounts.manage",
    url: `/v1/social-accounts/${MISSING}`,
  },
  {
    method: "POST",
    route: "/v1/social-accounts/:id/primary",
    access: "socialAccounts.manage",
    url: `/v1/social-accounts/${MISSING}/primary`,
  },
  {
    method: "POST",
    route: "/v1/social-accounts/:id/check",
    access: "socialAccounts.manage",
    url: `/v1/social-accounts/${MISSING}/check`,
  },

  // ── system ──
  { method: "GET", route: "/v1/capabilities", access: "session" },
  { method: "GET", route: "/v1/budget", access: "budget.read" },

  // ── campaigns and chat (Phase 2) ──
  { method: "GET", route: "/v1/campaigns", access: "campaigns.read" },
  {
    method: "POST",
    route: "/v1/campaigns",
    access: "campaigns.create",
    // An unknown client: allowed callers get 404 and nothing is created or queued.
    payload: () => ({ clientId: MISSING, message: "Matrix brief, 3 posts" }),
  },
  {
    method: "GET",
    route: "/v1/campaigns/:id",
    access: "campaigns.read",
    url: `/v1/campaigns/${MISSING}`,
  },
  {
    method: "POST",
    route: "/v1/campaigns/:id/archive",
    access: "campaigns.archive",
    url: `/v1/campaigns/${MISSING}/archive`,
  },
  {
    method: "GET",
    route: "/v1/threads/:id/messages",
    access: "campaigns.read",
    url: `/v1/threads/${MISSING}/messages`,
  },
  {
    method: "POST",
    route: "/v1/threads/:id/messages",
    access: "chat.post",
    url: `/v1/threads/${MISSING}/messages`,
    payload: () => ({ content: "Instagram only, please." }),
  },
  {
    method: "POST",
    route: "/v1/threads/:id/intent",
    access: "chat.post",
    url: `/v1/threads/${MISSING}/intent`,
    payload: () => ({ messageId: MISSING, intent: "image" }),
  },

  // ── the Design workspace (full experience, milestone 5) ──
  // Refused by the service (409: not set up on the test server) once past the guard.
  {
    method: "POST",
    route: "/v1/clients/:id/design/session",
    access: "design.use",
    url: `/v1/clients/${MISSING}/design/session`,
  },

  // ── designs brought back into EnmoLab (full experience, milestone 6) ──
  {
    method: "GET",
    route: "/v1/clients/:id/design/files",
    access: "design.use",
    url: `/v1/clients/${MISSING}/design/files`,
  },
  {
    method: "GET",
    route: "/v1/clients/:id/design/artifacts",
    access: "design.use",
    url: `/v1/clients/${MISSING}/design/artifacts`,
  },
  {
    method: "POST",
    route: "/v1/clients/:id/design/artifacts",
    access: "design.use",
    url: `/v1/clients/${MISSING}/design/artifacts`,
    payload: () => ({ path: "poster.png" }),
  },
  {
    method: "GET",
    route: "/v1/design/artifacts/:id/file",
    access: "design.use",
    url: `/v1/design/artifacts/${MISSING}/file`,
  },
  {
    method: "POST",
    route: "/v1/design/artifacts/:id/apply",
    access: "design.use",
    url: `/v1/design/artifacts/${MISSING}/apply`,
    payload: () => ({ as: "new" }),
  },
  {
    method: "POST",
    route: "/v1/design/artifacts/:id/discard",
    access: "design.use",
    url: `/v1/design/artifacts/${MISSING}/discard`,
  },

  // ── a campaign's record (full experience, milestone 4) ──
  {
    method: "GET",
    route: "/v1/campaigns/:id/results",
    access: "campaigns.read",
    url: `/v1/campaigns/${MISSING}/results`,
  },
  {
    method: "GET",
    route: "/v1/campaigns/:id/activity",
    access: "campaigns.read",
    url: `/v1/campaigns/${MISSING}/activity`,
  },

  // ── a client's conversations (full experience, milestone 3) ──
  {
    method: "GET",
    route: "/v1/conversations",
    access: "campaigns.read",
    url: `/v1/conversations?clientId=${MISSING}`,
  },
  {
    method: "GET",
    route: "/v1/conversations/:id",
    access: "campaigns.read",
    url: `/v1/conversations/${MISSING}`,
  },
  // An empty body is refused by validation (400) once past the guard: nothing is started.
  { method: "POST", route: "/v1/conversations", access: "campaigns.create" },
  {
    method: "POST",
    route: "/v1/conversations/improve",
    access: "campaigns.create",
    payload: () => ({ clientId: MISSING, text: "a reel for the new branch" }),
  },

  // ── plans and tasks (Phase 2) ──
  {
    method: "GET",
    route: "/v1/task-graphs/:id",
    access: "campaigns.read",
    url: `/v1/task-graphs/${MISSING}`,
  },
  {
    method: "POST",
    route: "/v1/task-graphs/:id/approve",
    access: "plan.approve",
    url: `/v1/task-graphs/${MISSING}/approve`,
  },
  {
    method: "POST",
    route: "/v1/task-graphs/:id/request-changes",
    access: "plan.requestChanges",
    url: `/v1/task-graphs/${MISSING}/request-changes`,
    payload: () => ({ feedback: "Fewer statics, more reels." }),
  },
  {
    method: "GET",
    route: "/v1/campaigns/:id/tasks",
    access: "campaigns.read",
    url: `/v1/campaigns/${MISSING}/tasks`,
  },
  {
    method: "POST",
    route: "/v1/agent-tasks/:id/resolve",
    access: "tasks.resolveEscalation",
    url: `/v1/agent-tasks/${MISSING}/resolve`,
    payload: () => ({ action: "retry" }),
  },

  // ── the live activity drawer ──
  {
    method: "GET",
    route: "/v1/campaigns/:id/agent-runs",
    access: "campaigns.read",
    url: `/v1/campaigns/${MISSING}/agent-runs`,
  },
  {
    method: "GET",
    route: "/v1/agent-runs/:id",
    access: "campaigns.read",
    url: `/v1/agent-runs/${MISSING}`,
  },
  {
    method: "GET",
    route: "/v1/campaigns/:id/agent-streams",
    access: "campaigns.read",
    url: `/v1/campaigns/${MISSING}/agent-streams`,
  },

  // ── posts and approvals (Phase 2) ──
  { method: "GET", route: "/v1/posts", access: "posts.read" },
  { method: "GET", route: "/v1/posts/:id", access: "posts.read", url: `/v1/posts/${MISSING}` },
  {
    method: "PATCH",
    route: "/v1/posts/:id/copy",
    access: "posts.editCopy",
    url: `/v1/posts/${MISSING}/copy`,
    payload: () => ({ copy: testCopy() }),
  },
  {
    method: "PUT",
    route: "/v1/posts/:id/cut",
    access: "posts.editCopy",
    url: `/v1/posts/${MISSING}/cut`,
    payload: () => ({ copy: testCopy(), design: null, frames: null, order: null, note: "" }),
  },
  {
    method: "POST",
    route: "/v1/posts/:id/cut/restore",
    access: "posts.editCopy",
    url: `/v1/posts/${MISSING}/cut/restore`,
    payload: () => ({ versionId: MISSING }),
  },
  // The Studio's preview of a music bed (ENMO's own files, no client data).
  { method: "GET", route: "/v1/music-beds/:bed", access: "public", url: "/v1/music-beds/pulse" },
  { method: "GET", route: "/v1/approvals", access: "posts.read" },
  {
    method: "POST",
    route: "/v1/approvals/:id/decision",
    access: "approvals.decide",
    url: `/v1/approvals/${MISSING}/decision`,
    payload: () => ({ decision: "APPROVE" }),
  },
  {
    method: "POST",
    route: "/v1/approvals/approve-all",
    access: "approvals.approveAll",
    // Unknown ids are reported as skipped: a 200 that changes nothing.
    payload: () => ({ requestIds: [MISSING] }),
  },

  // ── realtime (Phase 2) ──
  // An unknown thread answers 404 before the stream opens, so allowed calls return.
  { method: "GET", route: "/v1/events", access: "session", url: `/v1/events?threadId=${MISSING}` },

  // ── vault and files (Phase 3) ──
  { method: "GET", route: "/v1/assets", access: "assets.read" },
  {
    method: "GET",
    route: "/v1/assets/:id",
    access: "assets.read",
    url: `/v1/assets/${MISSING}`,
  },
  {
    method: "POST",
    route: "/v1/assets/:id/regenerate",
    access: "assets.regenerate",
    url: `/v1/assets/${MISSING}/regenerate`,
    payload: () => ({ instruction: null }),
  },
  // Public like the R2 bucket that replaces it in production; a missing key answers 404.
  {
    method: "GET",
    route: "/files/*",
    access: "public",
    url: "/files/clients/x/assets/missing.png",
  },

  // ── calendar, publish jobs and Meta OAuth (Phase 4) ──
  {
    method: "GET",
    route: "/v1/calendar",
    access: "calendar.read",
    url: `/v1/calendar?from=2026-10-01&to=2026-10-31&clientId=${MISSING}`,
  },
  {
    method: "POST",
    route: "/v1/publish-jobs",
    access: "publish.reschedule",
    payload: () => ({ postId: MISSING, platform: "INSTAGRAM", date: "2027-03-02" }),
  },
  {
    method: "PATCH",
    route: "/v1/publish-jobs/:id",
    access: "publish.reschedule",
    url: `/v1/publish-jobs/${MISSING}`,
    payload: () => ({ date: "2026-10-02" }),
  },
  {
    method: "POST",
    route: "/v1/publish-jobs/:id/retry",
    access: "publish.retry",
    url: `/v1/publish-jobs/${MISSING}/retry`,
  },
  {
    method: "POST",
    route: "/v1/publish-jobs/:id/cancel",
    access: "publish.cancel",
    url: `/v1/publish-jobs/${MISSING}/cancel`,
  },

  // ── the publishing plan (full experience, milestone 7) ──
  {
    method: "GET",
    route: "/v1/schedule-proposals",
    access: "calendar.read",
    url: `/v1/schedule-proposals?clientId=${MISSING}`,
  },
  {
    method: "POST",
    route: "/v1/schedule-proposals/approve",
    access: "publish.reschedule",
    url: "/v1/schedule-proposals/approve",
    payload: () => ({ ids: [MISSING] }),
  },
  {
    method: "POST",
    route: "/v1/schedule-proposals/:id/change",
    access: "publish.reschedule",
    url: `/v1/schedule-proposals/${MISSING}/change`,
    payload: () => ({ date: "2030-01-01", time: "18:00" }),
  },
  {
    method: "GET",
    route: "/v1/oauth/meta/start",
    access: "socialAccounts.manage",
    url: `/v1/oauth/meta/start?clientId=${MISSING}`,
  },
  // Meta redirects the browser here; without a valid state it redirects back with an error.
  { method: "GET", route: "/v1/oauth/meta/callback", access: "public" },
  {
    method: "GET",
    route: "/v1/oauth/meta/selections/:id",
    access: "socialAccounts.manage",
    url: "/v1/oauth/meta/selections/matrix-missing-selection-id",
  },
  {
    method: "POST",
    route: "/v1/oauth/meta/selections/:id",
    access: "socialAccounts.manage",
    url: "/v1/oauth/meta/selections/matrix-missing-selection-id",
    payload: () => ({ keys: ["FACEBOOK:1"] }),
  },
  {
    method: "GET",
    route: "/v1/oauth/tiktok/start",
    access: "socialAccounts.manage",
    url: `/v1/oauth/tiktok/start?clientId=${MISSING}`,
  },
  // TikTok redirects the browser here; without a valid state it redirects back with an error.
  { method: "GET", route: "/v1/oauth/tiktok/callback", access: "public" },

  // ── dashboard and the weekly Analyst (Phase 6) ──
  { method: "GET", route: "/v1/dashboard/pipeline", access: "dashboard.read" },
  { method: "GET", route: "/v1/dashboard/alerts", access: "dashboard.read" },
  { method: "GET", route: "/v1/dashboard/learnings", access: "dashboard.read" },
  { method: "GET", route: "/v1/dashboard/growth", access: "dashboard.read" },
  {
    method: "POST",
    route: "/v1/clients/:id/analyze",
    access: "analyst.run",
    url: `/v1/clients/${MISSING}/analyze`,
    payload: () => ({}),
  },

  // ── Phase 2 (docs/PHASE_2_PLAN.md): share links, the team's side. Each unit adds its own. ──
  {
    method: "POST",
    route: "/v1/share-links",
    access: "shareLinks.manage",
    payload: () => ({ kind: "APPROVAL", campaignId: MISSING, label: "Ahmad at Bayt" }),
  },
  { method: "GET", route: "/v1/share-links", access: "shareLinks.manage" },
  {
    method: "POST",
    route: "/v1/share-links/:id/revoke",
    access: "shareLinks.manage",
    url: `/v1/share-links/${MISSING}/revoke`,
  },

  // ── Phase 2, unit I: provider usage ──
  { method: "GET", route: "/v1/provider-usage", access: "budget.read" },

  // ── Phase 2, unit J: integrations hub ──
  { method: "GET", route: "/v1/integrations", access: "integrations.read" },
  {
    method: "GET",
    route: "/v1/clients/:id/connections",
    access: "clients.read",
    url: `/v1/clients/${MISSING}/connections`,
  },
  {
    method: "PUT",
    route: "/v1/clients/:id/connections",
    access: "clientProfile.write",
    url: `/v1/clients/${MISSING}/connections`,
    payload: () => ({ metaAdAccountId: "act_1234567890" }),
  },

  // ── The Team tab: the agent map and teaching the team (roadmap items 5 and 6) ──
  { method: "GET", route: "/v1/logos", access: "assets.read" },
  // An empty body is refused by validation (400) once past the guard: no run, no row.
  { method: "POST", route: "/v1/logos", access: "campaigns.create" },
  { method: "GET", route: "/v1/team/skills", access: "clients.read" },
  { method: "GET", route: "/v1/team/activity", access: "campaigns.read" },
  // An empty body is refused by validation (400) once past the guard: no run, no row.
  { method: "POST", route: "/v1/team/uploads", access: "clientProfile.write" },
  {
    method: "POST",
    route: "/v1/team/uploads/:id/apply",
    access: "clientProfile.write",
    url: `/v1/team/uploads/${MISSING}/apply`,
    payload: () => ({ choices: [] }),
  },
  {
    method: "POST",
    route: "/v1/team/uploads/:id/undo",
    access: "clientProfile.write",
    url: `/v1/team/uploads/${MISSING}/undo`,
  },

  // ── Phase 2, unit A: approval by link ──
  { method: "GET", route: "/v1/client-reviews", access: "clientReviews.handle" },
  {
    method: "POST",
    route: "/v1/client-reviews/:id/handle",
    access: "clientReviews.handle",
    url: `/v1/client-reviews/${MISSING}/handle`,
    payload: () => ({ action: "SET_ASIDE" }),
  },
  {
    method: "GET",
    route: "/v1/public/review/:token",
    access: "public",
    url: "/v1/public/review/matrix-missing-token",
  },
  {
    method: "POST",
    route: "/v1/public/review/:token/posts/:postId",
    access: "public",
    url: `/v1/public/review/matrix-missing-token/posts/${MISSING}`,
    payload: () => ({ decision: "APPROVED", reviewerName: "Matrix" }),
  },

  // ── Phase 2, unit B: uploads, voice notes and transcripts ──
  { method: "POST", route: "/v1/uploads/tus", access: "uploads.write" },
  {
    method: "PATCH",
    route: "/v1/uploads/tus/:id",
    access: "uploads.write",
    url: `/v1/uploads/tus/${MISSING}`,
  },
  {
    method: "DELETE",
    route: "/v1/uploads/tus/:id",
    access: "uploads.write",
    url: `/v1/uploads/tus/${MISSING}`,
  },
  { method: "GET", route: "/v1/uploads", access: "uploads.read" },
  {
    method: "GET",
    route: "/v1/uploads/:id",
    access: "uploads.read",
    url: `/v1/uploads/${MISSING}`,
  },
  {
    method: "GET",
    route: "/v1/uploads/:id/transcript",
    access: "uploads.read",
    url: `/v1/uploads/${MISSING}/transcript`,
  },
  {
    method: "GET",
    route: "/v1/uploads/:id/file",
    access: "uploads.read",
    url: `/v1/uploads/${MISSING}/file`,
  },
  {
    method: "PATCH",
    route: "/v1/uploads/:id",
    access: "uploads.write",
    url: `/v1/uploads/${MISSING}`,
    payload: () => ({ note: "the second take is the good one" }),
  },
  {
    method: "POST",
    route: "/v1/uploads/:id/archive",
    access: "uploads.write",
    url: `/v1/uploads/${MISSING}/archive`,
  },
  {
    method: "POST",
    route: "/v1/uploads/:id/transcribe",
    access: "uploads.write",
    url: `/v1/uploads/${MISSING}/transcribe`,
    payload: () => ({ language: "ar" }),
  },

  // ── Phase 2, unit G: clips cut from footage ──
  {
    method: "GET",
    route: "/v1/clips",
    access: "uploads.read",
    url: `/v1/clips?uploadId=${MISSING}`,
  },
  {
    method: "GET",
    route: "/v1/clips/:id/file",
    access: "uploads.read",
    url: `/v1/clips/${MISSING}/file`,
  },
  {
    method: "GET",
    route: "/v1/clips/:id/poster",
    access: "uploads.read",
    url: `/v1/clips/${MISSING}/poster`,
  },
  {
    method: "POST",
    route: "/v1/clips/find",
    access: "clips.manage",
    payload: () => ({ uploadId: MISSING }),
  },
  {
    method: "POST",
    route: "/v1/clips/render",
    access: "clips.manage",
    payload: () => ({ uploadId: MISSING }),
  },
  {
    method: "PATCH",
    route: "/v1/clips/:id",
    access: "clips.manage",
    url: `/v1/clips/${MISSING}`,
    payload: () => ({ startMs: 1_000, endMs: 20_000 }),
  },
  {
    method: "POST",
    route: "/v1/clips/:id/select",
    access: "clips.manage",
    url: `/v1/clips/${MISSING}/select`,
  },
  {
    method: "POST",
    route: "/v1/clips/:id/dismiss",
    access: "clips.manage",
    url: `/v1/clips/${MISSING}/dismiss`,
  },
  {
    method: "POST",
    route: "/v1/clips/:id/restore",
    access: "clips.manage",
    url: `/v1/clips/${MISSING}/restore`,
  },
  {
    method: "POST",
    route: "/v1/clips/:id/post",
    access: "clips.manage",
    url: `/v1/clips/${MISSING}/post`,
    payload: () => ({ campaignId: MISSING, platforms: ["INSTAGRAM"], caption: "A caption" }),
  },

  // ── Phase 2, unit E: results, monitor alerts and client reports ──
  {
    method: "GET",
    route: "/v1/results",
    access: "reports.read",
    url: `/v1/results?clientId=${MISSING}`,
  },
  { method: "GET", route: "/v1/reports", access: "reports.read" },
  {
    method: "GET",
    route: "/v1/reports/:id",
    access: "reports.read",
    url: `/v1/reports/${MISSING}`,
  },
  {
    method: "POST",
    route: "/v1/reports",
    access: "reports.manage",
    payload: () => ({ clientId: MISSING, periodStart: "2026-09-01", periodEnd: "2026-09-30" }),
  },
  {
    method: "PATCH",
    route: "/v1/reports/:id",
    access: "reports.manage",
    url: `/v1/reports/${MISSING}`,
    payload: () => ({ summary: "A steady month." }),
  },
  {
    method: "GET",
    route: "/v1/public/report/:token",
    access: "public",
    url: "/v1/public/report/matrix-missing-token",
  },

  // ── Phase 2, unit D: the client's profile ──
  {
    method: "GET",
    route: "/v1/clients/:id/skill",
    access: "clients.read",
    url: `/v1/clients/${MISSING}/skill`,
  },
  {
    method: "GET",
    route: "/v1/clients/:id/skill/versions/:version",
    access: "clients.read",
    url: `/v1/clients/${MISSING}/skill/versions/1`,
  },
  {
    method: "PUT",
    route: "/v1/clients/:id/skill",
    access: "clientProfile.write",
    url: `/v1/clients/${MISSING}/skill`,
    payload: () => ({ content: "# Notes" }),
  },
  {
    method: "POST",
    route: "/v1/clients/:id/skill/restore",
    access: "clientProfile.write",
    url: `/v1/clients/${MISSING}/skill/restore`,
    payload: () => ({ version: 1 }),
  },
  {
    method: "GET",
    route: "/v1/clients/:id/brand-kit",
    access: "clients.read",
    url: `/v1/clients/${MISSING}/brand-kit`,
  },
  {
    method: "POST",
    route: "/v1/clients/:id/brand-kit",
    access: "clientProfile.write",
    url: `/v1/clients/${MISSING}/brand-kit`,
    payload: () => ({ url: "https://qahwa.example" }),
  },
  {
    method: "POST",
    route: "/v1/clients/:id/brand-kit/:proposalId/apply",
    access: "clientProfile.write",
    url: `/v1/clients/${MISSING}/brand-kit/${MISSING}/apply`,
    payload: () => ({ website: true }),
  },
  {
    method: "POST",
    route: "/v1/clients/:id/brand-kit/:proposalId/dismiss",
    access: "clientProfile.write",
    url: `/v1/clients/${MISSING}/brand-kit/${MISSING}/dismiss`,
  },
  // Roadmap item 2: client onboarding
  {
    method: "GET",
    route: "/v1/clients/:id/onboarding",
    access: "clients.read",
    url: `/v1/clients/${MISSING}/onboarding`,
  },
  {
    method: "POST",
    route: "/v1/clients/:id/onboarding",
    access: "clientProfile.setup",
    url: `/v1/clients/${MISSING}/onboarding`,
  },
  {
    method: "POST",
    route: "/v1/clients/:id/onboarding/:proposalId/answers",
    access: "clientProfile.setup",
    url: `/v1/clients/${MISSING}/onboarding/${MISSING}/answers`,
    payload: () => ({ answers: [{ id: "q1", answer: "Parents in Dubai" }] }),
  },
  {
    method: "POST",
    route: "/v1/clients/:id/onboarding/:proposalId/accept",
    access: "clientProfile.setup",
    url: `/v1/clients/${MISSING}/onboarding/${MISSING}/accept`,
    payload: () => ({ brandVoice: "Warm and short." }),
  },
  {
    method: "POST",
    route: "/v1/clients/:id/onboarding/:proposalId/dismiss",
    access: "clientProfile.setup",
    url: `/v1/clients/${MISSING}/onboarding/${MISSING}/dismiss`,
  },

  // ── Phase 2, unit C: the Brainstorm notebook ──
  { method: "GET", route: "/v1/brainstorm", access: "brainstorm.read" },
  {
    method: "POST",
    route: "/v1/brainstorm",
    access: "brainstorm.write",
    payload: () => ({ clientId: MISSING, kind: "NOTE", text: "A starting idea" }),
  },
  {
    method: "PATCH",
    route: "/v1/brainstorm/:id",
    access: "brainstorm.write",
    url: `/v1/brainstorm/${MISSING}`,
    payload: () => ({ pinned: true }),
  },
  {
    method: "GET",
    route: "/v1/brainstorm/:id/comments",
    access: "brainstorm.read",
    url: `/v1/brainstorm/${MISSING}/comments`,
  },
  {
    method: "POST",
    route: "/v1/brainstorm/:id/comments",
    access: "brainstorm.write",
    url: `/v1/brainstorm/${MISSING}/comments`,
    payload: () => ({ text: "Love this one" }),
  },

  // ── The health list and the server's own state (Fixer phase 0) ──
  { method: "GET", route: "/v1/system/health", access: "dashboard.read" },
  {
    method: "POST",
    route: "/v1/system/health/acknowledge",
    access: "tasks.resolveEscalation",
    payload: () => ({ id: `agent-task:${MISSING}`, fingerprint: "matrix" }),
  },
  {
    method: "POST",
    route: "/v1/system/health/unacknowledge",
    access: "tasks.resolveEscalation",
    payload: () => ({ id: `agent-task:${MISSING}` }),
  },
  { method: "GET", route: "/v1/system/overview", access: "integrations.read" },
  { method: "GET", route: "/v1/system/queues", access: "audit.read" },
  { method: "GET", route: "/v1/system/events", access: "audit.read" },

  // ── Projects ──
  { method: "GET", route: "/v1/projects", access: "teamTasks.read" },
  {
    method: "POST",
    route: "/v1/projects",
    access: "teamTasks.write",
    // A missing owner: refused before anything is created.
    payload: () => ({ name: "Matrix project", ownerId: MISSING }),
  },
  {
    method: "PATCH",
    route: "/v1/projects/:id",
    access: "teamTasks.write",
    url: `/v1/projects/${MISSING}`,
    payload: () => ({ name: "Renamed" }),
  },
  {
    method: "GET",
    route: "/v1/projects/:id/notes",
    access: "teamTasks.read",
    url: `/v1/projects/${MISSING}/notes`,
  },
  {
    method: "POST",
    route: "/v1/projects/:id/notes",
    access: "teamTasks.write",
    url: `/v1/projects/${MISSING}/notes`,
    payload: () => ({ text: "Met the client" }),
  },

  // ── Team tasks ──
  { method: "GET", route: "/v1/team-tasks", access: "teamTasks.read" },
  {
    method: "POST",
    route: "/v1/team-tasks",
    access: "teamTasks.write",
    // A missing teammate: refused before anything is created.
    payload: () => ({ title: "Matrix task", assigneeId: MISSING }),
  },
  {
    method: "PATCH",
    route: "/v1/team-tasks/:id",
    access: "teamTasks.write",
    url: `/v1/team-tasks/${MISSING}`,
    payload: () => ({ title: "Renamed" }),
  },
  {
    method: "POST",
    route: "/v1/team-tasks/:id/move",
    access: "teamTasks.write",
    url: `/v1/team-tasks/${MISSING}/move`,
    payload: () => ({ status: "DONE" }),
  },
  {
    method: "GET",
    route: "/v1/team-tasks/:id/activity",
    access: "teamTasks.read",
    url: `/v1/team-tasks/${MISSING}/activity`,
  },
  {
    method: "POST",
    route: "/v1/team-tasks/:id/comments",
    access: "teamTasks.write",
    url: `/v1/team-tasks/${MISSING}/comments`,
    payload: () => ({ text: "On it" }),
  },

  // ── Phase 2, unit F: contracts ──
  { method: "GET", route: "/v1/contracts", access: "contracts.read" },
  {
    method: "GET",
    route: "/v1/contracts/:id",
    access: "contracts.read",
    url: `/v1/contracts/${MISSING}`,
  },
  {
    method: "POST",
    route: "/v1/contracts",
    access: "contracts.manage",
    payload: () => ({ clientId: MISSING }),
  },
  {
    method: "PATCH",
    route: "/v1/contracts/:id",
    access: "contracts.manage",
    url: `/v1/contracts/${MISSING}`,
    payload: () => ({ title: "Service agreement" }),
  },
  {
    method: "POST",
    route: "/v1/contracts/:id/refill",
    access: "contracts.manage",
    url: `/v1/contracts/${MISSING}/refill`,
  },
  {
    method: "POST",
    route: "/v1/contracts/:id/send",
    access: "contracts.manage",
    url: `/v1/contracts/${MISSING}/send`,
  },
  {
    method: "POST",
    route: "/v1/contracts/:id/withdraw",
    access: "contracts.manage",
    url: `/v1/contracts/${MISSING}/withdraw`,
  },
  {
    method: "POST",
    route: "/v1/contracts/:id/void",
    access: "contracts.manage",
    url: `/v1/contracts/${MISSING}/void`,
  },
  {
    method: "GET",
    route: "/v1/public/contract/:token",
    access: "public",
    url: "/v1/public/contract/matrix-missing-token",
  },
  {
    method: "POST",
    route: "/v1/public/contract/:token/accept",
    access: "public",
    url: "/v1/public/contract/matrix-missing-token/accept",
    payload: () => ({ name: "Matrix Signer", version: "0".repeat(64), agree: true }),
  },
  {
    method: "POST",
    route: "/v1/public/contract/:token/decline",
    access: "public",
    url: "/v1/public/contract/matrix-missing-token/decline",
    payload: () => ({ reason: "Matrix" }),
  },

  // ── Phase 2, unit H: the Media Buyer's advisory plans ──
  { method: "GET", route: "/v1/media-plans", access: "mediaPlans.read" },
  {
    method: "GET",
    route: "/v1/media-plans/:id",
    access: "mediaPlans.read",
    url: `/v1/media-plans/${MISSING}`,
  },
  {
    method: "POST",
    route: "/v1/media-plans",
    access: "mediaPlans.request",
    payload: () => ({ campaignId: MISSING, totalBudgetMinor: 100_000, currency: "USD" }),
  },
  {
    method: "POST",
    route: "/v1/media-plans/:id/approve",
    access: "mediaPlans.approve",
    url: `/v1/media-plans/${MISSING}/approve`,
  },
  {
    method: "POST",
    route: "/v1/media-plans/:id/revise",
    access: "mediaPlans.approve",
    url: `/v1/media-plans/${MISSING}/revise`,
    payload: () => ({ feedback: "More on TikTok." }),
  },
];

/*
 * Every registered route must be in ROUTES with its expected rule, unless it belongs to a later
 * phase whose own suite checks it. A new route anywhere else fails "declared access" until it is
 * added to the table (and so to the behavioural checks below).
 */
const LATER_PHASE_PREFIXES: readonly string[] = [];

const ROLES = Object.keys(ROLE_CAPABILITIES) as Role[];

const key = (method: string, route: string) => `${method} ${route}`;

let t: TestApp;

beforeAll(async () => {
  t = await buildTestApp();
});

afterAll(async () => {
  await t.close();
});

async function call(routeCase: RouteCase, fixture: Fixture, cookie?: string) {
  const payload = routeCase.payload?.(fixture);
  return t.app.inject({
    method: routeCase.method,
    url: routeCase.url ?? routeCase.route,
    headers: browserHeaders(cookie),
    ...(payload === undefined ? {} : { payload }),
  });
}

describe("declared access", () => {
  it("lists every registered route with the expected rule", () => {
    const declared = Object.fromEntries(
      t.app.routeAccess
        .filter(({ url }) => !LATER_PHASE_PREFIXES.some((prefix) => url.startsWith(prefix)))
        .map(({ method, url, access }) => [key(method, url), access]),
    );
    const expected = Object.fromEntries(
      ROUTES.map(({ method, route, access }) => [key(method, route), access]),
    );
    expect(declared).toEqual(expected);
  });
});

describe("enforced access", () => {
  it.each(ROUTES.map((routeCase) => [key(routeCase.method, routeCase.route), routeCase] as const))(
    "%s",
    async (_name, routeCase) => {
      const fixture: Fixture = { loginUser: await createUser({ role: "EDITOR" }) };

      const anonymous = await call(routeCase, fixture);
      if (routeCase.access === "public") {
        expect(anonymous.statusCode, anonymous.body).not.toBe(401);
        expect(anonymous.statusCode, anonymous.body).not.toBe(403);
        expect(anonymous.statusCode, anonymous.body).toBeLessThan(500);
        return;
      }
      expect(anonymous.statusCode, anonymous.body).toBe(401);
      expect(anonymous.json()).toMatchObject({ error: { code: "UNAUTHENTICATED" } });

      for (const role of ROLES) {
        const user = await createUser({ role });
        const response = await call(routeCase, fixture, await sessionCookieFor(user));
        const allowed =
          routeCase.access === "session" || ROLE_CAPABILITIES[role].includes(routeCase.access);
        const label = `${role} → ${response.statusCode} ${response.body}`;

        if (allowed) {
          expect([401, 403], label).not.toContain(response.statusCode);
          expect(response.statusCode, label).toBeLessThan(500);
        } else {
          expect(response.statusCode, label).toBe(403);
          expect(response.json(), label).toEqual({
            error: {
              code: "FORBIDDEN",
              message: expect.any(String) as string,
              details: { capability: routeCase.access },
            },
          });
        }
      }
    },
  );
});

/**
 * Invalid for every query schema that has these keys (audit and vault limits, clients flag, campaign
 * and post filters, the SSE cursor).
 */
const INVALID_QUERY = "limit=0&includeArchived=maybe&status=NOPE&platform=NOPE&lastEventId=x";
/** Not an object, so no body schema accepts it. */
const INVALID_BODY = ["not", "a", "request", "body"];
const BODY_METHODS: ReadonlySet<Method> = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function invalidCall(routeCase: RouteCase, fixture: Fixture, cookie?: string) {
  const url = routeCase.url ?? routeCase.route;
  return call(
    {
      ...routeCase,
      url: `${url}${url.includes("?") ? "&" : "?"}${INVALID_QUERY}`,
      ...(BODY_METHODS.has(routeCase.method) ? { payload: () => INVALID_BODY } : {}),
    },
    fixture,
    cookie,
  );
}

describe("guards run before validation", () => {
  const guarded = ROUTES.filter(({ access }) => access !== "public");

  it.each(guarded.map((routeCase) => [key(routeCase.method, routeCase.route), routeCase] as const))(
    "%s",
    async (_name, routeCase) => {
      const fixture: Fixture = { loginUser: await createUser({ role: "EDITOR" }) };

      const anonymous = await invalidCall(routeCase, fixture);
      expect(anonymous.statusCode, anonymous.body).toBe(401);
      expect(anonymous.json()).toEqual({
        error: { code: "UNAUTHENTICATED", message: expect.any(String) as string },
      });

      const { access } = routeCase;
      if (access === "public" || access === "session") return;
      for (const role of ROLES.filter(
        (candidate) => !ROLE_CAPABILITIES[candidate].includes(access),
      )) {
        const user = await createUser({ role });
        const response = await invalidCall(routeCase, fixture, await sessionCookieFor(user));
        expect(response.statusCode, `${role} → ${response.body}`).toBe(403);
        expect(response.json()).toMatchObject({ error: { code: "FORBIDDEN" } });
      }
    },
  );
});
