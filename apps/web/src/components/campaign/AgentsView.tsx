"use client";

import { t, tMessage } from "@/i18n";
import type { AgentResultDto, CampaignDecisions, CampaignResultsResponse } from "@enmo/shared";
import { AGENT_LABEL } from "@/i18n/shared";
import type { UseQueryResult } from "@tanstack/react-query";
import { useId, useState } from "react";
import { AgentAvatar } from "@/components/agent/AgentAvatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import {
  AGENT_STATE_PILL,
  agentCount,
  agentHolds,
  decisionGroups,
  finishedLine,
  outputDetail,
  OUTPUTS_SHOWN,
  shownOutputs,
} from "./campaign-view-model";
import { Note, Nothing, Panel, ViewFailed, ViewLoading, ViewTitle } from "./parts";

/*
 * What each agent has produced on the campaign, from GET /campaigns/:id/results: one card per
 * agent of the approved plan with where it stands and what its finished tasks hold (a caption's
 * opening, a count of shots, a check's verdict: the output's own words, summarised by code), then
 * what was decided along the way. Before a plan starts there is no work to show, and the page says
 * so. The full record of what happened is the Activity view.
 */

export function AgentsView({
  results,
  onOpenActivity,
}: {
  results: UseQueryResult<CampaignResultsResponse>;
  onOpenActivity: () => void;
}) {
  const titleId = useId();
  if (results.isPending) return <ViewLoading label={t("Loading the agents' results")} />;
  if (results.isError) {
    return <ViewFailed error={results.error} onRetry={() => void results.refetch()} />;
  }
  const { started, agents, decisions } = results.data;

  return (
    <section aria-labelledby={titleId} className="@container flex flex-col gap-5">
      <ViewTitle
        id={titleId}
        title={t("Agent results")}
        note={
          started && agents.length > 0 ? <Note tone="neutral">{finishedLine(agents)}</Note> : null
        }
      >
        {t("What each agent has finished so far, in the words and counts of its own stored work.")}
      </ViewTitle>

      {!started ? (
        <Nothing title={t("No agent has started yet.")}>
          {t("The agents start working once the plan is approved.")}
        </Nothing>
      ) : agents.length === 0 ? (
        <Nothing title={t("Nothing recorded yet.")}>
          {t("The plan has started, and no agent has a task on record yet.")}
        </Nothing>
      ) : (
        // Two columns the cards flow down, so a short card leaves no hole beside a long one.
        <ul aria-label={t("Agents")} className="gap-4 @2xl:columns-2">
          {agents.map((agent) => (
            <li key={agent.agent} className="mb-4 min-w-0 break-inside-avoid last:mb-0">
              <AgentCard agent={agent} />
            </li>
          ))}
        </ul>
      )}

      <Decisions decisions={decisions} />

      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-2xl border border-line bg-raised px-4 py-4 sm:px-5">
        <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1">
          <h3 className="font-display text-base font-semibold tracking-tight text-paper">
            {t("Want the full record?")}
          </h3>
          <p className="text-sm leading-relaxed text-steel">
            {t("Every task, plan, render and approval the system recorded, in order.")}
          </p>
        </div>
        <Button onClick={onOpenActivity}>{t("Open Activity")}</Button>
      </div>
    </section>
  );
}

function AgentCard({ agent }: { agent: AgentResultDto }) {
  const [all, setAll] = useState(false);
  const listId = useId();
  const pill = AGENT_STATE_PILL[agent.state];
  const name = AGENT_LABEL[agent.agent];
  const outputs = shownOutputs(agent.outputs, all);
  const holds = agentHolds(agent);

  return (
    <article
      aria-label={name}
      data-agent-state={agent.state}
      className="flex min-w-0 scroll-mt-[calc(var(--shell-top)+1rem)] flex-col gap-3 rounded-2xl border border-line bg-panel px-4 py-4 card-shadow sm:px-5"
    >
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <AgentAvatar agent={agent.agent} active={agent.state === "working"} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3 className="font-display text-base font-semibold tracking-tight text-paper">{name}</h3>
          <p className="text-xs tabular-nums text-steel">{agentCount(agent)}</p>
        </div>
        <Badge tone={pill.tone} dot={agent.state === "working"}>
          {pill.label}
        </Badge>
      </header>

      {holds.length > 0 ? (
        <ul aria-label={t("{name}: what is held up", { name })} className="flex flex-col gap-1">
          {holds.map((hold) => (
            <li key={hold} className="text-xs leading-relaxed text-amber-200">
              {hold}
            </li>
          ))}
        </ul>
      ) : null}

      {agent.outputs.length === 0 ? (
        <p className="border-t border-line pt-3 text-sm text-steel">{t("Nothing finished yet.")}</p>
      ) : (
        <>
          <ol
            id={listId}
            aria-label={t("{name}: finished work", { name })}
            className="flex flex-col divide-y divide-line border-t border-line"
          >
            {outputs.map((output) => (
              <li key={output.taskId} className="flex flex-col gap-0.5 py-2.5 last:pb-0">
                <p className="text-sm leading-snug text-paper">
                  {output.postRef ? (
                    <span className="me-2 text-xs font-semibold tabular-nums text-steel">
                      {output.postRef}
                    </span>
                  ) : null}
                  <span className="font-medium">{tMessage(output.title)}</span>
                </p>
                {output.detail ? (
                  <p dir="auto" className="text-xs leading-relaxed break-words text-steel">
                    {outputDetail(output.detail)}
                  </p>
                ) : null}
              </li>
            ))}
          </ol>
          {agent.outputs.length > OUTPUTS_SHOWN ? (
            <button
              type="button"
              aria-expanded={all}
              aria-controls={listId}
              onClick={() => setAll((shown) => !shown)}
              className="w-fit rounded-md text-xs font-medium text-steel underline decoration-steel/40 underline-offset-4 transition-colors duration-200 hover:text-paper"
            >
              {all
                ? t("Show the first {count}", { count: OUTPUTS_SHOWN })
                : t("Show all {count}", { count: agent.outputs.length })}
            </button>
          ) : null}
        </>
      )}
    </article>
  );
}

function Decisions({ decisions }: { decisions: CampaignDecisions }) {
  const groups = decisionGroups(decisions);
  return (
    <Panel title={t("Decisions on record")}>
      {groups.length === 0 ? (
        <p className="text-sm text-steel">{t("Nothing recorded yet.")}</p>
      ) : (
        <div className="flex flex-col divide-y divide-line">
          {groups.map((group) => (
            <section
              key={group.id}
              aria-label={group.title}
              className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0"
            >
              <h4 className="text-sm font-medium text-paper">{group.title}</h4>
              <ul className="flex flex-col gap-1.5">
                {group.items.map((item, index) => (
                  <li
                    key={`${item.postRef ?? ""}:${index}`}
                    className="text-sm leading-relaxed text-steel"
                  >
                    {item.postRef ? (
                      <span className="me-2 text-xs font-semibold tabular-nums text-paper/80">
                        {item.postRef}
                      </span>
                    ) : null}
                    <span dir="auto" className="break-words">
                      {item.text}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </Panel>
  );
}
