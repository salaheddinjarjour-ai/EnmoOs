"use client";

import { PLATFORM_LABEL, type ResultsPostDto, type ResultsResponse } from "@enmo/shared";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo } from "react";
import { PostTypeChip } from "@/components/post/PlatformChips";
import { PageHeader } from "@/components/shell/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { Name } from "@/components/ui/Name";
import { Select } from "@/components/ui/Select";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { formatDateTime } from "@/components/ui/time";
import { useClients } from "@/hooks/useClients";
import { useResults } from "@/hooks/useResults";
import { errorMessage } from "@/lib/api";
import { clientIdFromParams, withoutClient } from "@/lib/client-param";
import { useStaleClient } from "@/lib/current-client";
import { ReportsPanel } from "./ReportsPanel";
import { Breakdown, Tile } from "./ResultsParts";
import {
  formatCount,
  formatMeasured,
  formatPeriod,
  formatRate,
  formatVsUsual,
  measuredLine,
  presetOf,
  presetRange,
  RANGE_PRESETS,
  SIGNAL_LABEL,
  SIGNAL_TONE,
  STANDING_LABEL,
  standingOf,
  VS_USUAL_HELP,
} from "./results-model";

/*
 * Results (Phase 2, unit E): how one client's posts did, in the client's own days. The numbers are
 * each post's latest capture against the account's usual engagement rate ("usual" is the baseline
 * the Analyst keeps), so 1.0× is an ordinary post. The monitor's alerts (Command Center, bell)
 * link here with ?client=. Below the numbers: the reports that go to the client.
 */

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function ResultsScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const clients = useClients();

  const roster = useMemo(() => clients.data ?? [], [clients.data]);
  const requested = clientIdFromParams(params);
  // A client archived or gone since the link was made: the first client's results instead of a
  // page that never loads, and the address drops it (once a fresh clients list confirms it).
  const staleClient = useStaleClient(requested);
  const clientId = (staleClient ? null : requested) ?? roster[0]?.id ?? null;
  const client = roster.find((candidate) => candidate.id === clientId) ?? null;
  useEffect(() => {
    if (staleClient) {
      router.replace(`${pathname}${withoutClient(params.toString())}`, { scroll: false });
    }
  }, [staleClient, params, pathname, router]);
  const from = params.get("from");
  const to = params.get("to");
  const range = from && to && DAY_PATTERN.test(from) && DAY_PATTERN.test(to) ? { from, to } : null;

  const results = useResults(client ? { clientId: client.id, ...(range ?? {}) } : null);

  function show(next: { client: string; range: { from: string; to: string } | null }) {
    const search = new URLSearchParams({ client: next.client });
    if (next.range) {
      search.set("from", next.range.from);
      search.set("to", next.range.to);
    }
    router.replace(`${pathname}?${search.toString()}`, { scroll: false });
  }

  if (clients.isPending) return <ResultsSkeleton />;
  if (roster.length === 0) {
    return (
      <>
        <PageHeader hidden title="Results" />
        <EmptyState
          title="No clients yet."
          description="Results shows how each client's published posts did. Add a client and publish for it first."
        />
      </>
    );
  }

  const data = results.data;
  const active = data ? { from: data.from, to: data.to } : range;
  const preset = active && client ? presetOf(active, client.timezone, new Date()) : null;

  return (
    <>
      <PageHeader
        hidden
        title="Results"
        description="How each client's posts did, what needs a look, and the reports that go to the client."
      />

      <div className="mb-6 flex flex-wrap items-end gap-4">
        <Select
          label="Client"
          className="w-56"
          value={client?.id ?? ""}
          onChange={(event) => show({ client: event.target.value, range })}
          options={roster.map((entry) => ({ value: entry.id, label: entry.name }))}
        />
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Quick ranges">
          {RANGE_PRESETS.map((option) => (
            <Button
              key={option.days}
              size="sm"
              variant={preset === option.days ? "primary" : "secondary"}
              aria-pressed={preset === option.days}
              disabled={!client}
              onClick={() =>
                client &&
                show({
                  client: client.id,
                  range: presetRange(option.days, client.timezone, new Date()),
                })
              }
            >
              {option.label}
            </Button>
          ))}
        </div>
        <div className="flex items-end gap-2">
          <Input
            label="From"
            type="date"
            value={active?.from ?? ""}
            max={active?.to}
            onChange={(event) =>
              client &&
              active &&
              event.target.value &&
              show({ client: client.id, range: { from: event.target.value, to: active.to } })
            }
          />
          <Input
            label="To"
            type="date"
            value={active?.to ?? ""}
            min={active?.from}
            onChange={(event) =>
              client &&
              active &&
              event.target.value &&
              show({ client: client.id, range: { from: active.from, to: event.target.value } })
            }
          />
        </div>
      </div>

      {results.isError && !data ? (
        <div role="alert" className="flex flex-col items-start gap-3">
          <p className="text-sm text-paper/80">{errorMessage(results.error)}</p>
          <Button variant="secondary" onClick={() => void results.refetch()}>
            Try again
          </Button>
        </div>
      ) : !data ? (
        <ResultsSkeleton />
      ) : (
        <div
          className={cx("flex flex-col gap-8", results.isPlaceholderData && "opacity-60")}
          aria-busy={results.isPlaceholderData}
        >
          <ResultsBody data={data} />
        </div>
      )}

      {client && data ? (
        <ReportsPanel
          client={client}
          range={{ from: data.from, to: data.to }}
          nothingPublished={data.totals.variants === 0}
          className="mt-12"
        />
      ) : null}
    </>
  );
}

