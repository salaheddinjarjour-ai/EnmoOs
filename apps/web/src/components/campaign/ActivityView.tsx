"use client";

import { rich, t, tMessage } from "@/i18n";
import type {
  ActivityEventDto,
  CampaignResultsResponse,
  PostDto,
  TaskGraphDto,
} from "@enmo/shared";
import { AGENT_LABEL } from "@/i18n/shared";
import type { UseQueryResult } from "@tanstack/react-query";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { AgentAvatar } from "@/components/agent/AgentAvatar";
import { useAgentActivity } from "@/components/agent-activity/AgentActivityProvider";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { FormAlert } from "@/components/ui/Field";
import { Skeleton } from "@/components/ui/Skeleton";
import { useCampaignActivity } from "@/hooks/useCampaignRecord";
import { errorMessage } from "@/lib/api";
import {
  activityDays,
  activityDetail,
  AGENT_STATE_PILL,
  durationText,
  humanGates,
  orderLine,
  productionSteps,
  recordOf,
  TRUNCATED_NOTE,
  whenOf,
  whoOf,
  type ActivityOrder,
} from "./campaign-view-model";
import { Panel, ViewTitle } from "./parts";

/*
 * What happened in the campaign, from GET /campaigns/:id/activity: the brief, each plan, each
 * task's start and finish, each render and each approval, as the system recorded them. Above the
 * list: who is working (each agent's state, from the results), the order the plan runs its work
 * in, and where the people's decisions stand. Choosing an event shows it in full beside the list
 * (below it on a phone), and an event with a task behind it opens that task's full record, where
 * its attempts are. No model reasoning is shown here: this is the record, not a narration.
 */

export function ActivityView({
  campaignId,
  results,
  graph,
  posts,
}: {
  campaignId: string;
  results: UseQueryResult<CampaignResultsResponse>;
  /** The campaign's newest plan, once loaded; null without one. */
  graph: TaskGraphDto | null;
  posts: readonly PostDto[] | undefined;
}) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="@container flex flex-col gap-5">
      <ViewTitle id={titleId} title={t("Activity")}>
        {t(
          "Only what the system recorded: tasks, plans, renders and approvals. Nothing here is written for show.",
        )}
      </ViewTitle>
      <WhoIsWorking results={results} graph={graph} posts={posts} />
      <WhatHappened campaignId={campaignId} />
    </section>
  );
}

function WhoIsWorking({
  results,
  graph,
  posts,
}: {
  results: UseQueryResult<CampaignResultsResponse>;
  graph: TaskGraphDto | null;
  posts: readonly PostDto[] | undefined;
}) {
  const order = graph ? orderLine(productionSteps(graph.nodes)) : "";
  const gates = humanGates(graph, posts);
  return (
    <Panel title={t("Who is working")}>
      {results.isPending ? (
        <Skeleton className="h-16 w-full" />
      ) : results.isError ? (
        <p className="text-sm text-steel">
          {t("The agents' states couldn't be loaded: {error}", {
            error: errorMessage(results.error),
          })}
        </p>
      ) : results.data.agents.length === 0 ? (
        <p className="text-sm text-steel">
          {results.data.started
            ? t("No agent has a task on record yet.")
            : t("Nobody yet: the agents start once the plan is approved.")}
        </p>
      ) : (
        <ul
          aria-label={t("Agents")}
          className="grid grid-cols-1 gap-2.5 @md:grid-cols-2 @3xl:grid-cols-3"
        >
          {results.data.agents.map((agent) => {
            const pill = AGENT_STATE_PILL[agent.state];
            return (
              <li
                key={agent.agent}
                className="flex min-w-0 items-center gap-3 rounded-xl border border-line px-3 py-2.5"
              >
                <AgentAvatar agent={agent.agent} size="sm" active={agent.state === "working"} />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <p className="truncate text-sm font-medium text-paper">
                    {AGENT_LABEL[agent.agent]}
                  </p>
                  <p className="text-xs tabular-nums text-steel">
                    {rich("{done} of {total} done", { done: agent.done, total: agent.total })}
                  </p>
                </div>
                <Badge tone={pill.tone} dot={agent.state === "working"}>
                  {pill.label}
                </Badge>
              </li>
            );
          })}
        </ul>
      )}
      <dl className="grid grid-cols-1 gap-x-8 gap-y-3 border-t border-line pt-3 @2xl:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1">
          <dt className="text-xs font-medium text-steel">{t("Order of work")}</dt>
          <dd className="text-sm leading-relaxed text-paper/90">
            {order || t("Set by the plan, once there is one")}
          </dd>
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <dt className="text-xs font-medium text-steel">{t("Where people decide")}</dt>
          <dd>
            <ul className="flex flex-col gap-0.5">
              {gates.map((gate) => (
                <li key={gate} className="text-sm leading-relaxed text-paper/90">
                  {gate}
                </li>
              ))}
            </ul>
          </dd>
        </div>
      </dl>
    </Panel>
  );
}

