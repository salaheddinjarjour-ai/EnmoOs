"use client";

import { rich, richPlural, t } from "@/i18n";
import { VerbatimText, type CampaignDto } from "@enmo/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PlanCard } from "@/components/chat/PlanCard";
import { MediaPlansWaiting } from "@/components/media-plan/MediaPlansWaiting";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormAlert } from "@/components/ui/Field";
import { Name } from "@/components/ui/Name";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { Textarea } from "@/components/ui/Textarea";
import { RelativeTime } from "@/components/ui/time";
import { useCampaigns, useCreateCampaign } from "@/hooks/useCampaigns";
import { errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";
import { PLAN_STATUS_BADGE } from "@/components/chat/plan-model";
import { followUpBrief, planRows, type PlanRow } from "./plans-model";

/*
 * Approvals' Plans tab (UI revision R21): every campaign's latest plan, the ones waiting for a
 * decision first. Opening one shows the whole plan card: a proposed plan is approved, or sent back
 * with the reviewer's words (the Manager answers with a new version). An approved plan is already
 * running, so asking for more ("longer term", "more videos", "other countries") starts a follow-up
 * brief for the same client, named after this plan.
 */

const ASK_MAX = 4000;

export function PlansPanel({ clientId }: { clientId: string | null }) {
  const campaigns = useCampaigns();
  const canBrief = useCan("campaigns.create");
  const [openId, setOpenId] = useState<string | null>(null);
  const [settled, setSettled] = useState(false);
  const rows = planRows(campaigns.data ?? [], clientId);
  // The first plan waiting for a decision opens once, and stays open after it is approved.
  const firstWaiting = rows.find((row) => row.waiting)?.campaign.id ?? null;
  if (!settled && firstWaiting !== null) {
    setSettled(true);
    setOpenId(firstWaiting);
  }
  const opened = openId;

  if (campaigns.isPending) {
    return (
      <LoadingRegion label={t("Loading plans")}>
        <div className="flex flex-col gap-3">
          {Array.from({ length: 3 }, (_, index) => (
            <Skeleton key={index} className="h-20 w-full rounded-xl" />
          ))}
        </div>
      </LoadingRegion>
    );
  }
  if (campaigns.isError) {
    return (
      <div className="flex flex-col items-start gap-4">
        <FormAlert>{errorMessage(campaigns.error)}</FormAlert>
        <Button onClick={() => void campaigns.refetch()}>{t("Try again")}</Button>
      </div>
    );
  }
  if (rows.length === 0) {
    return (
      <EmptyState
        title={t("No plans yet.")}
        description={t(
          "Each brief becomes a plan: what gets made for every platform and when it posts. Plans show here for approval and for anything you want to change later.",
        )}
        action={
          canBrief ? (
            <ButtonLink href="/brief" variant="primary" size="lg">
              {t("Make something")}
            </ButtonLink>
          ) : null
        }
      />
    );
  }

  const waiting = rows.filter((row) => row.waiting).length;
  return (
    <div className="flex flex-col gap-4">
      <MediaPlansWaiting clientId={clientId} />
      <p className="text-xs font-medium text-steel">
        {richPlural(
          rows.length,
          {
            one: "{count} plan · {waiting} waiting for approval",
            other: "{count} plans · {waiting} waiting for approval",
          },
          { waiting },
        )}
      </p>
      <ul aria-label={t("Plans")} className="flex flex-col gap-3">
        {rows.map((row) => (
          <PlanItem
            key={row.campaign.id}
            row={row}
            open={row.campaign.id === opened}
            onToggle={() => {
              setSettled(true);
              setOpenId(row.campaign.id === opened ? null : row.campaign.id);
            }}
          />
        ))}
      </ul>
    </div>
  );
}

function PlanItem({ row, open, onToggle }: { row: PlanRow; open: boolean; onToggle: () => void }) {
  const { campaign, graph } = row;
  const status = PLAN_STATUS_BADGE[graph.status];
  const panelId = `plan-${campaign.id}`;
  return (
    <li
      className={cx(
        "rounded-xl border bg-panel/60 transition-colors duration-200",
        row.waiting ? "border-paper/25" : "border-line",
      )}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex w-full flex-wrap items-center justify-between gap-3 px-5 py-4 text-start"
      >
        <span className="flex min-w-0 flex-col gap-1">
          <span dir="auto" className="truncate text-[15px] text-paper text-app-start">
            {campaign.name}
          </span>
          <span className="text-xs text-steel">
            {campaign.brief
              ? rich("{detail} · plan v{version} · {postCount} posts · updated {time}", {
                  detail: campaign.client ? (
                    <Name>{campaign.client.name}</Name>
                  ) : (
                    t("Client to be confirmed")
                  ),
                  version: graph.version,
                  postCount: campaign.brief.postCount,
                  time: <RelativeTime iso={campaign.updatedAt} />,
                })
              : rich("{detail} · plan v{version} · updated {time}", {
                  detail: campaign.client ? (
                    <Name>{campaign.client.name}</Name>
                  ) : (
                    t("Client to be confirmed")
                  ),
                  version: graph.version,
                  time: <RelativeTime iso={campaign.updatedAt} />,
                })}
          </span>
        </span>
        <span className="flex items-center gap-3">
          <Badge tone={status.tone}>{status.label}</Badge>
          <svg
            aria-hidden
            viewBox="0 0 16 16"
            className={cx(
              "size-4 text-steel transition-transform duration-200",
              open && "rotate-180",
            )}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
            strokeLinecap="round"
          >
            <path d="m4 6 4 4 4-4" />
          </svg>
        </span>
      </button>
      {open ? (
        <div id={panelId} className="flex flex-col gap-5 border-t border-line px-5 py-5">
          <PlanCard graphId={graph.id} version={graph.version} />
          {row.waiting ? null : <FollowUp campaign={campaign} />}
          <Link
            href={`/brief/${encodeURIComponent(campaign.id)}`}
            className="self-start text-sm text-steel underline decoration-steel/40 underline-offset-4 hover:text-paper"
          >
            {t("Open the campaign thread")}
          </Link>
        </div>
      ) : null}
    </li>
  );
}

function FollowUp({ campaign }: { campaign: CampaignDto }) {
  const router = useRouter();
  const create = useCreateCampaign();
  const canBrief = useCan("campaigns.create");
  const [ask, setAsk] = useState("");
  const [error, setError] = useState<string | null>(null);
  if (!canBrief) return null;

  function submit() {
    if (!VerbatimText.safeParse(ask).success) {
      setError(t("Say what you'd like changed or added"));
      return;
    }
    setError(null);
    create.mutate(
      {
        message: followUpBrief(campaign.name, ask),
        ...(campaign.client && { clientId: campaign.client.id }),
      },
      { onSuccess: (created) => router.push(`/brief/${encodeURIComponent(created.id)}`) },
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-line px-4 py-4">
      <Textarea
        label={t("Want more from this plan?")}
        value={ask}
        onChange={(event) => setAsk(event.target.value)}
        rows={3}
        maxLength={ASK_MAX}
        placeholder={t(
          "Make it a three-month plan, add four more reels, and target Saudi Arabia and the UAE too.",
        )}
        hint={
          <>
            {rich(
              "This plan is approved and running, so changes start a follow-up brief{detail} that names it. The Manager plans the follow-up for your approval.",
              {
                detail: campaign.client ? (
                  <> {rich("for {client}", { client: <Name>{campaign.client.name}</Name> })}</>
                ) : null,
              },
            )}
          </>
        }
        error={error}
      />
      {create.isError ? <FormAlert>{errorMessage(create.error)}</FormAlert> : null}
      <Button variant="primary" className="self-start" loading={create.isPending} onClick={submit}>
        {t("Start a follow-up brief")}
      </Button>
    </div>
  );
}
