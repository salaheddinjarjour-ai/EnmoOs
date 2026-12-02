"use client";

import { rich, t } from "@/i18n";
import type { CampaignDto } from "@enmo/shared";
import { ShareLinkPanel } from "@/components/share/ShareLinkPanel";
import { UserText } from "@/components/ui/UserText";
import { ClientAnswers } from "./ClientAnswers";
import { canReviewByLink } from "./review-model";

/*
 * Sending a campaign's posts to the client by link, and what the client answered (Phase 2, unit
 * A). Rendered by ThreadExtras in every thread; it has nothing to show until the campaign has a
 * client and has begun producing posts, and none for an archived campaign.
 */

export function ReviewLinkAction({ campaign }: { campaign: CampaignDto }) {
  const { client } = campaign;
  if (!client || !canReviewByLink(campaign.status)) return null;
  return (
    <section
      id="client-review"
      aria-label={t("Client review")}
      className="flex flex-col gap-4 rounded-2xl border border-line bg-panel/50 p-5"
    >
      <div className="flex flex-col gap-1">
        <h2 className="font-display text-lg font-medium tracking-tight text-paper">
          {t("Client review")}
        </h2>
        <p className="text-sm leading-relaxed text-steel">
          {rich(
            "Send {client} a private link to read this campaign's posts and approve them or ask for changes. They need no account.",
            { client: <UserText>{client.name}</UserText> },
          )}
        </p>
      </div>
      <ShareLinkPanel
        kind="APPROVAL"
        target={{ campaignId: campaign.id }}
        clientName={client.name}
      />
      <div className="flex flex-col gap-2">
        <h3 className="text-xs font-medium tracking-wide text-steel">{t("What they answered")}</h3>
        <ClientAnswers
          query={{ campaignId: campaign.id }}
          emptyText={t("{client} hasn't answered yet.", { client: client.name })}
        />
      </div>
    </section>
  );
}
