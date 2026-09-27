"use client";

import {
  APPROVAL_ROUND_MINUTES,
  MANUAL_MINUTES,
  PLATFORM_LABEL,
  type BaselineSource,
  type GrowthDto,
} from "@enmo/shared";
import { useId, useState, type ReactNode } from "react";
import { PostTypeChip } from "@/components/post/PlatformChips";
import { Badge } from "@/components/ui/Badge";
import {
  BRIEF_TO_LIVE_TARGET_HOURS,
  describeDuration,
  formatDuration,
  formatHoursSaved,
  formatPercent,
  formatRate,
  formatScore,
  formatWeek,
  scoredWeeks,
} from "./growth-model";
import { ScoreChart } from "./ScoreChart";

/*
 * The North Star (MASTER_PLAN §09, DESIGN §F "Growth dashboard v1"): Brief→Live and Brief→Ready
 * as medians over campaigns, the approval pass rate, hours saved (always labelled an estimate),
 * and the weekly mean score against the account baseline. Numbers stay in paper and steel; green
 * only marks a target met, which is a success.
 */

const BASELINE_SOURCE_LABEL: Readonly<Record<BaselineSource, string>> = {
  platform_history: "platform history",
  enmo_history: "ENMO history",
  default_benchmark: "default benchmark",
};

const HOURS_SAVED_RULE = `${Object.entries(MANUAL_MINUTES)
  .map(([type, minutes]) => `${type.toLowerCase()} ${minutes / 60} h`)
  .join(", ")} by hand, less ${APPROVAL_ROUND_MINUTES} minutes of review per approval round`;

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

export function GrowthTiles({ growth }: { growth: GrowthDto }) {
  const live = growth.briefToLiveMedianHours;
  const onTarget = live !== null && live <= BRIEF_TO_LIVE_TARGET_HOURS;
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Tile
        label="Brief → Live"
        value={formatDuration(live)}
        valueText={describeDuration(live)}
        badge={
          live === null ? null : (
            <Badge tone={onTarget ? "positive" : "muted"}>
              {onTarget ? "On target" : `Target < ${BRIEF_TO_LIVE_TARGET_HOURS} h`}
            </Badge>
          )
        }
      >
        {growth.campaignsLive > 0
          ? `Median over ${plural(growth.campaignsLive, "campaign")}, brief to last post live.`
          : "No campaign is fully live yet."}
      </Tile>
      <Tile
        label="Brief → Ready"
        value={formatDuration(growth.briefToReadyMedianHours)}
        valueText={describeDuration(growth.briefToReadyMedianHours)}
      >
        {growth.campaignsReady > 0
          ? `Median over ${plural(growth.campaignsReady, "campaign")}, brief to every post approved and slotted.`
          : "No campaign is fully approved yet."}
      </Tile>
      <Tile
        label="Approval pass rate"
        value={formatPercent(growth.approvalPassRate)}
        valueText={
          growth.approvalPassRate === null
            ? "not measured yet"
            : `${formatPercent(growth.approvalPassRate)} of approved posts`
        }
      >
        {growth.approvedPosts > 0
          ? `Approved in round 1 with no edits, of ${plural(growth.approvedPosts, "approved post")}.`
          : "No post has been approved yet."}
      </Tile>
      <Tile
        label="Hours saved"
        value={formatHoursSaved(growth.hoursSaved.value)}
        valueText={`about ${formatHoursSaved(growth.hoursSaved.value).replace(" h", " hours")}, an estimate`}
        badge={<Badge tone="muted">Estimate</Badge>}
        title={`An estimate: ${HOURS_SAVED_RULE}.`}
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
          "Counts live and scored posts against making them by hand."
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
      className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-panel/60 p-4"
    >
      <div className="flex min-h-6 items-center justify-between gap-2">
        <h3 className="font-mono text-[10px] tracking-[0.16em] text-steel uppercase">{label}</h3>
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
      className="flex min-w-0 flex-col gap-5 rounded-xl border border-line bg-panel/60 p-5"
    >
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h3
            id={headingId}
            className="font-mono text-[10px] tracking-[0.16em] text-steel uppercase"
          >
            Engagement vs baseline
          </h3>
          <p aria-live="polite" className="text-sm text-steel tabular-nums">
            {shown === undefined
              ? "Scores arrive 72 hours after a post goes live."
              : shown.meanScore === null
                ? `Week of ${formatWeek(shown.weekOf)} · no scored posts`
                : `Week of ${formatWeek(shown.weekOf)} · ${plural(shown.posts, "scored post")} · ${formatRate(shown.meanEngagementRate)} against ${formatRate(shown.baseline)}`}
          </p>
        </div>
        {shown ? (
          <div className="flex items-baseline gap-3 tabular-nums">
            <span className="font-display text-4xl leading-none font-medium tracking-tight text-paper">
              {formatScore(shown.meanScore)}
            </span>
            {change !== null ? (
              <span className="font-mono text-xs text-steel">
                {change >= 0 ? "+" : "−"}
                {Math.round(Math.abs(change) * 100)}% since {formatWeek(first!.weekOf)}
              </span>
            ) : null}
          </div>
        ) : null}
      </header>

      <ScoreChart weeks={growth.weeklyScores} active={active} onActiveChange={setActive} />

      {growth.baselines.length > 0 ? (
        <ul aria-label="Baselines" className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-steel">
          {growth.baselines.map((baseline) => (
            <li key={baseline.platform} className="tabular-nums">
              {PLATFORM_LABEL[baseline.platform]} baseline{" "}
              <span className="text-paper">{formatRate(baseline.engagementRate)}</span> (
              {BASELINE_SOURCE_LABEL[baseline.source]})
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
