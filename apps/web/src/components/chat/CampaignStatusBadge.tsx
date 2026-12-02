import { t } from "@/i18n";
import type { CampaignStatus } from "@enmo/shared";
import { cx } from "@/components/ui/cx";

/*
 * Campaign status as a pill, in plain words. Green is for the agents at work (MASTER_PLAN §04: a soft pulse
 * on agent activity), so the pulse shows only when the caller knows agents are working now
 * (`working`); a PRODUCING campaign whose tasks have all settled stays neutral.
 */

export const CAMPAIGN_STATUS_LABEL: Readonly<Record<CampaignStatus, string>> = {
  BRIEFING: t("Briefing"),
  PLANNING: t("Planning"),
  PRODUCING: t("In production"),
  ACTIVE: t("Active##campaign"),
  COMPLETED: t("Completed"),
  ARCHIVED: t("Archived##campaign"),
};

export function CampaignStatusBadge({
  status,
  working = false,
  className,
}: {
  status: CampaignStatus;
  /** Agents are working on the campaign right now (its live progress says so). */
  working?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cx(
        "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs leading-none font-medium whitespace-nowrap",
        working ? "border-paper/20 text-paper" : "border-line text-steel",
        status === "ARCHIVED" && "opacity-60",
        className,
      )}
    >
      {working ? (
        <span aria-hidden className="size-1.5 animate-agent-pulse rounded-full bg-enmo" />
      ) : null}
      {CAMPAIGN_STATUS_LABEL[status]}
    </span>
  );
}