function ResultsSkeleton() {
  return (
    <LoadingRegion label="Loading results">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} className="h-24 rounded-xl" />
        ))}
      </div>
      <Skeleton className="mt-8 h-64 rounded-xl" />
    </LoadingRegion>
  );
}

function ResultsBody({ data }: { data: ResultsResponse }) {
  const { totals } = data;
  if (totals.variants === 0) {
    return (
      <EmptyState
        title="Nothing was published in this range."
        description={
          <>
            <Name>{data.client.name}</Name> had no posts go out {formatPeriod(data.from, data.to)} (
            {data.timezone} time). Pick other days, or wait for the next post.
          </>
        }
      />
    );
  }
  return (
    <>
      <section aria-label="Totals">
        <p className="mb-3 text-sm text-steel">
          {formatPeriod(data.from, data.to)} · {data.timezone} time ·{" "}
          {/* A post published on two platforms is one post and two platform posts: the tile counts
              posts, the tables below have a row per platform post. */}
          {measuredLine(totals.measured, totals.variants)}
        </p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Tile label="Posts published" value={formatCount(totals.posts)} />
          <Tile label="Views" value={formatMeasured(totals.views, totals)} />
          <Tile label="Reach" value={formatMeasured(totals.reach, totals)} />
          <Tile label="Engagements" value={formatMeasured(totals.engagements, totals)} />
          <Tile label="Engagement rate" value={formatRate(totals.engagementRate)} />
          <Tile
            label="Against usual"
            value={formatVsUsual(totals.vsBaseline)}
            note={
              standingOf(totals.vsBaseline) ? STANDING_LABEL[standingOf(totals.vsBaseline)!] : null
            }
          />
        </div>
        <p className="mt-3 text-xs leading-relaxed text-steel">{VS_USUAL_HELP}</p>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Breakdown
          title="By platform"
          rows={data.byPlatform.map((row) => ({
            key: row.platform,
            label: PLATFORM_LABEL[row.platform],
            note:
              row.baselineRate === null
                ? "No usual rate yet"
                : `Usual ${formatRate(row.baselineRate)}`,
            figures: row,
          }))}
        />
        <Breakdown
          title="By post type"
          rows={data.byType.map((row) => ({
            key: row.type,
            label: <PostTypeChip type={row.type} />,
            note: null,
            figures: row,
          }))}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Highlights
          title="Doing best"
          empty="Posts need numbers and a usual rate before they can be ranked."
          posts={data.best}
        />
        <Highlights
          title="Needs a look"
          empty="Nothing is below its usual rate."
          // The API sends the lowest few; only the ones under their usual rate need a look.
          posts={data.worst.filter((post) => post.vsBaseline !== null && post.vsBaseline < 1)}
        />
      </div>

      <PostsTable posts={data.posts} />
    </>
  );
}

