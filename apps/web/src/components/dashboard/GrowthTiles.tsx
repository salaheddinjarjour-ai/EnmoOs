"use client";

import { rich, t, tPlural } from "@/i18n";
import {
  APPROVAL_ROUND_MINUTES,
  MANUAL_MINUTES,
  type BaselineSource,
  type GrowthDto,
  type PostType,
} from "@enmo/shared";
import { PLATFORM_LABEL } from "@/i18n/shared";
import { useId, useState, type ReactNode } from "react";
import { PostTypeChip } from "@/components/post/PlatformChips";
import { Badge } from "@/components/ui/Badge";
import {
  BRIEF_TO_LIVE_TARGET_HOURS,
  describeDuration,
  describeHoursSaved,
  formatDuration,
  formatHoursSaved,
  formatPercent,
  formatRate,
  formatScore,
  formatWeek,
  scoredWeeks,
} from "./growth-model";
import { ScoreChart } from "./ScoreChart";
import { commaList } from "@/lib/comma-list";

/*
 * The North Star (MASTER_PLAN §09, DESIGN §F "Growth dashboard v1"): Brief→Live and Brief→Ready
 * as medians over campaigns, the approval pass rate, hours saved (always labelled an estimate),
 * and the weekly mean score against the account baseline. Numbers stay in paper and steel; green
 * only marks a target met, which is a success.
 */

const BASELINE_SOURCE_LABEL: Readonly<Record<BaselineSource, string>> = {
  platform_history: t("platform history"),
  enmo_history: t("ENMO history"),
  default_benchmark: t("default benchmark"),
};

/** How long one post of each type takes by hand. */
const BY_HAND: Readonly<Record<PostType, (hours: number) => string>> = {
  REEL: (hours) => t("reel {hours} h", { hours }),
  TIKTOK: (hours) => t("tiktok {hours} h", { hours }),
  CAROUSEL: (hours) => t("carousel {hours} h", { hours }),
  STATIC: (hours) => t("static {hours} h", { hours }),
  STORY: (hours) => t("story {hours} h", { hours }),
};

const HOURS_SAVED_RULE = t(
  "An estimate: {entries} by hand, less {count} minutes of review per approval round.",
  {
    entries: commaList(
      (Object.entries(MANUAL_MINUTES) as [PostType, number][]).map(([type, minutes]) =>
        BY_HAND[type](minutes / 60),
      ),
    ),
    count: APPROVAL_ROUND_MINUTES,
  },
);

export function GrowthTiles({ growth }: { growth: GrowthDto }) {
  const live = growth.briefToLiveMedianHours;
  const onTarget = live !== null && live <= BRIEF_TO_LIVE_TARGET_HOURS;
  return (
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <Tile
        label={t("Brief → Live")}
        value={formatDuration(live)}
        valueText={describeDuration(live)}
        badge={
          live === null ? null : (
            <Badge tone={onTarget ? "positive" : "muted"}>
              {onTarget
                ? t("On target")
                : t("Target < {hours} h", { hours: BRIEF_TO_LIVE_TARGET_HOURS })}
            </Badge>
          )
        }
      >
        {growth.campaignsLive > 0
          ? tPlural(growth.campaignsLive, {
              one: "Median over {count} campaign, brief to last post live.",
              other: "Median over {count} campaigns, brief to last post live.",
            })
          : t("No campaign is fully live yet.")}
      </Tile>
      <Tile
        label={t("Brief → Ready")}
        value={formatDuration(growth.briefToReadyMedianHours)}
        valueText={describeDuration(growth.briefToReadyMedianHours)}
      >
        {growth.campaignsReady > 0
          ? tPlural(growth.campaignsReady, {
              one: "Median over {count} campaign, brief to every post approved and slotted.",
              other: "Median over {count} campaigns, brief to every post approved and slotted.",
            })
          : t("No campaign is fully approved yet.")}
      </Tile>
      <Tile
        label={t("Approval pass rate")}
        value={formatPercent(growth.approvalPassRate)}
        valueText={
          growth.approvalPassRate === null
            ? t("not measured yet")
            : t("{percent} of approved posts", { percent: formatPercent(growth.approvalPassRate) })
        }
      >
        {growth.approvedPosts > 0
          ? tPlural(growth.approvedPosts, {
              one: "Approved in round 1 with no edits, of {count} approved post.",
              other: "Approved in round 1 with no edits, of {count} approved posts.",
            })
          : t("No post has been approved yet.")}
      </Tile>
      <Tile
        label={t("Hours saved")}
        value={formatHoursSaved(growth.hoursSaved.value)}
        valueText={describeHoursSaved(growth.hoursSaved.value)}
        badge={<Badge tone="muted">{t("Estimate")}</Badge>}
        title={HOURS_SAVED_RULE}
      >
        {growth.hoursSaved.perType.length > 0 ? (
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            {growth.hoursSaved.perType.map((entry) => (
              <span key={entry.type} className="inline-flex items-center gap-1.5 tabular-nums">
                <PostTypeChip type={entry.type} />
                {formatHoursSaved(entry.hours)}
              </span>
            ))}
          </span>
        ) : (
          t("Counts live and scored posts against making them by hand.")
        )}
      </Tile>
    </div>
  );
}

