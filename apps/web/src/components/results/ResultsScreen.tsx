"use client";

import { rich, t } from "@/i18n";
import type { ResultsPostDto, ResultsResponse } from "@enmo/shared";
import { PLATFORM_LABEL } from "@/i18n/shared";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo } from "react";
import { PostTypeChip } from "@/components/post/PlatformChips";
import { PageHeader } from "@/components/shell/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { UserText } from "@/components/ui/UserText";
import { cx } from "@/components/ui/cx";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { Name } from "@/components/ui/Name";
import { Select } from "@/components/ui/Select";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { useCampaigns } from "@/hooks/useCampaigns";
import { useClients } from "@/hooks/useClients";
import { useResults } from "@/hooks/useResults";
import { errorMessage } from "@/lib/api";
import { clientIdFromParams, withoutClient } from "@/lib/client-param";
import { useShownClient, useStaleClient } from "@/lib/current-client";
import { usePageTools } from "@/lib/page-tools";
import { insightsHref } from "./insights-model";
import { ReportsPanel } from "./ReportsPanel";
import { Breakdown, Tile } from "./ResultsParts";
import {
  formatClientDateTime,
  formatCount,
  formatMeasured,
  formatPeriod,
  formatRate,
  formatVsUsual,
  measuredLine,
  outLabel,
  presetOf,
  presetRange,
  provenanceOf,
  RANGE_PRESETS,
  TEST_FIGURES_NOTE,
  TEST_POSTS_TILE_NOTE,
  RESULTS_CAMPAIGN_PARAM,
  SIGNAL_LABEL,
  SIGNAL_TONE,
  STANDING_LABEL,
  standingOf,
  testNumbersNote,
  VS_USUAL_HELP,
} from "./results-model";

/*
 * Results (Phase 2, unit E): how one client's posts did, in the client's own days. The numbers are
 * each post's latest capture against the account's usual engagement rate ("usual" is the baseline
 * the Analyst keeps), so 1.0× is an ordinary post. The monitor's alerts (Overview, bell)
 * link here with ?client=. Below the numbers: the reports that go to the client.
 *
 * Milestone 7: one campaign at a time if asked (`?campaign=`), when the numbers were last
 * measured, and where each post's numbers come from (Meta, TikTok, or test numbers for a post that
 * was never really published), at what age and when; a banner says how many are test numbers,
 * since the totals count them. "What we learned" is the Results tool beside it.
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
  // Results always shows one client: with none named, the first. The client bar is told, so it
  // names the client whose numbers these are, without that client following to other screens.
  useShownClient(requested === null ? clientId : null);
  const from = params.get("from");
  const to = params.get("to");
  const range = from && to && DAY_PATTERN.test(from) && DAY_PATTERN.test(to) ? { from, to } : null;
  const campaignId = params.get(RESULTS_CAMPAIGN_PARAM) || null;
  const campaigns = useCampaigns(clientId ? { clientId } : {});
  usePageTools([
    {
      id: "insights",
      label: t("What we learned"),
      icon: "insights",
      href: insightsHref(requested),
    },
  ]);

  const results = useResults(
    client
      ? { clientId: client.id, ...(range ?? {}), ...(campaignId ? { campaignId } : {}) }
      : null,
  );

  function show(next: {
    client: string;
    range: { from: string; to: string } | null;
    campaign?: string | null;
  }) {
    // A client nobody chose stays out of the address when only the dates change.
    const search = new URLSearchParams(requested === null ? {} : { client: next.client });
    if (next.range) {
      search.set("from", next.range.from);
      search.set("to", next.range.to);
    }
    const campaign = next.campaign === undefined ? campaignId : next.campaign;
    if (campaign) search.set(RESULTS_CAMPAIGN_PARAM, campaign);
    const query = search.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  if (clients.isPending) return <ResultsSkeleton />;
  if (clients.isError && roster.length === 0) {
    return (
      <>
        <PageHeader hidden title={t("Results")} />
        <div role="alert" className="flex flex-col items-start gap-3">
          <p className="text-sm text-paper/80">{errorMessage(clients.error)}</p>
          <Button variant="secondary" onClick={() => void clients.refetch()}>
            {t("Try again")}
          </Button>
        </div>
      </>
    );
  }
  if (roster.length === 0) {
    return (
      <>
        <PageHeader hidden title={t("Results")} />
        <EmptyState
          title={t("No clients yet.")}
          description={t(
            "Results shows how each client's published posts did. Add a client and publish for it first.",
          )}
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
        title={t("Results")}
        description={t(
          "How each client's posts did, what needs a look, and the reports that go to the client.",
        )}
      />

      <div className="mb-6 flex flex-wrap items-end gap-x-4 gap-y-3">
        <div
          className="flex flex-wrap items-center gap-2 max-sm:grid max-sm:w-full max-sm:grid-cols-3 max-sm:gap-1.5 max-sm:[&>button]:px-1"
          role="group"
          aria-label={t("Quick ranges")}
        >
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
        <Select
          label={t("Campaign")}
          value={campaignId ?? ""}
          disabled={!client}
          onChange={(event) =>
            client && show({ client: client.id, range, campaign: event.target.value || null })
          }
          options={[
            { value: "", label: t("All campaigns") },
            ...(campaigns.data ?? []).map((item) => ({ value: item.id, label: item.name })),
          ]}
          className="w-64 max-w-full max-sm:w-full"
        />
        <div className="flex items-end gap-2 max-sm:w-full max-sm:[&>div]:min-w-0 max-sm:[&>div]:flex-1">
          <Input
            label={t("From")}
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
            label={t("To")}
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
            {t("Try again")}
          </Button>
        </div>
      ) : !data ? (
        <ResultsSkeleton />
      ) : (
        <div
          className={cx("flex flex-col gap-8", results.isPlaceholderData && "opacity-60")}
          aria-busy={results.isPlaceholderData}
        >
          <Provenance data={data} />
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

/** When the numbers were last measured, and how many of them are test numbers. */
function Provenance({ data }: { data: ResultsResponse }) {
  const note = testNumbersNote(data.testPosts);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-steel">
        {data.campaign ? (
          <>
            <span className="text-paper/90">
              <UserText>{data.campaign.name}</UserText>
            </span>
            {" · "}
          </>
        ) : null}
        {data.lastCapturedAt ? (
          <>
            {rich("Last measured {clientDateTime}", {
              clientDateTime: (
                <time dateTime={data.lastCapturedAt} className="tabular-nums text-paper/90">
                  {formatClientDateTime(data.lastCapturedAt, data.timezone)}
                </time>
              ),
            })}
          </>
        ) : (
          t("Nothing measured yet")
        )}
      </p>
      {note ? (
        <p
          role="note"
          className="rounded-xl border border-amber-400/20 bg-amber-400/10 px-4 py-3 text-sm leading-relaxed text-amber-200"
        >
          {note}
        </p>
      ) : null}
    </div>
  );
}

