"use client";

import { rich, t } from "@/i18n";
import type { CampaignDto } from "@enmo/shared";
import { UserText } from "@/components/ui/UserText";
import { ContractsPanel } from "./ContractsPanel";
import { hasApprovedPlan } from "./contract-model";

/*
 * Drafting a contract from a campaign's approved plan, and where it stands (Phase 2, unit F).
 * Rendered by ThreadExtras in every thread; it has nothing to show until the campaign has a
 * client and its plan has been approved.
 */

export function ContractAction({ campaign }: { campaign: CampaignDto }) {
  const { client } = campaign;
  if (!client || !hasApprovedPlan(campaign)) return null;
  return (
    <section
      aria-label={t("Contract")}
      className="flex flex-col gap-4 rounded-2xl border border-line bg-panel/50 p-5"
    >
      <div className="flex flex-col gap-1">
        <h2 className="font-display text-lg font-medium tracking-tight text-paper">
          {t("Contract")}
        </h2>
        <p className="text-sm leading-relaxed text-steel">
          {rich(
            "Draft an agreement for {client} from this campaign's approved plan, send it by private link, and keep the accepted copy.",
            { client: <UserText>{client.name}</UserText> },
          )}
        </p>
      </div>
      <ContractsPanel client={client} campaign={campaign} />
    </section>
  );
}
