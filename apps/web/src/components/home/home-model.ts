import { t, tPlural, apart } from "@/i18n";
import type { ApprovalRequestDto, CampaignDto } from "@enmo/shared";
import { withClient } from "@/lib/client-param";

/*
 * Home as plain data: the one next decision waiting on the person, from what the API already
 * knows. Posts waiting on their approval come first (they block publishing), then a plan waiting
 * to be started (it blocks the work), then nothing. Pure, so it is unit-tested.
 */

export type NextStep =
  | {
      kind: "review";
      /** How many posts wait on the viewer. */
      count: number;
      /** Where the first of them comes from, for the line under the title. */
      context: string;
      href: string;
    }
  | {
      kind: "plan";
      campaignName: string;
      context: string;
      href: string;
      /** Whether the viewer may start it (plan.approve); otherwise it waits on a manager. */
      mine: boolean;
    }
  | { kind: "clear"; href: string };

export interface NextStepSource {
  /** Pending approval requests, as GET /approvals returns them. */
  approvals: readonly ApprovalRequestDto[];
  /** Campaigns, newest first. */
  campaigns: readonly CampaignDto[];
  /** The client Home is on, or null for every client. */
  clientId: string | null;
  /** Whether the viewer holds plan.approve. */
  canApprovePlan: boolean;
}

export function nextStep({
  approvals,
  campaigns,
  clientId,
  canApprovePlan,
}: NextStepSource): NextStep {
  const mine = approvals.filter(
    (request) => request.canDecide && (clientId === null || request.client.id === clientId),
  );
  const first = mine[0];
  if (first) {
    return {
      kind: "review",
      count: mine.length,
      context: `${apart(first.client.name)} · ${apart(first.campaign.name)}`,
      href: withClient("/approvals", clientId),
    };
  }

  const waitingPlan = campaigns.find(
    (campaign) =>
      campaign.latestGraph?.status === "PROPOSED" &&
      campaign.status !== "ARCHIVED" &&
      (clientId === null || campaign.client?.id === clientId),
  );
  if (waitingPlan) {
    const version = t("plan v{version}", { version: waitingPlan.latestGraph?.version ?? 1 });
    return {
      kind: "plan",
      campaignName: waitingPlan.name,
      context: waitingPlan.client ? `${apart(waitingPlan.client.name)} · ${version}` : version,
      href: `/brief/${encodeURIComponent(waitingPlan.id)}`,
      mine: canApprovePlan,
    };
  }

  return { kind: "clear", href: withClient("/lab", clientId) };
}

/** "1 post needs your review" / "3 posts need your review". */
export function reviewTitle(count: number): string {
  return tPlural(count, {
    one: "1 post needs your review",
    other: "{count} posts need your review",
  });
}

/** The campaigns Home lists under "Recent work": the newest few, archived ones left out. */
export function recentWork(
  campaigns: readonly CampaignDto[],
  clientId: string | null,
  limit = 5,
): CampaignDto[] {
  return campaigns
    .filter(
      (campaign) =>
        campaign.status !== "ARCHIVED" && (clientId === null || campaign.client?.id === clientId),
    )
    .slice(0, limit);
}