/** Where a post's numbers come from, how old it was at that capture, and when that was. */
function NumbersSource({ post, timeZone }: { post: ResultsPostDto; timeZone: string }) {
  const source = provenanceOf(post);
  return (
    // One line in the wide table's own column; under the post on a phone it wraps instead.
    <span className="flex flex-col gap-0.5 sm:whitespace-nowrap">
      {source.test ? (
        <Badge tone="warning" className="self-start">
          {post.source === null || post.capturedAt === null ? t("Test run") : source.label}
        </Badge>
      ) : (
        <span className="text-paper/90">{source.label}</span>
      )}
      {source.age || source.capturedAt ? (
        <span className="text-xs text-steel">
          {source.age && source.capturedAt ? (
            source.capturedAt ? (
              rich("{age} · measured {clientDateTime}", {
                age: source.age,
                clientDateTime: formatClientDateTime(source.capturedAt, timeZone),
              })
            ) : (
              <>
                {source.age}
                {" · "}
              </>
            )
          ) : source.capturedAt ? (
            rich("{age}measured {clientDateTime}", {
              age: source.age,
              clientDateTime: formatClientDateTime(source.capturedAt, timeZone),
            })
          ) : (
            <>{source.age}</>
          )}
        </span>
      ) : null}
    </span>
  );
}

