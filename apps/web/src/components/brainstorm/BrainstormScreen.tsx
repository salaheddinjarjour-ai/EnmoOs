"use client";

import { rich, t, tPlural } from "@/i18n";
import type { BrainstormKind } from "@enmo/shared";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { PageHeader } from "@/components/shell/PageHeader";
import { Button, ButtonLink } from "@/components/ui/Button";
import { UserText } from "@/components/ui/UserText";
import { cx } from "@/components/ui/cx";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormAlert } from "@/components/ui/Field";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { useBrainstormItems } from "@/hooks/useBrainstorm";
import { useClients } from "@/hooks/useClients";
import { errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";
import { briefHandoffHref, setBriefHandoff } from "@/lib/brief-handoff";
import { clientIdFromParams, withoutClient } from "@/lib/client-param";
import { useStaleClient } from "@/lib/current-client";
import { BrainstormCard } from "./BrainstormCard";
import { BrainstormComposer } from "./BrainstormComposer";
import {
  boardSearch,
  briefTarget,
  briefTextFromItems,
  CHOOSE_CLIENT_TO_CAPTURE,
  ideaFlow,
  KIND_FILTERS,
  kindFromParam,
} from "./brainstorm-model";

/*
 * Brainstorm (Phase 2, unit C; full experience plan, milestone 8): the ideas the team collects for
 * a client, links with their preview, notes, images and voice notes. It works on the client in the
 * client bar, like every other client screen: "Capture an idea" comes first, then that client's
 * saved ideas, filtered by kind, pinned ones first. With no client chosen it shows every client's
 * ideas, each saying whose it is, and asks for a client in the bar before capturing. Choose ideas
 * and "Turn into a brief" opens that client's Brief with them in the composer, sent only when the
 * person sends it. The address carries the client and the kind.
 */

const GRID = "grid grid-cols-1 gap-4 sm:grid-cols-2 2xl:grid-cols-3";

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
  // A client archived or gone since the link was made: the address lets go of it (everyone's).
  const staleClient = useStaleClient(requested);
  useEffect(() => {
    if (staleClient) {
      router.replace(`${pathname}${withoutClient(params.toString())}`, { scroll: false });
    }
  }, [staleClient, params, pathname, router]);
  const client = roster.find((item) => item.id === requested) ?? null;
  const clientId = client?.id ?? null;
  const kind = kindFromParam(params.get("kind"));

  // What was chosen for one client's brief is not carried to another's.
  const [shownClient, setShownClient] = useState(clientId);
  if (shownClient !== clientId) {
    setShownClient(clientId);
    setChosen(new Set());
  }

  const board = useBrainstormItems({
    ...(clientId ? { clientId } : {}),
    ...(kind ? { kind } : {}),
    includeArchived: showPutAway,
  });
  const items = useMemo(() => board.data?.pages.flatMap((page) => page.items) ?? [], [board.data]);
  const picked = items.filter((item) => chosen.has(item.id));
  const target = briefTarget(picked);

  function filter(next: BrainstormKind | null) {
    setChosen(new Set());
    router.replace(`${pathname}${boardSearch(clientId, next)}`, { scroll: false });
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
    briefFrom(target.clientId, target.clientName, picked);
  }

  /** The ideas go to their client's Brief as the composer's text, sent only when the person does. */
  function briefFrom(clientId: string, clientName: string, from: typeof picked) {
    setBriefHandoff({ clientId, text: briefTextFromItems(clientName, from) });
    router.push(briefHandoffHref(clientId));
  }

  if (clients.isSuccess && roster.length === 0) {
    return (
      <>
        <PageHeader hidden title={t("Brainstorm")} />
        <EmptyState
          title={t("No clients yet.")}
          description={t(
            "Brainstorm keeps each client's ideas. Add a client first, then collect links, notes, images and voice notes for it.",
          )}
          action={
            <ButtonLink href="/clients" variant="primary" size="lg">
              {t("Add a client")}
            </ButtonLink>
          }
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        hidden={client === null}
        eyebrow={
          client ? (
            <span className="max-lg:hidden">
              {rich("{client} / Brief", { client: <span dir="auto">{client.name}</span> })}
            </span>
          ) : undefined
        }
        title={t("Brainstorm")}
        description={
          client
            ? t("Save rough ideas for this client, then turn the promising ones into a brief.")
            : t("Every client's saved ideas. Choose a client in the bar above to add to its ideas.")
        }
      />

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="flex min-w-0 flex-col gap-6">
          {canWrite ? (
            <Card id="capture" title={t("Capture an idea")}>
              {client ? (
                <BrainstormComposer clientId={client.id} clientName={client.name} />
              ) : (
                <p className="rounded-xl border border-dashed border-line px-4 py-3 text-sm leading-relaxed text-steel">
                  {CHOOSE_CLIENT_TO_CAPTURE}
                </p>
              )}
            </Card>
          ) : null}

          <Card
            id="saved"
            title={t("Saved ideas")}
            aside={
              client ? null : (
                <span className="text-xs text-steel">{t("Every client's ideas")}</span>
              )
            }
          >
            <div className="mb-5 flex flex-wrap items-center gap-3">
              <div
                role="group"
                aria-label={t("Show")}
                className="flex max-w-full scrollbar-none gap-1 overflow-x-auto overscroll-x-contain rounded-full border border-line bg-panel p-1"
              >
                {KIND_FILTERS.map((option) => (
                  <button
                    key={option.label}
                    type="button"
                    aria-pressed={kind === option.kind}
                    onClick={() => filter(option.kind)}
                    className={cx(
                      "h-8 shrink-0 rounded-full px-3.5 text-[13px] font-medium transition-colors duration-200 pointer-coarse:h-9",
                      kind === option.kind
                        ? "bg-paper text-void"
                        : "text-steel hover:bg-paper/[0.05] hover:text-paper",
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <Button
                size="sm"
                variant="ghost"
                aria-pressed={showPutAway}
                onClick={() => setShowPutAway((on) => !on)}
              >
                {showPutAway ? t("Hide put-away ideas") : t("Show put-away ideas")}
              </Button>
            </div>

            {picked.length > 0 ? (
              <div
                role="region"
                aria-label={t("Chosen ideas")}
                className="sticky top-[calc(var(--shell-top)+0.5rem)] z-10 mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-panel p-3"
              >
                <span className="text-sm text-paper">
                  {tPlural(picked.length, {
                    one: "{count} idea chosen",
                    other: "{count} ideas chosen",
                  })}
                </span>
                {canBrief ? (
                  <Button size="sm" variant="primary" disabled={!target.ok} onClick={startBrief}>
                    {t("Turn into a brief")}
                  </Button>
                ) : null}
                <Button size="sm" variant="ghost" onClick={() => setChosen(new Set())}>
                  {t("Clear")}
                </Button>
                {!target.ok ? <span className="text-xs text-steel">{target.reason}</span> : null}
              </div>
            ) : null}

            {board.isPending ? (
              <LoadingRegion label={t("Loading the saved ideas")}>
                <div className={GRID}>
                  {Array.from({ length: 4 }, (_, index) => (
                    <Skeleton key={index} className="h-40 w-full rounded-xl" />
                  ))}
                </div>
              </LoadingRegion>
            ) : board.isError ? (
              <div className="flex flex-col items-start gap-4">
                <FormAlert>{errorMessage(board.error)}</FormAlert>
                <Button onClick={() => void board.refetch()}>{t("Try again")}</Button>
              </div>
            ) : items.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm leading-relaxed text-steel">
                {kind
                  ? t("No ideas of that kind yet.")
                  : client
                    ? t("No ideas saved for this client yet. Capture one above.")
                    : t(
                        "No ideas saved yet. Choose a client in the bar above to capture the first.",
                      )}
              </p>
            ) : (
              <>
                <ul
                  aria-label={t("Saved ideas")}
                  className={cx(GRID, board.isPlaceholderData && "opacity-60")}
                >
                  {items.map((item) => (
                    <BrainstormCard
                      key={item.id}
                      item={item}
                      selected={chosen.has(item.id)}
                      onToggleSelect={() => toggle(item.id)}
                      showClient={clientId === null}
                      canWrite={canWrite}
                      onBrief={
                        canBrief
                          ? () => briefFrom(item.client.id, item.client.name, [item])
                          : undefined
                      }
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
                      {t("Show more")}
                    </Button>
                  </div>
                ) : null}
              </>
            )}
          </Card>
        </div>

        <aside
          aria-labelledby="idea-flow"
          className="hidden flex-col gap-4 rounded-2xl border border-line bg-panel p-5 lg:flex"
        >
          <h2
            id="idea-flow"
            className="font-display text-lg font-semibold tracking-tight text-paper"
          >
            {t("From idea to work")}
          </h2>
          <ol className="flex flex-col gap-4">
            {ideaFlow(client?.name ?? null).map((step, index) => (
              <li key={step.title} className="flex gap-3">
                <span
                  aria-hidden
                  className="flex size-6 shrink-0 items-center justify-center rounded-full border border-line text-xs tabular-nums text-steel"
                >
                  {index + 1}
                </span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-sm font-medium text-paper">{step.title}</span>
                  <span className="text-xs leading-relaxed text-steel">
                    {step.parts.map((part, partIndex) =>
                      typeof part === "string" ? (
                        part
                      ) : (
                        <UserText key={partIndex}>{part.client}</UserText>
                      ),
                    )}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </aside>
      </div>
    </>
  );
}

function Card({
  id,
  title,
  aside,
  children,
}: {
  id: string;
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  const headingId = `brainstorm-${id}`;
  return (
    <section
      aria-labelledby={headingId}
      className="min-w-0 rounded-2xl border border-line bg-panel/40 p-4 sm:p-5"
    >
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={headingId} className="font-display text-lg font-semibold tracking-tight text-paper">
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}
