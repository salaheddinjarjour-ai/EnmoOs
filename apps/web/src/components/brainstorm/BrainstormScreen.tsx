"use client";

import type { BrainstormKind } from "@enmo/shared";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { ClientRail } from "@/components/clients/ClientRail";
import { PageHeader } from "@/components/shell/PageHeader";
import { Button, ButtonLink } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormAlert } from "@/components/ui/Field";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { useBrainstormItems } from "@/hooks/useBrainstorm";
import { useClients } from "@/hooks/useClients";
import { errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";
import { briefHandoffHref, setBriefHandoff } from "@/lib/brief-handoff";
import { clientIdFromParams } from "@/lib/client-param";
import { BrainstormCard } from "./BrainstormCard";
import { BrainstormComposer } from "./BrainstormComposer";
import {
  boardSearch,
  briefTarget,
  briefTextFromItems,
  KIND_FILTERS,
  kindFromParam,
} from "./brainstorm-model";

/*
 * Brainstorm (Phase 2, unit C): a notebook per client for what the team collects, links with their
 * preview, notes, images and voice notes. Pick a client on the left (or see everyone's), add to
 * it, filter by kind; pinned cards come first. Choose cards and "Turn into a brief" opens the
 * Brief for that client with the cards listed in the composer. The address carries the client and
 * the kind, so a link can open one client's notebook.
 */

const GRID = "grid gap-4 sm:grid-cols-2 2xl:grid-cols-3";

export function BrainstormScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const clients = useClients();
  const canWrite = useCan("brainstorm.write");
  const canBrief = useCan("campaigns.create");
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [showPutAway, setShowPutAway] = useState(false);

  const roster = useMemo(() => clients.data ?? [], [clients.data]);
  const requested = clientIdFromParams(params);
  // A client that is gone (or archived) in the address is the same as none: everyone's notebook.
  const client = roster.find((item) => item.id === requested) ?? null;
  const clientId = client?.id ?? null;
  const kind = kindFromParam(params.get("kind"));

  const board = useBrainstormItems({
    ...(clientId ? { clientId } : {}),
    ...(kind ? { kind } : {}),
    includeArchived: showPutAway,
  });
  const items = useMemo(() => board.data?.pages.flatMap((page) => page.items) ?? [], [board.data]);
  const picked = items.filter((item) => chosen.has(item.id));
  const target = briefTarget(picked);

  function show(next: { clientId: string | null; kind: BrainstormKind | null }) {
    setChosen(new Set());
    router.replace(`${pathname}${boardSearch(next.clientId, next.kind)}`, { scroll: false });
  }

  function toggle(id: string) {
    setChosen((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  function startBrief() {
    if (!target.ok) return;
    setBriefHandoff({
      clientId: target.clientId,
      text: briefTextFromItems(target.clientName, picked),
    });
    router.push(briefHandoffHref(target.clientId));
  }

  if (clients.isSuccess && roster.length === 0) {
    return (
      <>
        <PageHeader hidden title="Brainstorm" />
        <EmptyState
          title="No clients yet."
          description="Brainstorm is a notebook for each client's ideas. Add a client first, then collect links, notes, images and voice notes for it."
          action={
            <ButtonLink href="/clients" variant="primary" size="lg">
              Add a client
            </ButtonLink>
          }
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        hidden
        title="Brainstorm"
        description="A notebook for each client's ideas: links, notes, images and voice notes the whole team can add to and turn into a brief."
      />
      <div className="grid gap-6 lg:grid-cols-[13.5rem_minmax(0,1fr)] lg:gap-10">
        <ClientRail
          clients={roster}
          loading={clients.isPending}
          picked={clientId}
          onPick={(id) => show({ clientId: id, kind })}
          postCounts={false}
        />

        <div className="min-w-0">
          {canWrite ? (
            <BrainstormComposer clientId={clientId} clientName={client?.name ?? null} />
          ) : null}

          <div className="mb-5 flex flex-wrap items-center gap-3">
            <div
              role="group"
              aria-label="Show"
              className="flex gap-1 overflow-x-auto rounded-full border border-line bg-panel p-1"
            >
              {KIND_FILTERS.map((filter) => (
                <button
                  key={filter.label}
                  type="button"
                  aria-pressed={kind === filter.kind}
                  onClick={() => show({ clientId, kind: filter.kind })}
                  className={cx(
                    "h-8 shrink-0 rounded-full px-3.5 text-[13px] font-medium transition-colors duration-200",
                    kind === filter.kind
                      ? "bg-paper text-void"
                      : "text-steel hover:bg-paper/[0.05] hover:text-paper",
                  )}
                >
                  {filter.label}
                </button>
              ))}
            </div>
            <Button
              size="sm"
              variant="ghost"
              aria-pressed={showPutAway}
              onClick={() => setShowPutAway((on) => !on)}
            >
              {showPutAway ? "Hide put-away cards" : "Show put-away cards"}
            </Button>
          </div>

          {picked.length > 0 ? (
            <div
              role="region"
              aria-label="Chosen cards"
              className="sticky top-2 z-10 mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-panel p-3"
            >
              <span className="text-sm text-paper">
                {picked.length} {picked.length === 1 ? "card" : "cards"} chosen
              </span>
              {canBrief ? (
                <Button size="sm" variant="primary" disabled={!target.ok} onClick={startBrief}>
                  Turn into a brief
                </Button>
              ) : null}
              <Button size="sm" variant="ghost" onClick={() => setChosen(new Set())}>
                Clear
              </Button>
              {!target.ok ? <span className="text-xs text-steel">{target.reason}</span> : null}
            </div>
          ) : null}

          {board.isPending ? (
            <LoadingRegion label="Loading the notebook">
              <div className={GRID}>
                {Array.from({ length: 6 }, (_, index) => (
                  <Skeleton key={index} className="h-48 w-full rounded-xl" />
                ))}
              </div>
            </LoadingRegion>
          ) : board.isError ? (
            <div className="flex flex-col items-start gap-4">
              <FormAlert>{errorMessage(board.error)}</FormAlert>
              <Button onClick={() => void board.refetch()}>Try again</Button>
            </div>
          ) : items.length === 0 ? (
            <EmptyState
              title={
                kind
                  ? "Nothing of that kind yet."
                  : client
                    ? `Nothing in ${client.name}'s notebook yet.`
                    : "Nothing saved yet."
              }
              description={
                client
                  ? "Add a note, paste a link, or record a voice note above."
                  : "Ideas saved in any client's notebook show up here, pinned ones first."
              }
            />
          ) : (
            <>
              <ul className={cx(GRID, board.isPlaceholderData && "opacity-60")}>
                {items.map((item) => (
                  <BrainstormCard
                    key={item.id}
                    item={item}
                    selected={chosen.has(item.id)}
                    onToggleSelect={() => toggle(item.id)}
                    showClient={clientId === null}
                    canWrite={canWrite}
                  />
                ))}
              </ul>
              {board.hasNextPage ? (
                <div className="mt-6 flex justify-center">
                  <Button
                    variant="secondary"
                    loading={board.isFetchingNextPage}
                    onClick={() => void board.fetchNextPage()}
                  >
                    Show more
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
    </>
  );
}
