"use client";

import type { CampaignDto } from "@enmo/shared";
import { ContractAction } from "@/components/contracts/ContractAction";
import { MediaPlanSection } from "@/components/media-plan/MediaPlanSection";
import { ReviewLinkAction } from "@/components/review/ReviewLinkAction";

/*
 * What Phase 2 adds to a campaign's thread, after the conversation and its post cards
 * (docs/PHASE_2_PLAN.md, Step A): the client's review link, the contract and the media plan. Each
 * is its unit's own component and decides for itself whether it has anything to show, so this
 * file and CampaignThread stay as they are while the units are built.
 */
export function ThreadExtras({ campaign }: { campaign: CampaignDto }) {
  return (
    <div className="mt-10 flex flex-col gap-4 empty:hidden">
      <ReviewLinkAction campaign={campaign} />
      <ContractAction campaign={campaign} />
      <MediaPlanSection campaign={campaign} />
    </div>
  );
}