function PostName({ post }: { post: ResultsPostDto }) {
  return (
    <span className="flex min-w-0 flex-col">
      {/* A 36px-tall link: a tap target on a phone, not a line of text. */}
      <Link
        href={`/brief/${encodeURIComponent(post.campaignId)}`}
        className="flex min-h-9 max-w-full items-center text-paper underline decoration-paper/20 underline-offset-4 hover:decoration-paper/60"
      >
        <span className="truncate">{post.title}</span>
      </Link>
      <span className="truncate text-xs text-steel">
        <Name>{post.campaignName}</Name> · {post.ref} · {PLATFORM_LABEL[post.platform]}
      </span>
    </span>
  );
}

function Highlights({
  title,
  empty,
  posts,
}: {
  title: string;
  empty: string;
  posts: readonly ResultsPostDto[];
}) {
  return (
    <section aria-label={title} className="rounded-xl border border-line bg-panel/40">
      <h2 className="border-b border-line px-4 py-3 font-display text-base font-medium text-paper">
        {title}
      </h2>
      {posts.length === 0 ? (
        <p className="px-4 py-4 text-sm text-steel">{empty}</p>
      ) : (
        <ol className="divide-y divide-line">
          {posts.map((post) => (
            <li key={post.variantId} className="flex items-center justify-between gap-4 px-4 py-3">
              <PostName post={post} />
              <span className="flex flex-none items-center gap-2 text-sm tabular-nums">
                <span className="text-steel">{formatRate(post.engagementRate)}</span>
                <span className="font-medium text-paper">{formatVsUsual(post.vsBaseline)}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function PostsTable({ posts }: { posts: readonly ResultsPostDto[] }) {
  return (
    <section aria-label="Every post" className="rounded-xl border border-line bg-panel/40">
      <h2 className="border-b border-line px-4 py-3 font-display text-base font-medium text-paper">
        Every post
      </h2>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[44rem] text-left text-sm">
          <thead className="text-xs text-steel">
            <tr>
              <th className="px-4 py-2 font-medium">Post</th>
              <th className="px-2 py-2 font-medium">Published</th>
              <th className="px-2 py-2 text-right font-medium">Views</th>
              <th className="px-2 py-2 text-right font-medium">Reach</th>
              <th className="px-2 py-2 text-right font-medium">Rate</th>
              <th className="px-2 py-2 text-right font-medium">Against usual</th>
              <th className="px-4 py-2 font-medium">&nbsp;</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {posts.map((post) => {
              const standing = standingOf(post.vsBaseline);
              return (
                <tr key={post.variantId} className="border-t border-line align-top">
                  <td className="max-w-72 px-4 py-2.5">
                    <PostName post={post} />
                  </td>
                  <td className="px-2 py-2.5 whitespace-nowrap text-paper/80">
                    {formatDateTime(post.publishedAt)}
                  </td>
                  {post.capturedAt === null ? (
                    <td colSpan={4} className="px-2 py-2.5 text-right text-steel">
                      No numbers yet
                    </td>
                  ) : (
                    <>
                      <td className="px-2 py-2.5 text-right text-paper/80">
                        {formatCount(post.views)}
                      </td>
                      <td className="px-2 py-2.5 text-right text-paper/80">
                        {formatCount(post.reach)}
                      </td>
                      <td className="px-2 py-2.5 text-right text-paper/80">
                        {formatRate(post.engagementRate)}
                      </td>
                      <td
                        className="px-2 py-2.5 text-right text-paper"
                        title={standing ? STANDING_LABEL[standing] : undefined}
                      >
                        {formatVsUsual(post.vsBaseline)}
                      </td>
                    </>
                  )}
                  <td className="px-4 py-2.5 text-right">
                    {post.signal ? (
                      <Badge tone={SIGNAL_TONE[post.signal]}>{SIGNAL_LABEL[post.signal]}</Badge>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
