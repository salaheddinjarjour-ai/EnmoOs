"use client";

import type { AssetDto, ClientListItem, NamedRef } from "@enmo/shared";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { PageHeader } from "@/components/shell/PageHeader";
import { Button, ButtonLink } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormAlert } from "@/components/ui/Field";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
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
import { errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";
import { downloadClientZip, type ZipProgress } from "./download";
import { LAB_SHELVES, shelfOf, withClient, withShelf } from "./lab-model";
import { RenderingNow } from "./RenderingNow";

/*
 * ENMO Lab (UI revision R15–R18), the Vault reshaped around clients: pick a client on the left,
 * then see what the team made for it on shelves (videos, images, the Adapter's platform frames),
 * what is rendering now with the time it probably has left, and "Download all" as one zip. A take
 * opens in the drawer, where its versions read as a revision chat and the next instruction
 * regenerates it in place. The address carries the client, the filters and the open take
 * (`?asset=`), so old Vault links land on the same take.
 */

const SEARCH_DEBOUNCE_MS = 300;

export function LabScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [filters, setFilters] = useState<Filters>(() => filtersFromSearchParams(params));
  const q = useDebouncedValue(filters.q, SEARCH_DEBOUNCE_MS);
  const applied = useMemo<Filters>(() => ({ ...filters, q }), [filters, q]);
  const openId = params.get("asset");

  const list = useAssetList(toAssetListFilters(applied));
  const clients = useClients();
  const campaigns = useCampaigns();
  const canBrief = useCan("campaigns.create");
  const canAddClient = useCan("clients.write");

  const search = vaultSearch(applied, openId);
  const currentSearch = params.size > 0 ? `?${params.toString()}` : "";
  useEffect(() => {
    if (search !== currentSearch) router.replace(`${pathname}${search}`, { scroll: false });
  }, [search, currentSearch, pathname, router]);

  const openTake = (assetId: string | null) =>
    router.replace(`${pathname}${vaultSearch(applied, assetId)}`, { scroll: false });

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

  const assets: AssetDto[] = list.data?.pages.flatMap((page) => page.items) ?? [];
  const shelf = shelfOf(filters);
  const narrowed = hasActiveFilters({ ...applied, clientId: null, kind: null, variants: false });
  const unit = applied.variants ? ["frame", "frames"] : ["take", "takes"];
  const settling = filters.q !== q || (list.isPlaceholderData && list.isFetching);

  if (clients.isSuccess && roster.length === 0) {
    return (
      <>
        <PageHeader hidden title="ENMO Lab" />
        <EmptyState
          title="No clients yet."
          description="The Lab keeps every video, image and post the team makes, client by client. Add a client, then start a brief."
          action={
            canAddClient ? (
              <ButtonLink href="/clients" variant="primary" size="lg">
                Add a client
              </ButtonLink>
            ) : null
          }
        />
      </>
    );
  }

  return (
    <>
      <PageHeader hidden title="ENMO Lab" />
      <div className="grid gap-6 lg:grid-cols-[13.5rem_minmax(0,1fr)] lg:gap-10">
        <ClientRail
          clients={roster}
          loading={clients.isPending}
          picked={filters.clientId}
          onPick={pickClient}
        />

        <div className="min-w-0">
          <ClientHeader client={client} canBrief={canBrief} />
          <RenderingNow clientId={filters.clientId} onOpen={openTake} />

          <div
            role="tablist"
            aria-label="Shelves"
            className="mb-5 flex gap-1 overflow-x-auto rounded-full border border-line bg-panel p-1 sm:w-fit"
          >
            {LAB_SHELVES.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={shelf === item.id}
                onClick={() => setFilters((current) => withShelf(current, item.id))}
                className={cx(
                  "h-8 shrink-0 rounded-full px-3.5 text-[13px] font-medium transition-colors duration-200",
                  shelf === item.id
                    ? "bg-paper text-void"
                    : "text-steel hover:bg-paper/[0.05] hover:text-paper",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>

          <VaultFilters filters={filters} onChange={setFilters} campaigns={campaigns.data ?? []} />

          {list.isPending ? (
            <LoadingRegion label="Loading the Lab">
              <div className={GRID_CLASS}>
                {Array.from({ length: 8 }, (_, index) => (
                  <Skeleton key={index} className="aspect-[4/5] w-full rounded-xl" />
                ))}
              </div>
            </LoadingRegion>
          ) : list.isError ? (
            <div className="flex flex-col items-start gap-4">
              <FormAlert>{errorMessage(list.error)}</FormAlert>
              <Button onClick={() => void list.refetch()}>Try again</Button>
            </div>
          ) : assets.length === 0 && !narrowed ? (
            <EmptyState
              title={
                shelf === "frames"
                  ? "No platform frames yet."
                  : client
                    ? `Nothing for ${client.name} yet.`
                    : "Nothing here yet."
              }
              description={
                shelf === "frames"
                  ? "The Adapter cuts a 4:5, 1:1 and 9:16 frame from every approved master take."
                  : "Videos and images appear here as they render, after you approve a campaign plan."
              }
              action={
                canBrief ? (
                  <ButtonLink
                    href={client ? `/brief?clientId=${encodeURIComponent(client.id)}` : "/brief"}
                    variant="primary"
                    size="lg"
                  >
                    Start a brief
                  </ButtonLink>
                ) : null
              }
            />
          ) : assets.length === 0 ? (
            <div className="flex flex-col items-center gap-4 py-16 text-center">
              <p className="text-sm text-steel">
                {applied.q.trim() ? (
                  <>
                    No {unit[0]} matches <span className="text-paper">“{applied.q.trim()}”</span>.
                  </>
                ) : (
                  `No ${unit[1]} match these filters.`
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
                Clear filters
              </Button>
            </div>
          ) : (
            <div
              aria-busy={settling || undefined}
              className={cx("transition-opacity duration-200 ease-enmo", settling && "opacity-60")}
            >
              <p className="mb-4 text-xs font-medium text-steel">
                {assets.length}
                {list.hasNextPage ? "+" : ""} {assets.length === 1 ? unit[0] : unit[1]}
                {applied.allVersions ? " · every version" : ` · current ${unit[1]}`}
              </p>
              <AssetGrid
                assets={assets}
                frames={applied.variants}
                onOpen={openTake}
                hasNextPage={list.hasNextPage}
                fetchingNextPage={list.isFetchingNextPage}
                onLoadMore={() => void list.fetchNextPage()}
              />
            </div>
          )}

          <RawFootageNote />
        </div>
      </div>

      <AssetDrawer assetId={openId} onClose={() => openTake(null)} />
    </>
  );
}

/* ── Clients ─────────────────────────────────────────────────────────────────────────────────── */

/** The clients as projects: a column on wide screens, a scrolling row of chips on phones. */
function ClientRail({
  clients,
  loading,
  picked,
  onPick,
}: {
  clients: readonly ClientListItem[];
  loading: boolean;
  picked: string | null;
  onPick: (clientId: string | null) => void;
}) {
  const items: Array<{ id: string | null; name: string; posts?: number }> = [
    { id: null, name: "All clients" },
    ...clients.map((client) => ({ id: client.id, name: client.name, posts: client.counts.posts })),
  ];
  return (
    <nav aria-label="Clients" className="min-w-0">
      <p className="mb-2 hidden px-2 text-xs font-medium text-steel lg:block">Clients</p>
      {loading ? (
        <LoadingRegion label="Loading clients">
          <div className="flex gap-2 lg:flex-col">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="h-9 w-32 rounded-lg lg:w-full" />
            ))}
          </div>
        </LoadingRegion>
      ) : (
        <ul className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 lg:mx-0 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:px-0">
          {items.map((item) => {
            const active = item.id === picked;
            return (
              <li key={item.id ?? "all"} className="shrink-0">
                <button
                  type="button"
                  aria-current={active ? "true" : undefined}
                  onClick={() => onPick(item.id)}
                  className={cx(
                    "flex w-full items-center justify-between gap-3 rounded-full border px-3.5 py-1.5 text-left text-[13px] transition-colors duration-200 lg:rounded-lg lg:border-transparent lg:px-2.5 lg:py-2",
                    active
                      ? "border-paper/30 bg-paper/[0.07] text-paper"
                      : "border-line text-steel hover:bg-paper/[0.04] hover:text-paper",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    {item.id ? (
                      <span
                        aria-hidden
                        className="hidden size-6 flex-none items-center justify-center rounded-md bg-paper/[0.08] text-[11px] font-semibold text-paper lg:flex"
                      >
                        {initials(item.name)}
                      </span>
                    ) : null}
                    <span className="truncate">{item.name}</span>
                  </span>
                  {item.posts !== undefined ? (
                    <span
                      className="hidden text-xs tabular-nums text-steel lg:inline"
                      title="Posts"
                    >
                      {item.posts}
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </nav>
  );
}

const LATIN = /\p{Script=Latin}/u;

/**
 * "Barada Pack" → "BP". Words without a letter ("-", "&") are skipped, and only words in the first
 * word's script count, so "ENMO - إنمو" gives "EN" rather than mixing scripts.
 */
function initials(name: string): string {
  const lettered = name
    .trim()
    .split(/\s+/)
    .filter((word) => /\p{L}/u.test(word));
  const latin = lettered[0] !== undefined && LATIN.test(lettered[0]);
  const words = lettered.filter((word) => LATIN.test(word) === latin);
  return (
    words.length > 1 ? `${words[0]![0]}${words[1]![0]}` : (words[0] ?? "?").slice(0, 2)
  ).toUpperCase();
}

/** The picked client's name, its brief link and "Download all"; a hint while none is picked. */
function ClientHeader({ client, canBrief }: { client: ClientListItem | null; canBrief: boolean }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <h2 className="truncate font-display text-2xl font-medium tracking-tight text-paper">
          {client?.name ?? "All clients"}
        </h2>
        <p className="text-sm text-steel">
          {client
            ? `${client.counts.campaigns} ${client.counts.campaigns === 1 ? "campaign" : "campaigns"} · ${client.counts.posts} ${client.counts.posts === 1 ? "post" : "posts"}`
            : "Pick a client to see only its work and download it in one zip."}
        </p>
      </div>
      {client ? (
        <div className="flex flex-wrap items-center gap-2">
          {canBrief ? (
            <ButtonLink
              href={`/brief?clientId=${encodeURIComponent(client.id)}`}
              variant="secondary"
              size="sm"
            >
              New brief
            </ButtonLink>
          ) : null}
          <DownloadAll key={client.id} client={{ id: client.id, name: client.name }} />
        </div>
      ) : null}
    </div>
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
      if (result.saved === 0 && result.missed.length === 0) {
        toast.show({
          title: "Nothing to download yet",
          description: `${client.name} has no finished files.`,
        });
      } else if (result.saved === 0) {
        toast.error(
          "The files couldn't be read",
          "The file host didn't allow it. Open each take and download it from there.",
        );
      } else {
        toast.success(
          `Saved ${result.saved} ${result.saved === 1 ? "file" : "files"}`,
          result.missed.length > 0
            ? `${result.missed.length} couldn't be read. Open them from their take.`
            : `Everything finished for ${client.name}, in one zip.`,
        );
      }
    } catch (error) {
      if (!controller.signal.aborted) toast.error("Download failed", errorMessage(error));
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
            ? "Finding files…"
            : `Packing ${progress.done} of ${progress.total}`}
        </span>
        <Button variant="ghost" size="sm" onClick={() => abort.current?.abort()}>
          Cancel
        </Button>
      </div>
    );
  }
  return (
    <Button variant="primary" size="sm" onClick={() => void start()}>
      Download all (.zip)
    </Button>
  );
}

/** Raw footage in, short posts out (R14): designed, waiting on storage and transcription (P2-4). */
function RawFootageNote() {
  return (
    <aside className="mt-10 flex flex-col gap-1.5 rounded-2xl border border-dashed border-line px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="flex min-w-0 flex-col gap-1">
        <p className="text-sm font-medium text-paper">Raw footage → short posts</p>
        <p className="text-sm text-steel">
          Upload a long video (a 20-minute shoot, say) and the team cuts it into 30-second posts
          with captions.
        </p>
      </div>
      <span className="shrink-0 rounded-full border border-line px-3 py-1 text-xs font-medium text-steel">
        Coming next
      </span>
    </aside>
  );
}