function Tile({
  label,
  value,
  valueText,
  badge,
  title,
  children,
}: {
  label: string;
  value: string;
  /** What a screen reader hears for the value ("36 hours" rather than "36 h"). */
  valueText: string;
  badge?: ReactNode;
  title?: string;
  children: ReactNode;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      title={title}
      className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-panel/60 p-3.5 sm:p-4"
    >
      <div className="flex min-h-6 flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <h3 className="text-xs text-steel font-medium">{label}</h3>
        {badge}
      </div>
      <p className="font-display text-3xl leading-none font-medium tracking-tight text-paper tabular-nums">
        <span aria-hidden>{value}</span>
        <span className="sr-only">{valueText}</span>
      </p>
      <div className="text-xs leading-relaxed text-steel">{children}</div>
    </div>
  );
}

/**
 * The weekly score line with the newest scored week up front; pointing at (or arrowing to) a week
 * reads that week out here instead, so no readout ever sits on the line.
 */
export function WeeklyScoreCard({ growth }: { growth: GrowthDto }) {
  const headingId = useId();
  const [active, setActive] = useState<number | null>(null);
  const scored = scoredWeeks(growth.weeklyScores);
  const first = scored[0];
  const shown = (active === null ? null : growth.weeklyScores[active]) ?? scored.at(-1);
  const change =
    first && shown?.meanScore != null && shown !== first
      ? shown.meanScore / first.meanScore! - 1
      : null;

  return (
    <section
      aria-labelledby={headingId}
      className="flex min-w-0 flex-col gap-5 rounded-xl border border-line bg-panel/60 p-4 sm:p-5"
    >
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h3 id={headingId} className="text-xs text-steel font-medium">
            {t("Engagement vs baseline")}
          </h3>
          <p aria-live="polite" className="text-sm text-steel tabular-nums">
            {shown === undefined
              ? t("Scores arrive 72 hours after a post goes live.")
              : shown.meanScore === null
                ? t("Week of {week} · no scored posts", { week: formatWeek(shown.weekOf) })
                : tPlural(
                    shown.posts,
                    {
                      one: "Week of {week} · {count} scored post · {rate} against {baseline}",
                      other: "Week of {week} · {count} scored posts · {rate} against {baseline}",
                    },
                    {
                      week: formatWeek(shown.weekOf),
                      rate: formatRate(shown.meanEngagementRate),
                      baseline: formatRate(shown.baseline),
                    },
                  )}
          </p>
        </div>
        {shown ? (
          <div className="flex items-baseline gap-3 tabular-nums">
            <span className="font-display text-4xl leading-none font-medium tracking-tight text-paper">
              {formatScore(shown.meanScore)}
            </span>
            {change !== null ? (
              <span className="tabular-nums text-xs text-steel">
                {change >= 0
                  ? t("+{percent}% since {week}", {
                      percent: Math.round(Math.abs(change) * 100),
                      week: formatWeek(first!.weekOf),
                    })
                  : t("−{percent}% since {week}", {
                      percent: Math.round(Math.abs(change) * 100),
                      week: formatWeek(first!.weekOf),
                    })}
              </span>
            ) : null}
          </div>
        ) : null}
      </header>

      <ScoreChart weeks={growth.weeklyScores} active={active} onActiveChange={setActive} />

      {growth.baselines.length > 0 ? (
        <ul
          aria-label={t("Baselines")}
          className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-steel"
        >
          {growth.baselines.map((baseline) => (
            <li key={baseline.platform} className="tabular-nums">
              {rich("{platform} baseline {rate} ({source})", {
                platform: PLATFORM_LABEL[baseline.platform],
                rate: <span className="text-paper">{formatRate(baseline.engagementRate)}</span>,
                source: BASELINE_SOURCE_LABEL[baseline.source],
              })}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