function ResultsSkeleton() {
  return (
    <LoadingRegion label={t("Loading results")}>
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
  // With test numbers among the posts, no figure is shown as if it were all real.
  const test = data.testPosts > 0;
  const withTest = (note: string | null) =>
    test ? [note, TEST_FIGURES_NOTE].filter(Boolean).join(" · ") : note;
  const testOn = (match: (post: ResultsPostDto) => boolean) =>
    data.posts.some((post) => match(post) && provenanceOf(post).test);
  if (totals.variants === 0) {
    return (
      <EmptyState
        title={t("Nothing was published in this range.")}
        description={
          <>
            {rich(
              "{client} had no posts go out {period} ({timezone} time). Pick other days, or wait for the next post.",
              {
                client: <Name>{data.client.name}</Name>,
                period: formatPeriod(data.from, data.to),
                timezone: data.timezone,
              },
            )}
          </>
        }
      />
    );
  }
  return (
    <>
      <section aria-label={t("Totals")}>
        <p className="mb-3 text-sm text-steel">
          {/* A post published on two platforms is one post and two platform posts: the tile counts
              posts, the tables below have a row per platform post. */}
          {rich("{period} · {timezone} time · {measuredLine}", {
            period: formatPeriod(data.from, data.to),
            timezone: data.timezone,
            measuredLine: measuredLine(totals.measured, totals.variants),
          })}
        </p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {/* "Published" would say more than a test run did: with test runs among them, the
              tile counts the posts that went out, and says some never really did. */}
          <Tile
            label={test ? t("Posts out") : t("Posts published")}
            value={formatCount(totals.posts)}
            note={test ? TEST_POSTS_TILE_NOTE : null}
          />
          <Tile
            label={t("Views")}
            value={formatMeasured(totals.views, totals)}
            note={withTest(null)}
          />
          <Tile
            label={t("Reach")}
            value={formatMeasured(totals.reach, totals)}
            note={withTest(null)}
          />
          <Tile
            label={t("Engagements")}
            value={formatMeasured(totals.engagements, totals)}
            note={withTest(null)}
          />
          <Tile
            label={t("Engagement rate")}
            value={formatRate(totals.engagementRate)}
            note={withTest(null)}
          />
          <Tile
            label={t("Against usual")}
            value={formatVsUsual(totals.vsBaseline)}
            note={withTest(
              standingOf(totals.vsBaseline) ? STANDING_LABEL[standingOf(totals.vsBaseline)!] : null,
            )}
          />
        </div>
        <p className="mt-3 text-xs leading-relaxed text-steel">{VS_USUAL_HELP}</p>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Breakdown
          title={t("By platform")}
          rows={data.byPlatform.map((row) => ({
            key: row.platform,
            label: PLATFORM_LABEL[row.platform],
            note: [
              row.baselineRate === null
                ? t("No usual rate yet")
                : t("Usual {rate}", { rate: formatRate(row.baselineRate) }),
              testOn((post) => post.platform === row.platform) ? TEST_FIGURES_NOTE : null,
            ]
              .filter(Boolean)
              .join(" · "),
            figures: row,
          }))}
        />
        <Breakdown
          title={t("By post type")}
          rows={data.byType.map((row) => ({
            key: row.type,
            label: <PostTypeChip type={row.type} />,
            note: testOn((post) => post.type === row.type) ? TEST_FIGURES_NOTE : null,
            figures: row,
          }))}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Highlights
          title={t("Doing best")}
          empty={t("Posts need numbers and a usual rate before they can be ranked.")}
          posts={data.best}
        />
        <Highlights
          title={t("Needs a look")}
          empty={t("Nothing is below its usual rate.")}
          // The API sends the lowest few; only the ones under their usual rate need a look.
          posts={data.worst.filter((post) => post.vsBaseline !== null && post.vsBaseline < 1)}
        />
      </div>

      <PostsTable posts={data.posts} timeZone={data.timezone} />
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
        <span dir="auto" className="truncate text-app-start">
          {post.title}
        </span>
      </Link>
      <span className="truncate text-xs text-steel">
        <UserText>{post.campaignName}</UserText> · {post.ref} · {PLATFORM_LABEL[post.platform]}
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
            <li
              key={post.variantId}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-4 py-3"
            >
              {/* The name keeps its own line; the test mark sits under it, never beside it. */}
              <span className="flex min-w-0 flex-1 basis-56 flex-col gap-1">
                <PostName post={post} />
                {provenanceOf(post).test ? (
                  <Badge tone="warning" className="self-start">
                    {t("Test numbers")}
                  </Badge>
                ) : null}
              </span>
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

/*
 * Every post. On a wide screen, one row per post across eight columns. On a phone only the post's
 * column shows, and what the other columns hold sits under its name: the figures, when it went out,
 * where the numbers come from and its signal, so nothing needs a sideways scroll.
 */
function PostsTable({
  posts,
  timeZone,
}: {
  posts: readonly ResultsPostDto[];
  /** The client's zone: every time here is said in it. */
  timeZone: string;
}) {
  const wide = "hidden sm:table-cell";
  return (
    <section aria-label={t("Every post")} className="rounded-xl border border-line bg-panel/40">
      <h2 className="border-b border-line px-4 py-3 font-display text-base font-medium text-paper">
        {t("Every post")}
      </h2>
      <div className="overflow-x-auto">
        {/* Fixed on a phone: the one column is the card's width, and a long title is cut short
            with an ellipsis instead of widening the table past the screen. */}
        <table className="w-full table-fixed text-start text-sm sm:min-w-[52rem] sm:table-auto">
          <thead className="text-xs text-steel">
            <tr>
              <th className="px-4 py-2 font-medium">{t("Post")}</th>
              <th className={cx(wide, "px-2 py-2 font-medium")}>{t("Published")}</th>
              <th className={cx(wide, "px-2 py-2 text-end font-medium")}>{t("Views")}</th>
              <th className={cx(wide, "px-2 py-2 text-end font-medium")}>{t("Reach")}</th>
              <th className={cx(wide, "px-2 py-2 text-end font-medium")}>{t("Rate")}</th>
              <th className={cx(wide, "px-2 py-2 text-end font-medium")}>{t("Against usual")}</th>
              <th className={cx(wide, "px-2 py-2 font-medium")}>{t("Numbers from")}</th>
              <th className={cx(wide, "px-4 py-2 font-medium")}>&nbsp;</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {posts.map((post) => {
              const standing = standingOf(post.vsBaseline);
              return (
                <tr key={post.variantId} className="border-t border-line align-top">
                  <td className="px-4 py-2.5 sm:max-w-72">
                    <PostName post={post} />
                    <PostOnPhone post={post} timeZone={timeZone} />
                  </td>
                  <td className={cx(wide, "px-2 py-2.5 whitespace-nowrap text-paper/80")}>
                    {/* A test run went out nowhere: its time is said as a test run's. */}
                    {post.dryRun ? `${outLabel(post)} ` : null}
                    {formatClientDateTime(post.publishedAt, timeZone)}
                  </td>
                  {post.capturedAt === null ? (
                    <td colSpan={4} className={cx(wide, "px-2 py-2.5 text-end text-steel")}>
                      {t("No numbers yet")}
                    </td>
                  ) : (
                    <>
                      <td className={cx(wide, "px-2 py-2.5 text-end text-paper/80")}>
                        {formatCount(post.views)}
                      </td>
                      <td className={cx(wide, "px-2 py-2.5 text-end text-paper/80")}>
                        {formatCount(post.reach)}
                      </td>
                      <td className={cx(wide, "px-2 py-2.5 text-end text-paper/80")}>
                        {formatRate(post.engagementRate)}
                      </td>
                      <td
                        className={cx(wide, "px-2 py-2.5 text-end text-paper")}
                        title={standing ? STANDING_LABEL[standing] : undefined}
                      >
                        {formatVsUsual(post.vsBaseline)}
                      </td>
                    </>
                  )}
                  <td className={cx(wide, "px-2 py-2.5 text-xs")}>
                    <NumbersSource post={post} timeZone={timeZone} />
                  </td>
                  <td className={cx(wide, "px-4 py-2.5 text-end")}>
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

/** A post's other columns, under its name on a phone: every line wraps to the screen. */
function PostOnPhone({ post, timeZone }: { post: ResultsPostDto; timeZone: string }) {
  const figures: ReadonlyArray<readonly [string, string]> =
    post.capturedAt === null
      ? []
      : [
          [t("Views"), formatCount(post.views)],
          [t("Reach"), formatCount(post.reach)],
          [t("Rate"), formatRate(post.engagementRate)],
          [t("Against usual"), formatVsUsual(post.vsBaseline)],
        ];
  return (
    <div className="mt-1.5 flex flex-col gap-1.5 text-xs sm:hidden">
      {figures.length === 0 ? (
        <p className="text-steel">{t("No numbers yet")}</p>
      ) : (
        <dl aria-label={t("Figures")} className="flex flex-wrap gap-x-4 gap-y-1">
          {figures.map(([label, value]) => (
            <div key={label} className="flex items-baseline gap-1">
              <dt className="text-steel">{label}</dt>
              <dd className="text-sm text-paper">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <p className="text-paper/80">
        {outLabel(post)} {formatClientDateTime(post.publishedAt, timeZone)}
      </p>
      <NumbersSource post={post} timeZone={timeZone} />
      {post.signal ? (
        <Badge tone={SIGNAL_TONE[post.signal]} className="self-start">
          {SIGNAL_LABEL[post.signal]}
        </Badge>
      ) : null}
    </div>
  );
}
