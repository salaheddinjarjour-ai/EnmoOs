import type { AlertListResponse, DashboardQuery } from "@enmo/shared";
import type { Deps } from "../../deps";
import type { ServiceUser } from "../actor";

/*
 * GET /v1/dashboard/alerts (DESIGN §G "AlertsPanel"; Phase 6 unit U3): what needs a person now,
 * newest first: posts flagged needsAttention or FAILED, escalated, failed and stuck AgentTasks,
 * failed PublishJobs, tasks BLOCKED_BUDGET, and social accounts EXPIRED or expiring soon. Each has
 * a stable id per source and entity and the web route that resolves it.
 *
 * Phase 6 Step A stub: the signature is final; until U3 fills it, no alerts.
 */
export function listAlerts(
  _deps: Deps,
  _user: ServiceUser,
  _query: DashboardQuery,
): Promise<AlertListResponse> {
  return Promise.resolve({ items: [] });
}
