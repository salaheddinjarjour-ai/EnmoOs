"use client";

import { rich, t, tPlural } from "@/i18n";
import type { AssetDto, NamedRef } from "@enmo/shared";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ClientRail } from "@/components/clients/ClientRail";
import { PageHeader } from "@/components/shell/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormAlert } from "@/components/ui/Field";
import { Name } from "@/components/ui/Name";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { Tabs, type TabItem } from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/Toast";
import { FootageShelf } from "@/components/uploads/FootageShelf";
import { AssetDrawer } from "@/components/vault/AssetDrawer";
import { AssetGrid, GRID_CLASS } from "@/components/vault/AssetGrid";
import { useDebouncedValue } from "@/components/vault/useDebouncedValue";
import { VaultFilters } from "@/components/vault/VaultFilters";
import {
  EMPTY_FILTERS,
  filtersFromSearchParams,
  hasActiveFilters,
  toAssetListFilters,
  vaultSearch,
  type VaultFilters as Filters,
} from "@/components/vault/vault-model";
import { useAssetList } from "@/hooks/useAssets";
import { useCampaigns } from "@/hooks/useCampaigns";
import { useClients } from "@/hooks/useClients";
import { usePosts } from "@/hooks/usePosts";
import { useUploads } from "@/hooks/useUploads";
import { errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";
import { useRuntimeCapabilities } from "@/lib/capabilities";
import { clientIdFromParams, withClient as briefFor } from "@/lib/client-param";
import { usePageTools } from "@/lib/page-tools";
import { LAB_VIEW_PARAM, labViewOf, withLabView } from "./design-model";
import { DesignShelf } from "./DesignShelf";
import { DesignView } from "./DesignView";
import { downloadClientZip, type ZipProgress } from "./download";
import { DeliverablesPanel } from "./DeliverablesPanel";
import {
  impliedTab,
  LAB_PAGE_STEP,
  namesLine,
  nextShown,
  shelfOf,
  tabOf,
  videoShelfNote,
  visibleTabs,
  withClient,
  withShelf,
  withTab,
  type LabTab,
} from "./lab-model";
import { RenderingNow } from "./RenderingNow";
import { LabClientLine } from "./LabClientLine";
import { labCount } from "./lab-count";

/*
 * EnmoLab (UI revision R15–R18, reorganised in the style refresh): one screen. The client column
 * stays on the left; the main area has pill tabs with counts (Assets, Footage, and Rendering now
 * while something renders). Assets has a sticky toolbar (shelves, search, filters) over an even
 * grid of picture-first cards, "Show more" for the next page; a take opens in the drawer, where
 * its versions read as a revision chat and the next instruction regenerates it in place. "New
 * brief" and "Download all" sit in the page header. The address carries the client, the filters,
 * the tab (`?tab=`) and the open take (`?asset=`), so old Vault links land on the same take.
 * Under the tabs, a chosen client's pictures from its quick conversations have a section of their
 * own (ConversationPictures): they belong to no post, so no tab lists them.
 *
 * The Design view (`?view=design`, DesignView) shows the client's own OpenDesign project in place
 * of all that: the right rail's Design tool and the header's "Design workspace" open it, Close
 * leaves it. The client is the one in the client bar, which the Lab follows while it stays open.
 * What was brought back from it sits under the deliverables, in "From Design" (DesignShelf).
 */

const SEARCH_DEBOUNCE_MS = 300;

export function LabScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [filters, setFilters] = useState<Filters>(() => filtersFromSearchParams(params));
  // The tab is named in the address once chosen (or named there); otherwise the address implies
  // it, so a link to a take or a filter keeps its shape and lands on Shots.
  const [tab, setTab] = useState<{ id: LabTab; chosen: boolean }>(() => ({
    id: tabOf(params.get("tab"), params.toString()),
    chosen: params.get("tab") !== null,
  }));
  const q = useDebouncedValue(filters.q, SEARCH_DEBOUNCE_MS);
  const applied = useMemo<Filters>(() => ({ ...filters, q }), [filters, q]);
  const openId = params.get("asset");
  const view = labViewOf(params.get(LAB_VIEW_PARAM));

  const list = useAssetList(toAssetListFilters(applied));
  const clients = useClients();
  const campaigns = useCampaigns();
  const deliverables = usePosts(filters.clientId ? { clientId: filters.clientId } : {});
  const canBrief = useCan("campaigns.create");
  const canAddClient = useCan("clients.write");

  const searchWithTab = (base: string) =>
    withLabView(withTab(base, tab.chosen ? tab.id : impliedTab(base)), view);
  const search = searchWithTab(vaultSearch(applied, openId));
  const currentSearch = params.size > 0 ? `?${params.toString()}` : "";
  useEffect(() => {
    if (search !== currentSearch) router.replace(`${pathname}${search}`, { scroll: false });
  }, [search, currentSearch, pathname, router]);

  const openTake = (assetId: string | null) =>
    router.replace(`${pathname}${searchWithTab(vaultSearch(applied, assetId))}`, {
      scroll: false,
    });

  const roster = clients.data ?? [];
  const client = roster.find((item) => item.id === filters.clientId) ?? null;
  const pickClient = (clientId: string | null) =>
    setFilters((current) =>
      withClient(
        current,
        clientId,
        (campaignId) => campaigns.data?.find((c) => c.id === campaignId)?.client?.id,
      ),
    );
  // The client bar, and the browser's back and forward, change the client in the address while
  // the Lab stays mounted: the Lab follows. Its own picks reach the address through the effect
  // above and arrive here as no change.
  const addressClient = clientIdFromParams(params);
  const [seenClient, setSeenClient] = useState(addressClient);
  if (addressClient !== seenClient) {
    setSeenClient(addressClient);
    if (addressClient !== filters.clientId) pickClient(addressClient);
  }

  // The Design view is a real place only where the workspace is set up (or where it is open).
  const runtime = useRuntimeCapabilities();
  const designReady = runtime.data?.design.available === true;
  const designLink = `${pathname}${withLabView(search, "design")}`;
  usePageTools(
    roster.length > 0 && (designReady || view === "design")
      ? [
          {
            id: "design",
            label: t("Design"),
            icon: "design",
            href: designLink,
            active: view === "design",
          },
        ]
      : [],
  );
  // Rewritten in place, as the campaign's views are: the Lab's tabs and filters stay as they were.
  const closeDesign = () =>
    window.history.replaceState(null, "", `${pathname}${withLabView(search, "lab")}`);

  // The same reads as the Rendering now and Footage panels, so the tab counts cost no extra calls.
  const rendering = useAssetList({
    inFlight: true,
    ...(filters.clientId ? { clientId: filters.clientId } : {}),
  });
  const renderingCount = rendering.data?.pages.flatMap((page) => page.items).length ?? 0;
  const uploads = useUploads(
    { clientId: client?.id ?? undefined, limit: 100 },
    { enabled: client !== null },
  );

  const assets: AssetDto[] = list.data?.pages.flatMap((page) => page.items) ?? [];
  // Only a screenful of cards at first; "Show more" adds another step (and fetches when needed).
  const filterKey = JSON.stringify(applied);
  const [step, setStep] = useState({ key: filterKey, shown: LAB_PAGE_STEP });
  const shown = step.key === filterKey ? step.shown : LAB_PAGE_STEP;
  const showMore = () => {
    // The platform frames are grouped under their masters: they show as loaded.
    if (applied.variants) {
      void list.fetchNextPage();
      return;
    }
    const next = nextShown(shown, assets.length, list.hasNextPage);
    setStep({ key: filterKey, shown: next.shown });
    if (next.fetch) void list.fetchNextPage();
  };
  const shelf = shelfOf(filters);
  const narrowed = hasActiveFilters({ ...applied, clientId: null, kind: null, variants: false });
  const unit = applied.variants ? ["frame", "frames"] : ["take", "takes"];
  const settling = filters.q !== q || (list.isPlaceholderData && list.isFetching);
  const shelfNote = videoShelfNote(shelf, assets);

  if (clients.isSuccess && roster.length === 0) {
    return (
      <>
        <PageHeader hidden title={t("EnmoLab")} />
        <EmptyState
          title={t("No clients yet.")}
          description={t(
            "Everything the team makes, client by client. Add a client, then start a brief.",
          )}
          action={
            canAddClient ? (
              <ButtonLink href="/clients" variant="primary" size="lg">
                {t("Add a client")}
              </ButtonLink>
            ) : null
          }
        />
      </>
    );
  }

  if (view === "design") {
    return (
      <DesignView
        client={client}
        clients={roster}
        clientsLoading={clients.isPending}
        clientsError={clients.error}
        onRetryClients={() => void clients.refetch()}
        onClose={closeDesign}
      />
    );
  }

  const assetsPanel = (
    <>
      <div className="z-20 -mx-2 mb-4 bg-void/90 px-2 py-2 backdrop-blur-md sm:sticky sm:top-[var(--shell-top)]">
        <VaultFilters
          filters={filters}
          onChange={setFilters}
          campaigns={campaigns.data ?? []}
          shelf={shelf}
          onShelf={(next) => setFilters((current) => withShelf(current, next))}
        />
      </div>

      {list.isPending ? (
        <LoadingRegion label={t("Loading the Lab")}>
          <div className={GRID_CLASS}>
            {Array.from({ length: 8 }, (_, index) => (
              <Skeleton key={index} className="aspect-[4/5] w-full rounded-2xl" />
            ))}
          </div>
        </LoadingRegion>
      ) : list.isError ? (
        <div className="flex flex-col items-start gap-4">
          <FormAlert>{errorMessage(list.error)}</FormAlert>
          <Button onClick={() => void list.refetch()}>{t("Try again")}</Button>
        </div>
      ) : assets.length === 0 && !narrowed ? (
        <EmptyState
          title={
            shelf === "frames" ? (
              t("No platform frames yet.")
            ) : client ? (
              <>{rich("Nothing for {client} yet.", { client: <Name>{client.name}</Name> })}</>
            ) : (
              t("Nothing here yet.")
            )
          }
          description={
            shelf === "frames"
              ? t("The Adapter cuts a 4:5, 1:1 and 9:16 frame from every approved master take.")
              : t(
                  "Videos and images appear here as they render, after you approve a campaign plan.",
                )
          }
          action={
            canBrief ? (
              <ButtonLink href={briefFor("/brief", client?.id)} variant="primary" size="lg">
                {t("Make something")}
              </ButtonLink>
            ) : null
          }
        />
      ) : assets.length === 0 ? (
        <div className="flex flex-col items-center gap-4 py-16 text-center">
          <p className="text-sm text-steel">
            {applied.q.trim() ? (
              <>
                {rich("No {unit} matches {q}.", {
                  unit: unit[0],
                  q: <span className="text-paper">“{applied.q.trim()}”</span>,
                })}
              </>
            ) : (
              t("No {unit} match these filters.", { unit: unit[1] })
            )}
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              setFilters((current) => ({
                ...EMPTY_FILTERS,
                clientId: current.clientId,
                kind: current.kind,
                variants: current.variants,
              }))
            }
          >
            {t("Clear filters")}
          </Button>
        </div>
      ) : (
        <div
          aria-busy={settling || undefined}
          className={cx("transition-opacity duration-200 ease-enmo", settling && "opacity-60")}
        >
          <p className="mb-3 text-xs font-medium text-steel">
            {list.hasNextPage
              ? applied.allVersions
                ? rich("{count}+ {detail} · every version", {
                    count: assets.length,
                    detail: assets.length === 1 ? unit[0] : unit[1],
                  })
                : rich("{count}+ {detail} · current {unit}", {
                    count: assets.length,
                    detail: assets.length === 1 ? unit[0] : unit[1],
                    unit: unit[1],
                  })
              : applied.allVersions
                ? rich("{count} {detail} · every version", {
                    count: assets.length,
                    detail: assets.length === 1 ? unit[0] : unit[1],
                  })
                : rich("{count} {detail} · current {unit}", {
                    count: assets.length,
                    detail: assets.length === 1 ? unit[0] : unit[1],
                    unit: unit[1],
                  })}
          </p>
          {shelfNote ? (
            <p
              role="note"
              className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs leading-relaxed text-steel"
            >
              <Badge tone="warning">{t("Stand-ins")}</Badge>
              <span>{shelfNote}</span>
            </p>
          ) : null}
          <AssetGrid
            assets={applied.variants ? assets : assets.slice(0, shown)}
            frames={applied.variants}
            hideCampaign={Boolean(applied.campaignId)}
            onOpen={openTake}
            hasNextPage={(!applied.variants && assets.length > shown) || list.hasNextPage}
            fetchingNextPage={list.isFetchingNextPage}
            onLoadMore={showMore}
          />
        </div>
      )}
    </>
  );

  const content: Record<
    LabTab,
    { count: string | undefined; live?: boolean; node: React.ReactNode }
  > = {
    deliverables: {
      count: deliverables.data ? String(deliverables.data.length) : undefined,
      node: (
        <>
          <DeliverablesPanel
            posts={deliverables}
            client={client ? { id: client.id, name: client.name } : null}
            briefHref={briefFor("/brief", client?.id)}
            canBrief={canBrief}
            designHref={client && designReady ? designLink : null}
            onOpenPicture={openTake}
          />
          <DesignShelf
            client={client ? { id: client.id, name: client.name } : null}
            onOpenAsset={openTake}
          />
        </>
      ),
    },
    assets: {
      count: list.isSuccess ? `${assets.length}${list.hasNextPage ? "+" : ""}` : undefined,
      node: assetsPanel,
    },
    footage: {
      count: uploads.data ? String(uploads.data.length) : undefined,
      node: <FootageShelf client={client ? { id: client.id, name: client.name } : null} />,
    },
    rendering: {
      count:
        renderingCount > 0 ? `${renderingCount}${rendering.hasNextPage ? "+" : ""}` : undefined,
      live: true,
      node:
        renderingCount > 0 ? (
          <RenderingNow clientId={filters.clientId} onOpen={openTake} />
        ) : (
          <EmptyState
            title={t("Nothing here yet.")}
            description={t(
              "Videos and images queue here while they render, with the time each probably has left.",
            )}
            action={
              canBrief ? (
                <ButtonLink href={briefFor("/brief", client?.id)} variant="primary">
                  {t("Make something")}
                </ButtonLink>
              ) : null
            }
          />
        ),
    },
  };
  const items: TabItem[] = visibleTabs(tab.id, renderingCount).map((item) => ({
    id: item.id,
    label: item.label,
    badge: <CountChip value={content[item.id].count} live={content[item.id].live} />,
    content: content[item.id].node,
  }));

  return (
    <>
      <PageHeader
        hidden
        title={t("EnmoLab")}
        wideActions
        description={
          client ? (
            <LabClientLine client={client} />
          ) : (
            t("Pick a client to see only its work and download it in one zip.")
          )
        }
        actions={
          client ? (
            <>
              {canBrief ? (
                <ButtonLink href={briefFor("/brief", client.id)} variant="secondary" size="sm">
                  {t("Make something")}
                </ButtonLink>
              ) : null}
              {/* A third button does not fit beside the others on a phone, where the rail's
                  Design tool is the way in. */}
              {designReady ? (
                <span className="hidden sm:contents">
                  <ButtonLink href={designLink} variant="secondary" size="sm">
                    {t("Design workspace")}
                  </ButtonLink>
                </span>
              ) : null}
              <DownloadAll key={client.id} client={{ id: client.id, name: client.name }} />
            </>
          ) : null
        }
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[13.5rem_minmax(0,1fr)] lg:gap-8">
        <ClientRail
          clients={roster}
          loading={clients.isPending}
          picked={filters.clientId}
          onPick={pickClient}
          countOf={(item) => labCount(item.counts)}
        />
        <div className="min-w-0">
          <Tabs
            label={t("Lab sections")}
            value={tab.id}
            onValueChange={(id) => setTab({ id: tabOf(id), chosen: true })}
            items={items}
            panelClassName="pt-4"
          />
        </div>
      </div>

      <AssetDrawer assetId={openId} onClose={() => openTake(null)} />
    </>
  );
}

