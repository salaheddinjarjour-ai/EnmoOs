"use client";

import { t } from "@/i18n";
import { ASSET_SEARCH_MAX_LENGTH, type CampaignDto } from "@enmo/shared";
import { Checkbox } from "@/components/ui/Checkbox";
import { cx } from "@/components/ui/cx";
import { Input } from "@/components/ui/Input";
import { Select, type SelectOption } from "@/components/ui/Select";
import { LAB_SHELVES, type LabShelf } from "@/components/lab/lab-model";
import { PLACE_OPTIONS, placeOf, withPlace, type VaultFilters as Filters } from "./vault-model";

/*
 * EnmoLab's toolbar, one row that wraps on a narrow screen: the shelves (everything, videos,
 * images, the Adapter's platform frames) as pills, then search, campaign, scene or slide and "show
 * all versions". The search box is controlled here and debounced by the screen, so typing stays
 * instant while the API sees one query per pause. The client comes from the Lab's client column,
 * so the campaign list holds the picked client's campaigns only. "Scene or slide" narrows to the
 * takes of one script scene or carousel slide across the posts shown.
 */

const ALL = "";

export function VaultFilters({
  filters,
  onChange,
  campaigns,
  shelf,
  onShelf,
}: {
  filters: Filters;
  onChange: (next: Filters) => void;
  campaigns: readonly CampaignDto[];
  shelf: LabShelf;
  onShelf: (next: LabShelf) => void;
}) {
  const campaignOptions: SelectOption[] = [
    { value: ALL, label: t("All campaigns") },
    ...campaigns
      .filter((campaign) => !filters.clientId || campaign.client?.id === filters.clientId)
      .map((campaign) => ({ value: campaign.id, label: campaign.name })),
  ];

  return (
    <div role="search" aria-label={t("EnmoLab")} className="flex flex-wrap items-center gap-2">
      <div
        role="tablist"
        aria-label={t("Shelves")}
        className="flex max-w-full scrollbar-none gap-1 overflow-x-auto overscroll-x-contain rounded-full border border-line bg-panel p-1"
      >
        {LAB_SHELVES.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={shelf === item.id}
            onClick={() => onShelf(item.id)}
            className={cx(
              "h-8 shrink-0 rounded-full border px-3.5 pointer-coarse:h-10 text-[13px] font-medium transition-colors duration-200",
              shelf === item.id
                ? "border-line-strong bg-raised text-paper"
                : "border-transparent text-steel hover:text-paper",
            )}
          >
            {item.label}
          </button>
        ))}
      </div>
      <Input
        label={t("Search the Lab")}
        labelHidden
        type="search"
        placeholder={t("Search prompts, campaigns and shots (s2)")}
        value={filters.q}
        maxLength={ASSET_SEARCH_MAX_LENGTH}
        onChange={(event) => onChange({ ...filters, q: event.target.value })}
        className="min-w-52 flex-1 max-sm:basis-full"
      />
      <Select
        label={t("Campaign")}
        labelHidden
        options={campaignOptions}
        value={filters.campaignId ?? ALL}
        onChange={(event) => onChange({ ...filters, campaignId: event.target.value || null })}
        className="w-44 max-sm:w-auto max-sm:flex-1"
      />
      <Select
        label={t("Scene or slide")}
        labelHidden
        options={PLACE_OPTIONS}
        value={placeOf(filters)}
        onChange={(event) => onChange(withPlace(filters, event.target.value))}
        className="w-40 max-sm:w-auto max-sm:flex-1"
      />
      <Checkbox
        label={t("Show all versions")}
        checked={filters.allVersions}
        onChange={(event) => onChange({ ...filters, allVersions: event.target.checked })}
        className="items-center px-1 text-[13px] max-sm:basis-full"
      />
    </div>
  );
}
