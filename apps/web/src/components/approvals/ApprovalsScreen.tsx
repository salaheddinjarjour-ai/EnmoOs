"use client";

import { rich, t } from "@/i18n";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/shell/PageHeader";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormAlert } from "@/components/ui/Field";
import { Name } from "@/components/ui/Name";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { Tabs } from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/Toast";
import { UserText } from "@/components/ui/UserText";
import { useApprovals, useApproveAll } from "@/hooks/useApprovals";
import { useCampaigns } from "@/hooks/useCampaigns";
import { useClients } from "@/hooks/useClients";
import { errorMessage } from "@/lib/api";
import { useCan, useSession } from "@/lib/auth";
import { withoutClient } from "@/lib/client-param";
import { useStaleClient } from "@/lib/current-client";
import { ApprovalFilters } from "./ApprovalFilters";
import { ApprovalTile } from "./ApprovalTile";
import { PlansPanel } from "./PlansPanel";
import { planRows } from "./plans-model";
import {
  approvalsScope,
  approvalsSearch,
  approveAllNotice,
  batchTitle,
  filtersFromSearchParams,
  hasFilters,
  keepSelectable,
  NO_FILTERS,
  selectableIds,
  toApprovalListQuery,
  type ApprovalFilters as Filters,
} from "./approvals-model";

/*
 * The Approvals Queue (MASTER_PLAN §03): everything waiting on a human, across all clients, newest
 * first, filtered by client, platform and campaign (kept in the address). Each thumbnail approves
 * or requests changes on its own; rounds the viewer decides can also be selected and approved
 * together, after a confirmation, as one logged approve-all (MANAGER+, never skipping a chain
 * step). Nothing publishes without passing the chain.
 *
 * A second tab holds the plans (UI revision R21): approve a proposed one or ask for changes, and
 * ask for more on a running one, without digging through The Brief. The tab is in the address
 * (`?tab=plans`).
 */

const GRID_CLASS = "grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3";

/** The page description for a tab, naming the client when the filter picked one. */
function tabDescription(tab: "posts" | "plans", scope: string): string {
  return tab === "plans"
    ? t(
        "Campaign plans waiting for approval, {scope}, and running ones you can ask more of. Nothing is generated until a plan is approved.",
        { scope },
      )
    : t(
        "Posts waiting for sign-off, {scope}, newest first. Approve them one at a time, or select several and approve them together.",
        { scope },
      );
}