function CountChip({ value, live = false }: { value: string | undefined; live?: boolean }) {
  if (value === undefined) return null;
  return (
    <span
      className={cx(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-semibold tabular-nums",
        live ? "bg-enmo-soft text-enmo" : "bg-paper/[0.08] text-paper/80",
      )}
    >
      {value}
    </span>
  );
}

function DownloadAll({ client }: { client: NamedRef }) {
  const toast = useToast();
  const [progress, setProgress] = useState<ZipProgress | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => abort.current?.abort(), []);

  async function start() {
    const controller = new AbortController();
    abort.current = controller;
    try {
      const result = await downloadClientZip(client, setProgress, controller.signal);
      const notes = [
        result.missed.length > 0
          ? t("Couldn't read {namesLine}: download from the take instead.", {
              namesLine: namesLine(result.missed),
            })
          : null,
        result.left.length > 0
          ? tPlural(
              result.left.length,
              {
                one: "Too much for one zip, so {namesLine} is left for their own download.",
                other: "Too much for one zip, so {namesLine} are left for their own download.",
              },
              { namesLine: namesLine(result.left) },
            )
          : null,
      ].filter(Boolean);
      if (result.saved === 0 && notes.length === 0) {
        toast.show({
          title: t("Nothing to download yet"),
          description: (
            <>{rich("{client} has no finished files.", { client: <Name>{client.name}</Name> })}</>
          ),
        });
      } else if (result.saved === 0) {
        toast.error(t("Nothing could be saved"), notes.join(" "));
      } else {
        toast.success(
          tPlural(result.saved, { one: "Saved {count} file", other: "Saved {count} files" }),
          notes.length > 0 ? (
            notes.join(" ")
          ) : (
            <>
              {rich("Everything finished for {client}, in one zip.", {
                client: <Name>{client.name}</Name>,
              })}
            </>
          ),
        );
      }
    } catch (error) {
      if (!controller.signal.aborted) toast.error(t("Download failed"), errorMessage(error));
    } finally {
      abort.current = null;
      setProgress(null);
    }
  }

  if (progress) {
    return (
      <div className="flex items-center gap-3">
        <span className="text-xs tabular-nums text-steel" aria-live="polite">
          {progress.phase === "listing"
            ? t("Finding files…")
            : t("Packing {done} of {total}", { done: progress.done, total: progress.total })}
        </span>
        <Button variant="ghost" size="sm" onClick={() => abort.current?.abort()}>
          {t("Cancel")}
        </Button>
      </div>
    );
  }
  return (
    <Button variant="primary" size="sm" onClick={() => void start()}>
      {t("Download all (.zip)")}
    </Button>
  );
}
