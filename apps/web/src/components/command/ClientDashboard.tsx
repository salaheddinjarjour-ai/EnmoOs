"use client";

import { t } from "@/i18n";
import type { ClientDto } from "@enmo/shared";
import type { ReactNode } from "react";
import { AlertsPanel } from "@/components/dashboard/AlertsPanel";
import { GrowthTiles, WeeklyScoreCard } from "@/components/dashboard/GrowthTiles";
import { hasGrowthHistory } from "@/components/dashboard/growth-model";
import { LearningsFeed } from "@/components/dashboard/LearningsFeed";
import { PipelineKanban } from "@/components/kanban/PipelineKanban";
import { Button } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { useGrowth, useLearnings, usePipeline } from "@/hooks/useDashboard";
import { errorMessage } from "@/lib/api";
import { BeforeBoardList } from "./BeforeBoardList";
import type { BeforeBoardRow } from "./command-model";

/*
 * One Overview tab, for a client or all of them (MASTER_PLAN §03): alerts, the campaigns not
 * on the board yet, then growth (the North Star tiles, the weekly score against the baseline, and
 * the learnings feed beside it), then the pipeline board. A client with nothing on the board and no
 * campaign in briefing or planning shows the caller's empty state (the idle Arsenal) under any
 * alerts, and its growth and learnings only once there is some history: a first campaign's intake
 * or plan can fail or wait on the budget before any post exists.
 */

export function ClientDashboard({
  client,
  clientNames,
  beforeBoard,
  empty,
}: {
  client?: Pick<ClientDto, "id" | "name">;
  /** The roster's names, for the all-clients learnings feed. */
  clientNames?: ReadonlyMap<string, string>;
  /** Its campaigns in briefing or planning; undefined while the campaigns load. */
  beforeBoard: readonly BeforeBoardRow[] | undefined;
  empty: ReactNode;
}) {
  const query = client ? { clientId: client.id } : {};
  const pipeline = usePipeline(query);
  const growth = useGrowth(query);
  const learnings = useLearnings(query);

  if (pipeline.isPending) {
    return (
      <LoadingRegion label={t("Loading the Overview")}>
        <Skeleton className="mb-6 h-14 w-full rounded-xl" />
        <div className="mb-6 grid grid-cols-4 gap-3">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-32 rounded-xl" />
          ))}
        </div>
        <div className="grid grid-cols-7 gap-3">
          {Array.from({ length: 7 }, (_, index) => (
            <Skeleton key={index} className="h-64 rounded-xl" />
          ))}
        </div>
      </LoadingRegion>
    );
  }
  if (pipeline.isError) {
    return (
      <div className="flex flex-col items-start gap-4">
        <FormAlert>{errorMessage(pipeline.error)}</FormAlert>
        <Button onClick={() => void pipeline.refetch()}>{t("Try again")}</Button>
      </div>
    );
  }

  const idle = pipeline.data.total === 0;
  const learned = (learnings.data?.pages[0]?.items.length ?? 0) > 0;
  const history = (growth.data ? hasGrowthHistory(growth.data) : false) || learned;

  return (
    <div className="flex flex-col gap-10">
      <AlertsPanel clientId={client?.id} hideWhenClear={idle} />
      {beforeBoard && beforeBoard.length > 0 ? (
        <BeforeBoardList rows={beforeBoard} showClient={!client} />
      ) : idle && beforeBoard ? (
        empty
      ) : null}
      {!idle || history ? (
        <section aria-label={t("Growth")} className="flex flex-col gap-4">
          <h2 className="font-display text-base font-medium tracking-tight text-paper">
            {t("Growth")}
          </h2>
          {growth.isPending ? (
            <LoadingRegion label={t("Loading growth")}>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {Array.from({ length: 4 }, (_, index) => (
                  <Skeleton key={index} className="h-32 rounded-xl" />
                ))}
              </div>
            </LoadingRegion>
          ) : growth.isError ? (
            <div className="flex flex-col items-start gap-3">
              <FormAlert>{errorMessage(growth.error)}</FormAlert>
              <Button size="sm" onClick={() => void growth.refetch()}>
                {t("Try again")}
              </Button>
            </div>
          ) : (
            <GrowthTiles growth={growth.data} />
          )}
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
            {growth.data ? <WeeklyScoreCard growth={growth.data} /> : null}
            <LearningsFeed client={client} clientNames={clientNames} />
          </div>
        </section>
      ) : null}
      {idle ? null : <PipelineKanban pipeline={pipeline.data} />}
    </div>
  );
}
