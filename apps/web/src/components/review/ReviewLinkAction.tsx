"use client";

import type { CampaignDto } from "@enmo/shared";
import { ShareLinkPanel } from "@/components/share/ShareLinkPanel";
import { ClientAnswers } from "./ClientAnswers";

/*
 * Sending a campaign's posts to the client by link, and what the client answered (Phase 2, unit
 * A). Rendered by ThreadExtras in every thread; it has nothing to show until the campaign has a
 * client and has begun producing posts, and none for an archived campaign.
 */

const REVIEWABLE: ReadonlySet<CampaignDto["status"]> = new Set([
  "PRODUCING",
  "ACTIVE",
  "COMPLETED",
]);

export function ReviewLinkAction({ campaign }: { campaign: CampaignDto }) {
  const { client } = campaign;
  if (!client || !REVIEWABLE.has(campaign.status)) return null;
  return (
    <section
      aria-label="Client review"
      className="flex flex-col gap-4 rounded-2xl border border-line bg-panel/50 p-5"
    >
      <div className="flex flex-col gap-1">
        <h2 className="font-display text-lg font-medium tracking-tight text-paper">
          Client review
        </h2>
        <p className="text-sm leading-relaxed text-steel">
          Send {client.name} a private link to read this campaign&apos;s posts and approve them or
          ask for changes. They need no account.
        </p>
      </div>
      <ShareLinkPanel
        kind="APPROVAL"
        target={{ campaignId: campaign.id }}
        clientName={client.name}
      />
      <div className="flex flex-col gap-2">
        <h3 className="text-xs font-medium tracking-wide text-steel">What they answered</h3>
        <ClientAnswers
          query={{ campaignId: campaign.id }}
          emptyText={`${client.name} hasn't answered yet.`}
        />
      </div>
    </section>
  );
}