function WhatHappened({ campaignId }: { campaignId: string }) {
  const activity = useCampaignActivity(campaignId);
  const [order, setOrder] = useState<ActivityOrder>("newest");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  const events = activity.data?.events ?? [];
  const days = activityDays(events, order);
  const selected = events.find((event) => event.id === selectedId) ?? null;

  function select(event: ActivityEventDto) {
    setSelectedId(event.id);
    // On a phone the details sit under the list: bring them into view when they aren't.
    requestAnimationFrame(() => {
      const box = panel.current?.getBoundingClientRect();
      if (box && (box.top > window.innerHeight - 96 || box.bottom < 0)) {
        panel.current?.scrollIntoView({ block: "start", behavior: "smooth" });
      }
    });
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const rows = [
      ...(list.current?.querySelectorAll<HTMLButtonElement>("button[data-event]") ?? []),
    ];
    const at = rows.findIndex((row) => row === document.activeElement);
    if (at < 0) return;
    const next = rows[at + (event.key === "ArrowDown" ? 1 : -1)];
    if (!next) return;
    event.preventDefault();
    next.focus();
  }

  return (
    <div className="grid grid-cols-1 gap-5 @3xl:grid-cols-[minmax(0,1fr)_19rem] @3xl:items-start">
      <Panel
        title={t("What happened")}
        aside={
          events.length > 1 ? (
            <div role="group" aria-label={t("Order")} className="flex gap-1">
              {(["newest", "oldest"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={order === value}
                  onClick={() => setOrder(value)}
                  className={cx(
                    "h-8 rounded-full border px-3 pointer-coarse:h-10 text-xs font-medium transition-colors duration-200",
                    order === value
                      ? "border-line-strong bg-raised text-paper"
                      : "border-transparent text-steel hover:bg-raised hover:text-paper",
                  )}
                >
                  {value === "newest" ? t("Newest first") : t("Oldest first")}
                </button>
              ))}
            </div>
          ) : null
        }
      >
        {activity.isPending ? (
          <div role="status" aria-live="polite" aria-busy="true" className="flex flex-col gap-2.5">
            <span className="sr-only">{t("Loading the activity")}</span>
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : activity.isError ? (
          <div className="flex flex-col items-start gap-3">
            <FormAlert>{errorMessage(activity.error)}</FormAlert>
            <Button size="sm" onClick={() => void activity.refetch()}>
              {t("Try again")}
            </Button>
          </div>
        ) : events.length === 0 ? (
          <p className="text-sm text-steel">{t("Nothing has happened yet.")}</p>
        ) : (
          <div ref={list} onKeyDown={onKeyDown} className="flex flex-col gap-4">
            {activity.data.truncated ? (
              <p className="text-xs font-medium text-steel">{TRUNCATED_NOTE}</p>
            ) : null}
            {days.map((day) => (
              <section key={day.key} aria-label={day.label} className="flex flex-col gap-1">
                <h4 className="flex items-center gap-3 text-xs font-medium text-steel">
                  <span className="shrink-0">{day.label}</span>
                  <span aria-hidden className="h-px flex-1 bg-line" />
                </h4>
                <ol
                  aria-label={t("Events on {day}", { day: day.label })}
                  className="-mx-2 flex flex-col"
                >
                  {day.rows.map(({ event, time, duration }) => {
                    const pressed = event.id === selectedId;
                    return (
                      <li key={event.id}>
                        <button
                          type="button"
                          data-event={event.id}
                          aria-pressed={pressed}
                          onClick={() => select(event)}
                          className={cx(
                            "grid w-full grid-cols-[4.25rem_minmax(0,1fr)] items-start gap-x-3 rounded-xl border px-2 py-2.5 text-start transition-colors duration-200",
                            pressed
                              ? "border-line-strong bg-raised"
                              : "border-transparent hover:bg-paper/[0.04]",
                          )}
                        >
                          <time
                            dateTime={event.at}
                            className="pt-0.5 text-xs tabular-nums text-steel"
                            suppressHydrationWarning
                          >
                            {time}
                          </time>
                          <span className="flex min-w-0 flex-col gap-1">
                            <span
                              dir="auto"
                              className="text-sm leading-snug font-medium break-words text-paper"
                            >
                              {tMessage(event.title)}
                            </span>
                            {event.detail ? (
                              <span
                                dir="auto"
                                className="line-clamp-2 text-xs leading-relaxed break-words text-steel"
                              >
                                {activityDetail(event)}
                              </span>
                            ) : null}
                            {event.standIn || duration ? (
                              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                {event.standIn ? (
                                  <Badge tone="warning">{t("Stand-in")}</Badge>
                                ) : null}
                                {duration ? (
                                  <span className="text-xs tabular-nums text-steel">
                                    {rich("took {duration}", { duration })}
                                  </span>
                                ) : null}
                              </span>
                            ) : null}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </section>
            ))}
          </div>
        )}
      </Panel>

      <div
        ref={panel}
        className="scroll-mt-[calc(var(--shell-top)+1rem)] @3xl:sticky @3xl:top-[calc(var(--shell-top)+1.5rem)]"
      >
        <Selected event={selected} />
      </div>
    </div>
  );
}

function Selected({ event }: { event: ActivityEventDto | null }) {
  const drawer = useAgentActivity();
  const record = event ? recordOf(event) : null;
  const duration = event ? durationText(event.durationMs) : null;
  return (
    <Panel title={t("Selected")}>
      {/* Always in the page, so the chosen event is read out when it changes. */}
      <div role="status" aria-live="polite" className="flex flex-col gap-3">
        {event ? (
          <>
            <div className="flex flex-col gap-1.5">
              <p dir="auto" className="text-sm leading-snug font-medium break-words text-paper">
                {tMessage(event.title)}
              </p>
              {event.detail ? (
                <p dir="auto" className="text-sm leading-relaxed break-words text-steel">
                  {activityDetail(event)}
                </p>
              ) : null}
              {event.standIn ? (
                <p>
                  <Badge tone="warning">{t("Stand-in")}</Badge>
                </p>
              ) : null}
            </div>
            <dl className="flex flex-col divide-y divide-line border-t border-line">
              {(
                [
                  [t("Who"), whoOf(event)],
                  [t("About##event"), event.postRef ?? t("The whole campaign")],
                  [t("When"), whenOf(event.at)],
                  ...(duration ? [[t("How long"), duration] as const] : []),
                ] as const
              ).map(([term, value]) => (
                <div key={term} className="flex items-baseline justify-between gap-4 py-2">
                  <dt className="shrink-0 text-xs font-medium text-steel">{term}</dt>
                  <dd dir="auto" className="min-w-0 text-app-end text-sm break-words text-paper/90">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </>
        ) : (
          <p className="text-sm leading-relaxed text-steel">
            {t("Choose an event in the list to see who it was, what it was about and when.")}
          </p>
        )}
      </div>
      {event && record && drawer ? (
        <div className="flex flex-col gap-2">
          <Button onClick={() => drawer.open(record.agent, record.taskId)}>
            {t("Open the full record")}
          </Button>
          <p className="text-xs leading-relaxed text-steel">
            {t("This line is the task's latest attempt. The full record lists every attempt.")}
          </p>
        </div>
      ) : null}
    </Panel>
  );
}
