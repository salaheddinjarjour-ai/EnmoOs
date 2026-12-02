"use client";

import { t } from "@/i18n";
import { Platform, type CampaignDto } from "@enmo/shared";
import { PLATFORM_LABEL } from "@/i18n/shared";
import { Select, type SelectOption } from "@/components/ui/Select";
import type { ApprovalFilters as Filters } from "./approvals-model";

/*
 * Platform and campaign filters over the queue. The client is picked in the client bar above the
 * screen (shell/ProjectBar); the campaigns offered here are that client's.
 */

const ALL = "";

const PLATFORM_OPTIONS: readonly SelectOption[] = [
  { value: ALL, label: t("All platforms") },
  ...Platform.options.map((platform) => ({ value: platform, label: PLATFORM_LABEL[platform] })),
];

export function ApprovalFilters({
  filters,
  onChange,
  campaigns,
}: {
  filters: Filters;
  onChange: (next: Filters) => void;
  campaigns: readonly CampaignDto[];
}) {
  const campaignOptions: SelectOption[] = [
    { value: ALL, label: t("All campaigns") },
    ...campaigns
      .filter((campaign) => !filters.clientId || campaign.client?.id === filters.clientId)
      .map((campaign) => ({ value: campaign.id, label: campaign.name })),
  ];

  return (
    <div
      role="search"
      aria-label={t("Filter approvals")}
      className="flex flex-wrap items-end gap-3 max-sm:grid max-sm:w-full max-sm:grid-cols-2 max-sm:gap-2"
    >
      <Select
        label={t("Platform")}
        options={PLATFORM_OPTIONS}
        value={filters.platform ?? ALL}
        onChange={(event) => {
          const platform = Platform.safeParse(event.target.value);
          onChange({ ...filters, platform: platform.success ? platform.data : null });
        }}
        className="w-44 max-sm:w-auto"
      />
      <Select
        label={t("Campaign")}
        options={campaignOptions}
        value={filters.campaignId ?? ALL}
        onChange={(event) => onChange({ ...filters, campaignId: event.target.value || null })}
        className="w-56 max-sm:w-auto"
      />
    </div>
  );
}
