"use client";

import { rich, t } from "@/i18n";
import type { CampaignDto, PostDto, TaskGraphDto } from "@enmo/shared";
import { PLATFORM_LABEL } from "@/i18n/shared";
import type { UseQueryResult } from "@tanstack/react-query";
import Link from "next/link";
import { useId } from "react";
import { commaList } from "@/components/chat/plan-model";
import { PlanDecision, PlanEstimate } from "@/components/chat/plan-parts";
import { formatCalendarDay } from "@/components/post/format";
import { PostTypeChip } from "@/components/post/PlatformChips";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { formatDate } from "@/components/ui/time";
import { useApprovePlan, useRequestPlanChanges } from "@/hooks/useTaskGraph";
import {
  gateRows,
  mediaLines,
  planHeadline,
  planNote,
  planRows,
  planStarted,
  productionSteps,
  STAND_IN_MEDIA_NOTE,
  type PlanPillTone,
} from "./campaign-view-model";
import { Note, Nothing, Panel, ViewFailed, ViewLoading, ViewTitle } from "./parts";

/*
 * The campaign's newest plan, laid out to be read before it is started: what will be delivered
 * (one numbered row per planned post), the order the work runs in and who does each part, what
 * approving starts and what still needs its own approval, the estimate and who renders the media,
 * and the decision itself (the plan card's own: start it, or ask for another version). Everything
 * comes from the plan as the API stores it; nothing is rendered before a plan starts, so a plan
 * that waits says no media has been made yet.
 */

const PILL_TONE: Readonly<Record<PlanPillTone, BadgeTone>> = {
  planned: "muted",
  working: "neutral",
  ready: "positive",
  done: "positive",
  warning: "warning",
};

export function PlanView({
  campaign,
  graph,
  posts,
}: {
  campaign: CampaignDto;
  /** The newest plan; null while the campaign has none. */
  graph: UseQueryResult<TaskGraphDto> | null;
  /** The campaign's posts, once the plan has started and they have loaded. */
  posts: readonly PostDto[] | undefined;
}) {
  const titleId = useId();
  if (!graph || !campaign.latestGraph) {
    return (
      <section aria-labelledby={titleId} className="flex flex-col gap-5">
        <ViewTitle id={titleId} title={t("Executable plan")} />
        <Nothing title={t("No plan yet.")}>
          {t("The Manager proposes one once the brief is clear.")}
        </Nothing>
      </section>
    );
  }
  if (graph.isPending) return <ViewLoading label={t("Loading the plan")} />;
  if (graph.isError) return <ViewFailed error={graph.error} onRetry={() => void graph.refetch()} />;
  return <Plan campaign={campaign} graph={graph.data} posts={posts} titleId={titleId} />;
}

