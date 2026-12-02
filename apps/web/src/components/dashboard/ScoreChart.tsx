"use client";

import { t } from "@/i18n";
import type { WeeklyScoreDto } from "@enmo/shared";
import { useMemo, type KeyboardEvent, type PointerEvent } from "react";
import { usePhone } from "@/lib/use-compact";
import {
  formatRate,
  formatScore,
  formatWeek,
  nearestPoint,
  PHONE_SCORE_CHART_SIZE,
  SCORE_CHART_SIZE,
  scoreChartModel,
  scoreSummary,
} from "./growth-model";

/*
 * Weekly mean score against the baseline, in plain SVG (no chart library): the score as a 2px
 * paper line with ringed markers, the baseline (1×, the account's ordinary post) dashed in steel,
 * hairline gridlines, the newest week labelled at the line's end. A pointer or the arrow keys pick
 * a week (a crosshair marks it) and the caller reads it out beside the chart, never over the line;
 * the same numbers sit in a visually hidden table for screen readers.
 */

const PAPER = "var(--color-paper)";
const STEEL = "var(--color-steel)";
const PANEL = "var(--color-panel)";
const GRID = "var(--color-line)";

export function ScoreChart({
  weeks,
  active,
  onActiveChange: setActive,
}: {
  weeks: readonly WeeklyScoreDto[];
  /** The week picked by pointer or keyboard (an index into `weeks`), or null. */
  active: number | null;
  onActiveChange: (index: number | null) => void;
}) {
  const chartSize = usePhone() ? PHONE_SCORE_CHART_SIZE : SCORE_CHART_SIZE;
  const model = useMemo(() => scoreChartModel(weeks, chartSize), [weeks, chartSize]);
  const summary = useMemo(() => scoreSummary(weeks), [weeks]);
  const activePoint = active === null ? null : (model.points[active] ?? null);
  const { size, plot } = model;

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width === 0) return;
    const x = ((event.clientX - box.left) / box.width) * size.width;
    setActive(nearestPoint(model, x)?.index ?? null);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const last = model.points.length - 1;
    if (last < 0) return;
    const current = active ?? model.latest?.index ?? last;
    const next = {
      ArrowRight: Math.min(last, current + 1),
      ArrowLeft: Math.max(0, current - 1),
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setActive(next);
  }

  return (
    <figure className="flex flex-col gap-3">
      <div
        role="img"
        // Weeks run left to right in both languages, and SVG text is anchored by it.
        dir="ltr"
        aria-label={summary}
        tabIndex={0}
        onPointerMove={onPointerMove}
        onPointerLeave={() => setActive(null)}
        onFocus={() => setActive(model.latest?.index ?? null)}
        onBlur={() => setActive(null)}
        onKeyDown={onKeyDown}
        className="relative touch-pan-y rounded-lg focus-visible:outline-offset-4"
      >
        <svg
          aria-hidden
          viewBox={`0 0 ${size.width} ${size.height}`}
          className="block h-auto w-full overflow-visible tabular-nums text-xs "
        >
          {model.ticks.map((tick) => (
            <g key={tick.value}>
              <line
                x1={plot.left}
                x2={plot.right}
                y1={tick.y}
                y2={tick.y}
                stroke={GRID}
                strokeWidth={1}
                shapeRendering="crispEdges"
              />
              <text x={plot.left - 8} y={tick.y} dy="0.32em" textAnchor="end" fill={STEEL}>
                {tick.label}
              </text>
            </g>
          ))}

          {model.points
            .filter((point) => point.labelled)
            .map((point) => (
              <text
                key={point.week.weekOf}
                x={point.x}
                y={plot.bottom + 18}
                textAnchor="middle"
                fill={STEEL}
                opacity={point.y === null ? 0.5 : 1}
              >
                {formatWeek(point.week.weekOf)}
              </text>
            ))}

          <line
            x1={plot.left}
            x2={plot.right}
            y1={model.baselineY}
            y2={model.baselineY}
            stroke={STEEL}
            strokeWidth={1.5}
            strokeDasharray="5 5"
          />
          <text x={plot.right + 8} y={model.baselineY} dy="0.32em" fill={STEEL}>
            {t("Baseline")}
          </text>

          {activePoint ? (
            <line
              x1={activePoint.x}
              x2={activePoint.x}
              y1={plot.top}
              y2={plot.bottom}
              stroke={PAPER}
              strokeOpacity={0.24}
              strokeWidth={1}
              shapeRendering="crispEdges"
            />
          ) : null}

          {model.segments.map((path) => (
            <path
              key={path}
              d={path}
              fill="none"
              stroke={PAPER}
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}

          {model.points.map((point) =>
            point.y === null ? null : (
              <circle
                key={point.week.weekOf}
                cx={point.x}
                cy={point.y}
                r={point.index === active ? 5 : 4}
                fill={PAPER}
                stroke={PANEL}
                strokeWidth={2}
              />
            ),
          )}

          {model.latest && model.latest.y !== null ? (
            <text
              x={model.latest.x + 10}
              y={model.latest.y}
              dy="0.32em"
              fill={PAPER}
              className="text-xs"
            >
              {formatScore(model.latest.week.meanScore)}
            </text>
          ) : null}
        </svg>
      </div>

      <figcaption className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-steel">
        <LegendKey>{t("Mean score of the week's posts")}</LegendKey>
        <LegendKey dashed>{t("Baseline: the account's ordinary post (1×)")}</LegendKey>
      </figcaption>

      {/* A table ignores the 1px box sr-only gives it and would widen the page: its wrapper clips it. */}
      <div className="sr-only">
        <table>
          <caption>{t("Weekly mean score against the baseline")}</caption>
          <thead>
            <tr>
              <th scope="col">{t("Week of")}</th>
              <th scope="col">{t("Mean score")}</th>
              <th scope="col">{t("Engagement rate")}</th>
              <th scope="col">{t("Baseline rate")}</th>
              <th scope="col">{t("Scored posts")}</th>
            </tr>
          </thead>
          <tbody>
            {weeks.map((week) => (
              <tr key={week.weekOf}>
                <th scope="row">{week.weekOf}</th>
                <td>{formatScore(week.meanScore)}</td>
                <td>{formatRate(week.meanEngagementRate)}</td>
                <td>{formatRate(week.baseline)}</td>
                <td>{week.posts}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

function LegendKey({ dashed = false, children }: { dashed?: boolean; children: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <svg aria-hidden width="18" height="6" viewBox="0 0 18 6" className="shrink-0">
        <line
          x1="1"
          x2="17"
          y1="3"
          y2="3"
          stroke={dashed ? STEEL : PAPER}
          strokeWidth={dashed ? 1.5 : 2}
          strokeDasharray={dashed ? "4 3" : undefined}
          strokeLinecap="round"
        />
      </svg>
      {children}
    </span>
  );
}
