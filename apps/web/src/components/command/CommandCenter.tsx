"use client";

import { t } from "@/i18n";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { addDays, viewerToday } from "@/components/calendar/calendar-model";
import { LiveStatus } from "@/components/dashboard/LiveStatus";
import { PageHeader } from "@/components/shell/PageHeader";
import { Button } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { Tabs, type TabItem } from "@/components/ui/Tabs";
import { useApprovals } from "@/hooks/useApprovals";
import { useAssetList } from "@/hooks/useAssets";
import { useCalendar } from "@/hooks/useCalendar";
import { useCampaigns } from "@/hooks/useCampaigns";
import { useArchivedClientCount, useClients } from "@/hooks/useClients";
import { prefetchAllClientsDashboard, useDashboardAlerts } from "@/hooks/useDashboard";
import { usePosts } from "@/hooks/usePosts";
import { errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";
import { ArsenalIdle } from "./ArsenalIdle";
import { ClientDashboard } from "./ClientDashboard";
import { ClientStatusList } from "./ClientStatusList";
import {
  campaignsBeforeBoard,
  campaignsInFlight,
  settledRead,
  settledStatusRows,
  upcomingCounts,
} from "./command-model";
import { OverviewTiles } from "./OverviewTiles";
import { SystemNotice } from "./SystemNotice";

/*
 * Overview (MASTER_PLAN §03, UI revision R4–R7): the overview tiles, each client's status
 * beside the System card, then one tab for all clients and one per active client with alerts, the
 * campaigns not on the board yet, growth, learnings and the pipeline (folded to its stage counts
 * until opened). Picking a client in the status list opens its tab.
 */
export function CommandCenter() {
  const clients = useClients();
  const canAddClients = useCan("clients.write");
  const archivedCount = useArchivedClientCount(canAddClients && clients.data?.length === 0);
  const clientNames = useMemo(
    () => new Map((clients.data ?? []).map((client) => [client.id, client.name])),
    [clients.data],
  );

  const approvals = useApprovals();
  const today = viewerToday();
  const week = useCalendar({ from: today, to: addDays(today, 6) });
  const rendering = useAssetList({ inFlight: true });
  const alerts = useDashboardAlerts();
  const campaigns = useCampaigns();
  // Approved posts nobody has put on a day: the status row names them (S5-2).
  const approvedPosts = usePosts({ status: "APPROVED" });
  // The all-clients tab below waits for the clients; its reads needn't.
  const queryClient = useQueryClient();
  useEffect(() => prefetchAllClientsDashboard(queryClient), [queryClient]);

  const [tab, setTab] = useState("all");
  const tabsRef = useRef<HTMLDivElement>(null);
  const openClient = (clientId: string) => {
    setTab(clientId);
    tabsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // The campaigns the tile counts are the ones the board and the list beside it show.
  const inFlight = useMemo(
    () =>
      clients.data && campaigns.data
        ? campaignsInFlight(campaigns.data, new Set(clients.data.map((client) => client.id)))
        : undefined,
    [clients.data, campaigns.data],
  );
  const beforeBoard = useMemo(
    () =>
      inFlight
        ? campaignsBeforeBoard(inFlight, alerts.data ?? [])
        : campaigns.isError
          ? []
          : undefined,
    [inFlight, alerts.data, campaigns.isError],
  );

  const renderingTakes = rendering.data?.pages[0]?.items;
  const approved = approvedPosts.data;
  // The status rows wait for all their reads (one that failed with nothing counts as empty), so
  // they are drawn once. A failed refetch keeps its last data.
  const rows = useMemo(
    () =>
      settledStatusRows(settledRead({ data: clients.data, isError: clients.isError }), {
        approvals: settledRead({ data: approvals.data, isError: approvals.isError }),
        calendar: settledRead({ data: week.data?.items, isError: week.isError }),
        rendering: settledRead({ data: renderingTakes, isError: rendering.isError }),
        alerts: settledRead({ data: alerts.data, isError: alerts.isError }),
        campaigns: settledRead({ data: campaigns.data, isError: campaigns.isError }),
        approvedPosts: settledRead({ data: approved, isError: approvedPosts.isError }),
      }),
    [
      clients.isError,
      clients.data,
      approvals.isError,
      approvals.data,
      week.isError,
      week.data,
      rendering.isError,
      renderingTakes,
      alerts.isError,
      alerts.data,
      campaigns.isError,
      campaigns.data,
      approvedPosts.isError,
      approved,
    ],
  );

  return (
    <>
      <PageHeader hidden title={t("Overview")} actions={<LiveStatus />} />
      <OverviewTiles
        // A read that failed shows a dash (null), not a skeleton that never resolves.
        clients={clients.isError ? null : clients.data?.length}
        campaigns={inFlight?.length}
        waiting={
          approvals.isError ? null : approvals.data?.filter((request) => request.canDecide).length
        }
        upcoming={week.isError ? null : week.data ? upcomingCounts(week.data.items) : undefined}
        rendering={
          rendering.isError
            ? null
            : renderingTakes
              ? { count: renderingTakes.length, more: rendering.hasNextPage }
              : undefined
        }
      />
      <SystemNotice />
      <div className="mb-10">
        <ClientStatusList
          rows={rows ?? []}
          loading={rows === null}
          loadingRows={clients.data?.length}
          canAddClient={canAddClients}
          onOpen={openClient}
        />
      </div>

      <div ref={tabsRef} className="scroll-mt-[calc(var(--shell-top)+1rem)]">
        {clients.isPending ? (
          <LoadingRegion label={t("Loading clients")}>
            <div className="flex gap-3 border-b border-line pb-3">
              <Skeleton className="h-6 w-24" />
              <Skeleton className="h-6 w-28" />
              <Skeleton className="h-6 w-20" />
            </div>
            <Skeleton className="mt-8 h-96 w-full rounded-2xl" />
          </LoadingRegion>
        ) : clients.isError ? (
          <div className="flex flex-col items-start gap-4">
            <FormAlert>{errorMessage(clients.error)}</FormAlert>
            <Button onClick={() => void clients.refetch()}>{t("Try again")}</Button>
          </div>
        ) : (
          <Tabs
            label={t("Clients")}
            value={tab}
            onValueChange={setTab}
            items={[
              {
                id: "all",
                label: t("All clients"),
                content: (
                  <ClientDashboard
                    clientNames={clientNames}
                    beforeBoard={beforeBoard}
                    empty={
                      <ArsenalIdle
                        noActiveClients={
                          clients.data.length === 0 && archivedCount !== undefined
                            ? { archived: archivedCount }
                            : undefined
                        }
                      />
                    }
                  />
                ),
              },
              ...clients.data.map((client): TabItem => ({
                id: client.id,
                label: client.name,
                content: (
                  <ClientDashboard
                    client={client}
                    beforeBoard={beforeBoard?.filter((row) => row.client?.id === client.id)}
                    empty={<ArsenalIdle client={client} />}
                  />
                ),
              })),
            ]}
          />
        )}
      </div>
    </>
  );
}