function Plan({
  campaign,
  graph,
  posts,
  titleId,
}: {
  campaign: CampaignDto;
  graph: TaskGraphDto;
  posts: readonly PostDto[] | undefined;
  titleId: string;
}) {
  // Owned here, not by PlanDecision: approving takes the buttons away, and the mutation must
  // still hear back (its toast) after they are gone.
  const approve = useApprovePlan();
  const requestChanges = useRequestPlanChanges();
  const proposed = graph.status === "PROPOSED";
  const started = planStarted(graph);
  const rows = planRows(graph, posts);
  const steps = productionSteps(graph.nodes);
  const gates = gateRows(graph, campaign.client, formatDate);

  return (
    <section aria-labelledby={titleId} className="@container flex flex-col gap-5">
      <ViewTitle
        id={titleId}
        title={
          <>
            {rich("Executable plan · {version}", {
              version: (
                <span className="tabular-nums">{t("v{version}", { version: graph.version })}</span>
              ),
            })}
          </>
        }
        note={
          <Note tone={started && graph.approvedBy ? "positive" : proposed ? "warning" : "neutral"}>
            {planNote(graph, formatDate)}
          </Note>
        }
      >
        {proposed
          ? t(
              "Read the whole plan before it starts. Pictures and video are only made after it is approved.",
            )
          : null}
      </ViewTitle>

      {graph.changeRequest !== null ? (
        <blockquote className="border-s border-paper/20 ps-3 text-sm text-steel">
          <span className="mb-1 block text-xs font-medium">{t("This version answers")}</span>
          <span dir="auto" className="whitespace-pre-wrap text-paper/80">
            {graph.changeRequest}
          </span>
        </blockquote>
      ) : null}

      <p dir="auto" className="text-[15px] leading-relaxed whitespace-pre-line text-paper/90">
        {graph.summary}
      </p>

      <div className="grid grid-cols-1 gap-5 @3xl:grid-cols-[minmax(0,1fr)_19rem] @3xl:items-start">
        <div className="flex min-w-0 flex-col gap-5">
          <Panel
            title={t("What will be delivered")}
            aside={<Note tone="neutral">{planHeadline(graph.posts, graph.media)}</Note>}
          >
            <ol
              aria-label={t("What will be delivered")}
              className="flex flex-col divide-y divide-line"
            >
              {rows.map((row) => (
                <li
                  key={row.ref}
                  className="grid grid-cols-[2rem_minmax(0,1fr)] items-start gap-x-3 gap-y-2 py-3 first:pt-1 last:pb-1 @md:grid-cols-[2rem_minmax(0,1fr)_auto]"
                >
                  <span
                    aria-hidden
                    className="grid size-8 place-items-center rounded-full bg-enmo-soft text-xs font-semibold tabular-nums text-enmo"
                  >
                    {row.number}
                  </span>
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <p
                      dir="auto"
                      className="text-sm leading-snug font-medium break-words text-paper"
                    >
                      {row.title}
                    </p>
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-steel">
                      <span className="tabular-nums">{row.ref}</span>
                      <PostTypeChip type={row.type} />
                      <span>
                        {commaList(row.platforms.map((platform) => PLATFORM_LABEL[platform]))}
                      </span>
                      <span className="tabular-nums">{formatCalendarDay(row.targetDate)}</span>
                    </p>
                  </div>
                  {row.pill ? (
                    <span className="col-start-2 @md:col-start-3 @md:justify-self-end">
                      <Badge tone={PILL_TONE[row.pill.tone]}>{row.pill.label}</Badge>
                    </span>
                  ) : null}
                </li>
              ))}
            </ol>
          </Panel>

          <Panel title={t("Production order")}>
            <ol
              aria-label={t("Production order")}
              className="grid grid-cols-1 gap-x-5 gap-y-4 @md:grid-cols-2"
            >
              {steps.map((step, index) => (
                <li key={step.action} className="flex min-w-0 items-start gap-3">
                  <span
                    aria-hidden
                    className="grid size-7 shrink-0 place-items-center rounded-full border border-line-strong text-xs font-semibold tabular-nums text-steel"
                  >
                    {index + 1}
                  </span>
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <p className="text-sm font-medium text-paper">{step.name}</p>
                    <p className="text-xs leading-relaxed text-steel">{step.what}</p>
                    <p className="text-xs leading-relaxed text-paper/80">
                      {step.who} · {step.scope}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </Panel>
        </div>

        <div className="flex min-w-0 flex-col gap-5">
          <Panel title={t("Approval and what it starts")}>
            <dl className="flex flex-col divide-y divide-line">
              {gates.map((gate) => (
                <div key={gate.id} className="flex flex-col gap-1 py-2.5 first:pt-0 last:pb-0">
                  <dt className="text-sm font-medium text-paper">{gate.label}</dt>
                  <dd className="text-xs leading-relaxed text-steel">
                    {gate.href ? (
                      <Link
                        href={gate.href}
                        dir="auto"
                        className="font-medium text-paper underline decoration-steel/40 underline-offset-4 hover:decoration-paper"
                      >
                        {gate.value}
                      </Link>
                    ) : (
                      gate.value
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </Panel>

          <Panel title={t("Cost")}>
            <PlanEstimate graph={graph} live={proposed} />
            <ul aria-label={t("Pictures and video")} className="flex flex-col gap-1.5">
              {mediaLines(graph.media).map((line) => (
                <li key={line} className="text-xs leading-relaxed text-paper/85">
                  {line}
                </li>
              ))}
            </ul>
            {graph.media.standIn ? (
              <p className="flex flex-col items-start gap-1.5 text-xs leading-relaxed text-steel">
                <Badge tone="warning">{t("Test stand-ins")}</Badge>
                <span>{STAND_IN_MEDIA_NOTE}</span>
              </p>
            ) : null}
            <p className="text-xs leading-relaxed text-steel">
              {t(
                "The estimate is for the agents' work. No price is recorded for pictures and video.",
              )}
            </p>
          </Panel>

          {proposed ? (
            <div data-plan-decision className="scroll-mt-[calc(var(--shell-top)+1rem)]">
              <Panel title={t("Your decision")}>
                <PlanDecision
                  graph={graph}
                  approve={approve}
                  requestChanges={requestChanges}
                  className=""
                />
              </Panel>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
