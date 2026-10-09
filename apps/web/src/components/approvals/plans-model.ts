import type { CampaignDto } from "@enmo/shared";

/*
 * Approvals' Plans tab (UI revision R21): every campaign's latest plan, the ones waiting for a
 * decision first, and the brief that asks for more once a plan is already running. Pure, so it is
 * unit-tested.
 */

export type GraphRef = NonNullable<CampaignDto["latestGraph"]>;

export interface PlanRow {
  campaign: CampaignDto;
  graph: GraphRef;
  /** Proposed: a person approves it or asks for a new version. */
  waiting: boolean;
}

/** Plans of live campaigns (one client's, or all), waiting first, then the newest. */
export function planRows(campaigns: readonly CampaignDto[], clientId: string | null): PlanRow[] {
  return campaigns
    .filter(
      (campaign) =>
        campaign.latestGraph !== null &&
        campaign.status !== "ARCHIVED" &&
        (clientId === null || campaign.client?.id === clientId),
    )
    .map((campaign) => ({
      campaign,
      graph: campaign.latestGraph!,
      waiting: campaign.latestGraph!.status === "PROPOSED",
    }))
    .sort(
      (a, b) =>
        Number(b.waiting) - Number(a.waiting) ||
        b.campaign.updatedAt.localeCompare(a.campaign.updatedAt),
    );
}

export const PLAN_STATUS: Readonly<
  Record<GraphRef["status"], { label: string; tone: "neutral" | "positive" | "muted" }>
> = {
  PROPOSED: { label: "Waiting for approval", tone: "neutral" },
  APPROVED: { label: "Approved", tone: "positive" },
  COMPLETED: { label: "Completed", tone: "positive" },
  SUPERSEDED: { label: "Superseded", tone: "muted" },
  REJECTED: { label: "Rejected", tone: "muted" },
};

/** The first message of a follow-up brief: it names the plan it builds on, then the ask as typed. */
export function followUpBrief(campaignName: string, ask: string): string {
  return `Follow-up to the approved plan "${campaignName}": ${ask}`;
}