export function ApprovalsScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const toast = useToast();
  const { user } = useSession();
  const clients = useClients();
  const requested = useMemo(() => filtersFromSearchParams(params), [params]);
  // A client archived or gone since the link was made is no filter: the queue is every client's,
  // as the page says, and the address drops it (once a fresh clients list confirms it).
  const staleClient = useStaleClient(requested.clientId);
  const filters = useMemo(
    () => (staleClient ? { ...requested, clientId: null } : requested),
    [requested, staleClient],
  );
  useEffect(() => {
    if (staleClient)
      router.replace(`${pathname}${withoutClient(params.toString())}`, { scroll: false });
  }, [staleClient, params, pathname, router]);
  const approvals = useApprovals(toApprovalListQuery(filters));
  const campaigns = useCampaigns();
  const canBatch = useCan("approvals.approveAll");
  const canBrief = useCan("campaigns.create");
  const approveAll = useApproveAll();
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [confirming, setConfirming] = useState(false);

  const requests = useMemo(() => approvals.data ?? [], [approvals.data]);
  const mine = useMemo(() => (canBatch ? selectableIds(requests) : []), [canBatch, requests]);
  // Rounds that left the queue (or stopped waiting on the viewer) drop out of the selection.
  const selected = keepSelectable(chosen, requests);
  const selectedRequests = requests.filter((request) => selected.has(request.id));
  const allMineSelected = mine.length > 0 && mine.every((id) => selected.has(id));
  const waitingOnMe = requests.filter((request) => request.canDecide).length;
  const tab = params.get("tab") === "plans" ? "plans" : "posts";
  const waitingPlans = planRows(campaigns.data ?? [], filters.clientId).filter(
    (row) => row.waiting,
  ).length;

  function showTab(id: string) {
    const next = new URLSearchParams(params);
    if (id === "plans") next.set("tab", "plans");
    else next.delete("tab");
    const search = next.toString();
    router.replace(`${pathname}${search ? `?${search}` : ""}`, { scroll: false });
  }

  const setFilters = (next: Filters) => {
    setChosen(new Set());
    router.replace(`${pathname}${approvalsSearch(next)}`, { scroll: false });
  };

  function toggle(id: string, on: boolean) {
    setChosen((current) => {
      const next = new Set(keepSelectable(current, requests));
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function approveSelected() {
    approveAll.mutate([...selected], {
      onSuccess: (result) => {
        setConfirming(false);
        setChosen(new Set());
        const notice = approveAllNotice(result);
        toast.success(
          notice.title,
          <>
            {notice.detail
              ? rich("{detail} Logged to the audit trail as one approve-all by {user}.", {
                  detail: notice.detail,
                  user: <Name>{user.name}</Name>,
                })
              : rich("Logged to the audit trail as one approve-all by {user}.", {
                  user: <Name>{user.name}</Name>,
                })}
          </>,
        );
      },
    });
  }

  return (
    <>
      <PageHeader
        hidden
        title={t("Approvals")}
        description={tabDescription(
          tab,
          approvalsScope(
            (filters.clientId &&
              clients.data?.find((client) => client.id === filters.clientId)?.name) ||
              null,
          ),
        )}
      />

      <Tabs
        label={t("Approvals")}
        value={tab}
        onValueChange={showTab}
        items={[
          {
            id: "posts",
            label: t("Posts"),
            badge: waitingOnMe > 0 ? <TabCount count={waitingOnMe} /> : undefined,
            content: (
              <>
                <div className="mb-4 flex flex-wrap items-end justify-between gap-x-4 gap-y-2 sm:mb-6">
                  <ApprovalFilters
                    filters={filters}
                    onChange={setFilters}
                    campaigns={campaigns.data ?? []}
                  />
                  {mine.length > 0 ? (
                    <Checkbox
                      label={t("Select all {count} waiting on you", { count: mine.length })}
                      checked={allMineSelected}
                      onChange={(event) => setChosen(new Set(event.target.checked ? mine : []))}
                      className="sm:mb-2.5"
                    />
                  ) : null}
                </div>

                {approvals.isPending ? (
                  <LoadingRegion label={t("Loading approvals")}>
                    <div className={GRID_CLASS}>
                      {Array.from({ length: 6 }, (_, index) => (
                        <Skeleton key={index} className="h-52 w-full rounded-xl" />
                      ))}
                    </div>
                  </LoadingRegion>
                ) : approvals.isError ? (
                  <div className="flex flex-col items-start gap-4">
                    <FormAlert>{errorMessage(approvals.error)}</FormAlert>
                    <Button onClick={() => void approvals.refetch()}>{t("Try again")}</Button>
                  </div>
                ) : requests.length === 0 && !hasFilters(filters) ? (
                  <EmptyState
                    title={t("Nothing to approve.")}
                    description={t(
                      "Posts appear here with their preview and caption once the Manager has checked them.",
                    )}
                    action={
                      canBrief ? (
                        <ButtonLink href="/brief" variant="primary" size="lg">
                          {t("Make something")}
                        </ButtonLink>
                      ) : null
                    }
                  />
                ) : requests.length === 0 ? (
                  <div className="flex flex-col items-center gap-4 py-16 text-center">
                    <p className="text-sm text-steel">
                      {t("Nothing waiting for approval matches these filters.")}
                    </p>
                    <Button size="sm" onClick={() => setFilters(NO_FILTERS)}>
                      {t("Clear filters")}
                    </Button>
                  </div>
                ) : (
                  <>
                    <p className="mb-4 text-xs text-steel font-medium">
                      {rich("{count} waiting · {waitingOnMe} on you", {
                        count: requests.length,
                        waitingOnMe,
                      })}
                    </p>
                    <ul aria-label={t("Waiting for approval")} className={GRID_CLASS}>
                      {requests.map((request) => (
                        // Keyed by the post: an edit from the tile's drawer closes the round
                        // and opens the next, and the tile (drawer and all) stays mounted.
                        <ApprovalTile
                          key={request.postId}
                          request={request}
                          viewerId={user.id}
                          selectable={canBatch && mine.includes(request.id)}
                          selected={selected.has(request.id)}
                          onSelectedChange={(on) => toggle(request.id, on)}
                        />
                      ))}
                    </ul>
                  </>
                )}

                {selected.size > 0 ? (
                  <div
                    role="region"
                    aria-label={t("Batch approve")}
                    className="sticky bottom-[calc(var(--shell-bottom)+0.75rem)] z-20 mt-8 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel/95 px-4 py-3 shadow-[0_24px_60px_-30px_rgb(0_0_0/0.9)] backdrop-blur"
                  >
                    <p className="flex items-center gap-3 text-sm text-paper/90">
                      <span>
                        {rich("{count} selected", {
                          count: <span className="tabular-nums text-paper">{selected.size}</span>,
                        })}
                      </span>
                      <Button size="sm" variant="ghost" onClick={() => setChosen(new Set())}>
                        {t("Clear")}
                      </Button>
                    </p>
                    <Button variant="primary" size="sm" onClick={() => setConfirming(true)}>
                      {rich("Approve selected ({count})", { count: selected.size })}
                    </Button>
                  </div>
                ) : null}
              </>
            ),
          },
          {
            id: "plans",
            label: t("Plans"),
            badge: waitingPlans > 0 ? <TabCount count={waitingPlans} /> : undefined,
            content: <PlansPanel clientId={filters.clientId} />,
          },
        ]}
      />

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        tone="primary"
        title={batchTitle(selectedRequests)}
        description={
          <>
            {rich(
              "Your step of the approval chain is approved on each selected post. It's logged to the audit trail as one approve-all by {user}. A post whose chain has later steps, or whose step needs another signature, waits for them; the rest go to the Publisher to be scheduled.",
              { user: <UserText>{user.name}</UserText> },
            )}
          </>
        }
        confirmLabel={t("Approve {count}", { count: selected.size })}
        pending={approveAll.isPending}
        error={approveAll.isError ? errorMessage(approveAll.error) : null}
        onConfirm={approveSelected}
      />
    </>
  );
}

function TabCount({ count }: { count: number }) {
  return (
    <span className="ms-1.5 rounded-full bg-paper/[0.08] px-1.5 text-xs tabular-nums text-steel">
      {count}
    </span>
  );
}
