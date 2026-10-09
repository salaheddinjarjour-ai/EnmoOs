"use client";

import { ASSET_SEARCH_MAX_LENGTH, type CampaignDto } from "@enmo/shared";
import { Checkbox } from "@/components/ui/Checkbox";
import { Input } from "@/components/ui/Input";
import { Select, type SelectOption } from "@/components/ui/Select";
import { PLACE_OPTIONS, placeOf, withPlace, type VaultFilters as Filters } from "./vault-model";

/*
 * Search and filters above ENMO Lab's grid. The search box is controlled here and debounced by the
 * screen, so typing stays instant while the API sees one query per pause. The client comes from the
 * Lab's client rail and the kind (or the Adapter's platform frames) from its shelves, so the
 * campaign list holds the picked client's campaigns only. "Scene or slide" narrows to the takes of
 * one script scene or carousel slide across the posts shown.
 */

const ALL = "";

export function VaultFilters({
  filters,
  onChange,
  campaigns,
}: {
  filters: Filters;
  onChange: (next: Filters) => void;
  campaigns: readonly CampaignDto[];
}) {
  const campaignOptions: SelectOption[] = [
    { value: ALL, label: "All campaigns" },
    ...campaigns
      .filter((campaign) => !filters.clientId || campaign.client?.id === filters.clientId)
      .map((campaign) => ({ value: campaign.id, label: campaign.name })),
  ];

  return (
    <div role="search" aria-label="ENMO Lab" className="mb-8 flex flex-col gap-4">
      <Input
        label="Search the Lab"
        labelHidden
        type="search"
        placeholder="Search prompts, campaigns and shots (s2)"
        value={filters.q}
        maxLength={ASSET_SEARCH_MAX_LENGTH}
        onChange={(event) => onChange({ ...filters, q: event.target.value })}
        inputClassName="h-11 text-[15px]"
      />
      <div className="flex flex-wrap items-end gap-3">
        <Select
          label="Campaign"
          options={campaignOptions}
          value={filters.campaignId ?? ALL}
          onChange={(event) => onChange({ ...filters, campaignId: event.target.value || null })}
          className="w-56"
        />
        <Select
          label="Scene or slide"
          options={PLACE_OPTIONS}
          value={placeOf(filters)}
          onChange={(event) => onChange(withPlace(filters, event.target.value))}
          className="w-48"
        />
        <Checkbox
          label="Show all versions"
          description="Earlier and rejected takes too"
          checked={filters.allVersions}
          onChange={(event) => onChange({ ...filters, allVersions: event.target.checked })}
          className="mb-1.5 ml-auto"
        />
      </div>
    </div>
  );
}
