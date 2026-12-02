"use client";

import { t } from "@/i18n";
import type { PublicReportResponse } from "@enmo/shared";
import { PLATFORM_LABEL } from "@/i18n/shared";
import { PostTypeChip } from "@/components/post/PlatformChips";
import { PublicLinkInvalid, PublicLinkLoading, PublicShell } from "@/components/public/PublicShell";
import { Button } from "@/components/ui/Button";
import { UserText } from "@/components/ui/UserText";
import { usePublicReport } from "@/hooks/useResults";
import { ApiError, errorMessage } from "@/lib/api";
import { Breakdown, Tile } from "./ResultsParts";
import {
  formatCount,
  formatDay,
  formatMeasured,
  formatPeriod,
  formatRate,
  formatVsUsual,
  STANDING_LABEL,
  standingOf,
  viewsLine,
  VS_USUAL_HELP,
} from "./results-model";
import { zoneName } from "@/lib/zone-name";

/*
 * /report/[token]: what a client opens from the link the team sent (Phase 2, unit E). No account:
 * the link is the key. The approved summary, the client's own numbers and its best posts, nothing
 * else. "Print" gives a clean PDF: the print rules below turn the dark page into dark text on
 * white and hide everything that is only for the screen.
 */

/** The page's colours are tokens; redefining them for print is all a light page needs. */
const PRINT_CSS = `@media print {
  :root {
    --color-void: #ffffff;
    --color-panel: #ffffff;
    --color-paper: #111111;
    --color-steel: #555555;
    --color-line: #d4d4d4;
  }
  html, body { background: #ffffff !important; }
  section, tr, li { break-inside: avoid; }
}`;

export function PublicReportScreen({ token }: { token: string }) {
  const page = usePublicReport(token);

  if (page.isError && page.error instanceof ApiError && page.error.status === 404) {
    return <PublicLinkInvalid />;
  }
  if (!page.data) {
    return page.isError ? (
      <PublicShell header={null} title={t("Report")}>
        <div role="alert" className="flex flex-col items-start gap-3">
          <p className="text-sm text-paper/80">{errorMessage(page.error)}</p>
          <Button variant="secondary" onClick={() => void page.refetch()}>
            {t("Try again")}
          </Button>
        </div>
      </PublicShell>
    ) : (
      <PublicLinkLoading />
    );
  }
  return <ReportPage data={page.data} />;
}

function ReportPage({ data }: { data: PublicReportResponse }) {
  const { header, report } = data;
  const { totals } = report;
  const standing = standingOf(totals.vsBaseline);
  const paragraphs = report.summary
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);

  return (
    <PublicShell header={header} title={report.title}>
      <style>{PRINT_CSS}</style>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-steel">
          {t("{period} · {timezone} time", {
            period: formatPeriod(report.periodStart, report.periodEnd),
            timezone: zoneName(report.timezone),
          })}
        </p>
        <Button
          variant="secondary"
          size="sm"
          className="print:hidden"
          onClick={() => window.print()}
        >
          {t("Print or save as PDF")}
        </Button>
      </div>

      {paragraphs.length > 0 ? (
        <section aria-label={t("Summary")} className="mb-8 flex flex-col gap-4">
          {paragraphs.map((paragraph, index) => (
            <p key={index} className="text-[15px] leading-relaxed text-paper/90">
              <UserText>{paragraph}</UserText>
            </p>
          ))}
        </section>
      ) : null}

      {totals.variants === 0 ? (
        <p className="text-sm text-steel">{t("No posts were published in this period.")}</p>
      ) : (
        <div className="flex flex-col gap-8">
          <section aria-label={t("Totals")}>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Tile label={t("Posts published")} value={formatCount(totals.posts)} />
              <Tile label={t("Views")} value={formatMeasured(totals.views, totals)} />
              <Tile label={t("Reach")} value={formatMeasured(totals.reach, totals)} />
              <Tile
                label={t("Likes, comments, shares and saves")}
                value={formatMeasured(totals.engagements, totals)}
              />
              <Tile label={t("Engagement rate")} value={formatRate(totals.engagementRate)} />
              <Tile
                label={t("Against your usual")}
                value={formatVsUsual(totals.vsBaseline)}
                note={standing ? STANDING_LABEL[standing] : null}
              />
            </div>
            <p className="mt-3 text-xs leading-relaxed text-steel">{VS_USUAL_HELP}</p>
            {totals.measured < totals.variants ? (
              <p className="mt-2 text-xs text-steel">
                {t(
                  "Numbers for {count} of {total} posts were not in yet when this report was made, and are not counted.",
                  { count: totals.variants - totals.measured, total: totals.variants },
                )}
              </p>
            ) : null}
          </section>

          <Breakdown
            title={t("By platform")}
            rows={report.byPlatform.map((row) => ({
              key: row.platform,
              label: PLATFORM_LABEL[row.platform],
              note:
                row.baselineRate === null
                  ? null
                  : t("Usual {rate}", { rate: formatRate(row.baselineRate) }),
              figures: row,
            }))}
          />
          <Breakdown
            title={t("By post type")}
            rows={report.byType.map((row) => ({
              key: row.type,
              label: <PostTypeChip type={row.type} />,
              note: null,
              figures: row,
            }))}
          />

          {report.topPosts.length > 0 ? (
            <section
              aria-label={t("Top posts")}
              className="rounded-xl border border-line bg-panel/40"
            >
              <h2 className="border-b border-line px-4 py-3 font-display text-base font-medium text-paper">
                {t("Top posts")}
              </h2>
              <ol className="divide-y divide-line">
                {report.topPosts.map((post) => (
                  <li
                    key={`${post.platform}:${post.publishedAt}:${post.title}`}
                    className="flex items-center justify-between gap-4 px-4 py-3"
                  >
                    <span className="flex min-w-0 flex-col">
                      {post.liveUrl ? (
                        <a
                          dir="auto"
                          href={post.liveUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="truncate text-paper underline decoration-paper/20 underline-offset-4 hover:decoration-paper/60 text-app-start"
                        >
                          {post.title}
                        </a>
                      ) : (
                        <span dir="auto" className="truncate text-paper text-app-start">
                          {post.title}
                        </span>
                      )}
                      <span className="text-xs text-steel">
                        {PLATFORM_LABEL[post.platform]} · {formatDay(post.publishedAt.slice(0, 10))}
                      </span>
                    </span>
                    <span className="flex flex-none flex-col items-end text-sm tabular-nums">
                      <span className="font-medium text-paper">
                        {formatVsUsual(post.vsBaseline)}
                      </span>
                      <span className="text-xs text-steel">
                        {viewsLine(post.views, post.engagementRate)}
                      </span>
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
        </div>
      )}
    </PublicShell>
  );
}
