import { t } from "@/i18n";
import type { CampaignDto } from "@enmo/shared";

/*
 * Every client's campaigns, grouped by client, for the Brief while no client is chosen. A chosen
 * client's conversations are the rail's (conversation-model.ts). Pure, so it is unit-tested.
 */

/** The group of campaigns whose client the Manager hasn't settled yet. */
export const UNASSIGNED = "unassigned";

export interface ClientGroup {
  id: string;
  name: string;
  campaigns: CampaignDto[];
}

function newestFirst(a: CampaignDto, b: CampaignDto): number {
  return b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);
}

/** Campaigns by client, clients A–Z, the not-yet-resolved ones last; newest first inside. */
export function groupByClient(campaigns: readonly CampaignDto[]): ClientGroup[] {
  const groups = new Map<string, ClientGroup>();
  for (const campaign of campaigns) {
    const id = campaign.client?.id ?? UNASSIGNED;
    let group = groups.get(id);
    if (!group) {
      group = { id, name: campaign.client?.name ?? t("Client to be confirmed"), campaigns: [] };
      groups.set(id, group);
    }
    group.campaigns.push(campaign);
  }
  for (const group of groups.values()) group.campaigns.sort(newestFirst);
  return [...groups.values()].sort((a, b) => {
    if (a.id === UNASSIGNED) return 1;
    if (b.id === UNASSIGNED) return -1;
    return a.name.localeCompare(b.name);
  });
}
