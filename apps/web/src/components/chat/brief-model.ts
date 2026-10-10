import type { CampaignDto, ClientListItem } from "@enmo/shared";
import type { StartingMaterial } from "@/components/clients/CreateClientDialog";

/*
 * The Brief's view model (UI revision R9, R10): clients as projects with their briefs (threads)
 * newest first, the campaigns grouped by client for "All briefs", and the first brief a new
 * client's starting material writes. Pure, so it is unit-tested.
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
      group = { id, name: campaign.client?.name ?? "Client to be confirmed", campaigns: [] };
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

/**
 * The sidebar's projects: every active client A–Z, even one without a brief yet (so it can be
 * picked), each with its briefs newest first; then archived clients that still have briefs, and
 * the unresolved briefs last when there are any.
 */
export function briefProjects(
  clients: readonly Pick<ClientListItem, "id" | "name">[],
  campaigns: readonly CampaignDto[],
): ClientGroup[] {
  const grouped = new Map(groupByClient(campaigns).map((group) => [group.id, group]));
  const projects: ClientGroup[] = [...clients]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((client) => ({
      id: client.id,
      name: client.name,
      campaigns: grouped.get(client.id)?.campaigns ?? [],
    }));
  const active = new Set(clients.map((client) => client.id));
  const archived = [...grouped.values()].filter(
    (group) => group.id !== UNASSIGNED && !active.has(group.id),
  );
  const unassigned = grouped.get(UNASSIGNED);
  return [...projects, ...archived, ...(unassigned ? [unassigned] : [])];
}

/** The first brief a new client starts with: the notes, then the folder for the Manager. */
export function firstBriefText(material: StartingMaterial): string {
  return [material.notes.trim(), material.folderUrl ? `Brand files: ${material.folderUrl}` : null]
    .filter(Boolean)
    .join("\n\n");
}

/** The campaign a /brief/<id> address opens, or null on /brief itself. */
export function openCampaignId(pathname: string): string | null {
  const match = /^\/brief\/([^/]+)/.exec(pathname);
  return match ? decodeURIComponent(match[1]!) : null;
}
