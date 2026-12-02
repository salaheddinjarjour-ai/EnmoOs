"use client";

import { rich, t } from "@/i18n";
import type { CampaignDto } from "@enmo/shared";
import Link from "next/link";
import { planHref } from "@/components/calendar/plan-model";
import { CampaignStatusBadge } from "@/components/chat/CampaignStatusBadge";
import { newConversationHref } from "@/components/chat/conversation-model";
import { Button } from "@/components/ui/Button";
import { resultsHref } from "@/components/results/results-model";
import { RelativeTime } from "@/components/ui/time";
import { VIEW_TITLE, type CampaignView, type HeaderState } from "./campaign-view-model";

/*
 * The top of a campaign's page, the same in all four views: the way back to the Brief (and, from
 * another view, to the chat), the campaign's name, where it stands, whose it is, and the ONE thing
 * there is to do next, worked out from what is recorded (campaign-view-model headerState). While
 * the team works there is no button, only the line saying what is happening. Its results and its
 * publishing plan (milestone 7) are a link away.
 */

const CRUMB = "transition-colors duration-200 hover:text-paper";

export function CampaignHeader({
  campaign,
  view,
  working,
  state,
  onStep,
  onView,
}: {
  campaign: CampaignDto;
  view: CampaignView;
  /** Agents are at work on the campaign right now. */
  working: boolean;
  /** Null until the conversation has loaded: there is nothing to say yet. */
  state: HeaderState | null;
  onStep: () => void;
  onView: (view: CampaignView) => void;
}) {
  return (
    <header className="mb-6 flex flex-col gap-3">
      {/* A narrow window has these as the tabs of its header. */}
      <nav aria-label={t("Breadcrumb")} className="text-xs font-medium text-steel max-lg:hidden">
        <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          <li>
            <Link href={newConversationHref(campaign.client?.id)} className={CRUMB}>
              {t("Brief")}
            </Link>
          </li>
          <li aria-hidden>/</li>
          {view === "chat" ? (
            <li aria-current="page" className="text-paper/90">
              {VIEW_TITLE.chat}
            </li>
          ) : (
            <>
              <li>
                <button type="button" onClick={() => onView("chat")} className={CRUMB}>
                  {VIEW_TITLE.chat}
                </button>
              </li>
              <li aria-hidden>/</li>
              <li aria-current="page" className="text-paper/90">
                {VIEW_TITLE[view]}
              </li>
            </>
          )}
        </ol>
      </nav>

      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-1 basis-64 flex-col gap-2.5">
          <h1
            dir="auto"
            className="font-display text-xl font-semibold tracking-tight break-words text-paper sm:text-3xl"
          >
            {campaign.name}
          </h1>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-steel">
            <CampaignStatusBadge status={campaign.status} working={working} />
            <span dir="auto" className="font-medium text-paper/90">
              {campaign.client?.name ?? t("Client to be confirmed")}
            </span>
            <span>{rich("Briefed {time}", { time: <RelativeTime iso={campaign.briefAt} /> })}</span>
            {campaign.client ? (
              <span className="flex items-center gap-3">
                <Link
                  href={planHref(campaign.client.id, campaign.id)}
                  className="inline-flex items-center text-paper/90 underline decoration-paper/30 underline-offset-4 transition-colors duration-200 hover:decoration-paper pointer-coarse:min-h-10"
                >
                  {t("Publishing plan")}
                </Link>
                <Link
                  href={resultsHref(campaign.client.id, campaign.id)}
                  className="inline-flex items-center text-paper/90 underline decoration-paper/30 underline-offset-4 transition-colors duration-200 hover:decoration-paper pointer-coarse:min-h-10"
                >
                  {t("Results")}
                </Link>
              </span>
            ) : null}
          </div>
        </div>
        {state?.label ? (
          <Button variant="primary" onClick={onStep} className="max-w-full max-sm:w-full">
            {state.label}
          </Button>
        ) : null}
      </div>

      {/* Always in the page, so the line is read out when it changes. */}
      <p role="status" aria-live="polite" className="text-sm leading-relaxed text-steel">
        {state?.line ?? ""}
      </p>
    </header>
  );
}
