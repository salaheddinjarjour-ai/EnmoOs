"use client";

import { rich, t } from "@/i18n";
import { useMemo } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { RelativeTime } from "@/components/ui/time";
import { useClients } from "@/hooks/useClients";
import { useTeamActivity } from "@/hooks/useTeamActivity";
import { errorMessage } from "@/lib/api";
import {
  CURRENT_WORK_EMPTY,
  CURRENT_WORK_ID,
  CURRENT_WORK_POLL_MS,
  currentWork,
  needsSomeone,
  workLine,
} from "./current-work-model";

/*
 * The campaigns whose agents have work in hand right now (milestone 8), from the live task list
 * the Map reads too, read again every 15 seconds (the Map, when open, every 1.5): which agents are
 * at work, what waits its turn or a render, and what needs a person, with when an agent last
 * moved and the two views of the campaign page that show the agents (Agents, Activity). Nothing
 * shows until the list of active clients is known, so an archived client's work never slips in.
 */

export function CurrentWork() {
  const activity = useTeamActivity({}, { pollMs: CURRENT_WORK_POLL_MS });
  const clients = useClients();
  const active = useMemo(
    () => (clients.data ? new Set(clients.data.map((client) => client.id)) : null),
    [clients.data],
  );
  const failed = (activity.isError && !activity.data) || (clients.isError && !clients.data);
  const rows = active ? currentWork(activity.data?.tasks ?? [], active) : [];
  return (
    <section
      id={CURRENT_WORK_ID}
      aria-labelledby="current-work-heading"
      className="mb-10 scroll-mt-[calc(var(--shell-top)+2rem)]"
    >
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="current-work-heading" className="text-xs font-medium text-steel">
          {t("Current work")}
        </h2>
        <p className="text-xs text-steel">{t("Campaigns with agents at work")}</p>
      </div>
      {failed ? (
        <div className="flex flex-col items-start gap-3">
          <FormAlert>{errorMessage(activity.isError ? activity.error : clients.error)}</FormAlert>
          <Button
            size="sm"
            onClick={() => {
              if (activity.isError) void activity.refetch();
              if (clients.isError) void clients.refetch();
            }}
          >
            {t("Try again")}
          </Button>
        </div>
      ) : activity.isPending || active === null ? (
        <LoadingRegion label={t("Loading the current work")}>
          <Skeleton className="h-16 w-full rounded-2xl" />
        </LoadingRegion>
      ) : rows.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line px-4 py-4 text-sm leading-relaxed text-steel">
          {CURRENT_WORK_EMPTY}
        </p>
      ) : (
        <ul
          aria-label={t("Campaigns with agents at work")}
          className="flex flex-col divide-y divide-line rounded-2xl border border-line bg-panel"
        >
          {rows.map((row) => (
            <li
              key={row.id}
              aria-label={row.name}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3"
            >
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-2">
                  <span dir="auto" className="text-sm font-medium break-words text-paper">
                    {row.name}
                  </span>
                  {needsSomeone(row) ? <Badge tone="warning">{t("Needs someone")}</Badge> : null}
                </span>
                <span className="text-xs text-steel">
                  {rich("{detail}{workLine} · an agent last moved {time}", {
                    detail: row.clientName ? (
                      <>
                        <span dir="auto">{row.clientName}</span>
                        {" · "}
                      </>
                    ) : null,
                    workLine: workLine(row),
                    time: <RelativeTime iso={row.lastActivity} />,
                  })}
                </span>
              </span>
              <span className="flex flex-wrap items-center gap-2">
                <ButtonLink
                  href={row.agentsHref}
                  size="sm"
                  aria-label={t("Agents: {row}", { row: row.name })}
                >
                  {t("Agents")}
                </ButtonLink>
                <ButtonLink
                  href={row.activityHref}
                  size="sm"
                  variant="ghost"
                  aria-label={t("Activity: {row}", { row: row.name })}
                >
                  {t("Activity")}
                </ButtonLink>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
