"use client";

import { t } from "@/i18n";
import type { CampaignDto } from "@enmo/shared";
import { ContractAction } from "@/components/contracts/ContractAction";
import { MediaPlanSection } from "@/components/media-plan/MediaPlanSection";
import { ReviewLinkAction } from "@/components/review/ReviewLinkAction";
import { useContracts } from "@/hooks/useContracts";
import { useMediaPlans } from "@/hooks/useMediaPlans";
import { hasPosts } from "./thread-model";

/*
 * What Phase 2 adds to a campaign's thread, after the conversation and its post cards
 * (docs/PHASE_2_PLAN.md, Step A): the client's review link, the contract and the media plan. Each
 * is its unit's own component and decides for itself whether it has anything to show, so this
 * file and CampaignThread stay as they are while the units are built.
 */
export function ThreadExtras({ campaign }: { campaign: CampaignDto }) {
  const started = hasPosts(campaign);
  const contracts = useContracts({ campaignId: campaign.id }, { enabled: started });
  const plans = useMediaPlans({ campaignId: campaign.id }, { enabled: started });
  if (!started) return null;
  const inUse = (contracts.data?.length ?? 0) > 0 || (plans.data?.length ?? 0) > 0;
  return (
    <div className="mt-10 flex flex-col gap-4">
      <ReviewLinkAction campaign={campaign} />
      {/* keyed, so it opens when the first contract or plan arrives after the page has loaded */}
      <details key={inUse ? "in-use" : "unused"} open={inUse}>
        <summary className="cursor-pointer text-sm font-medium text-steel hover:text-paper">
          {t("Contract and media plan")}
        </summary>
        <div className="mt-4 flex flex-col gap-4">
          <ContractAction campaign={campaign} />
          <MediaPlanSection campaign={campaign} />
        </div>
      </details>
    </div>
  );
}
