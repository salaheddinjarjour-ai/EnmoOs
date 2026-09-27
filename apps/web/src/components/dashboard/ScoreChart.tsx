"use client";

import type { WeeklyScoreDto } from "@enmo/shared";
import { useMemo, useState, type KeyboardEvent, type PointerEvent } from "react";
import {
  formatRate,
  formatScore,
  formatWeek,
  nearestPoint,
  scoreChartModel,
  scoreSummary,
  type ChartPoint,
  type ChartSize,
} from "./growth-model";

/*
 * Weekly mean score against the baseline, in plain SVG (no chart library): the score as a 2px
 * paper line with ringed markers, the baseline (1×, the account's ordinary post) dashed in steel,
 * hairline gridlines, the newest week labelled at the line's end. A pointer or the arrow keys pick
 * a week for the readout; the same numbers sit in a visually hidden table for screen readers.
 */

const PAPER = "var(--color-paper)";
const STEEL = "var(--color-steel)";
const PANEL = "var(--color-panel)";
const GRID = "var(--color-line)";

export function ScoreChart({ weeks }: { weeks: readonly WeeklyScoreDto[] }) {
  const model = useMemo(() => scoreChartModel(weeks), [weeks]);
  const summary = useMemo(() => scoreSummary(weeks), [weeks]);
  const [active, setActive] = useState<number | null>(null);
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
        aria-label={summary}
        tabIndex={0}
        onPointerMove={onPointerMove}
        onPointerLeave={() => setActive(null)}
        onFocus={() => setActive(model.latest?.index ?? null)}
        onBlur={() => setActive(null)}
        onKeyDown={onKeyDown}
        className="relative rounded-lg focus-visible:outline-offset-4"
      >
        <svg
          aria-hidden
          viewBox={`0 0 ${size.width} ${size.height}`}
          className="block h-auto w-full overflow-visible font-mono text-[10px] tabular-nums"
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
            Baseline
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
              className="text-[11px]"
            >
              {formatScore(model.latest.week.meanScore)}
            </text>
          ) : null}
        </svg>
        {activePoint ? <Readout point={activePoint} size={size} /> : null}
      </div>

      <figcaption className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-steel">
        <LegendKey>Mean score of the week&apos;s posts</LegendKey>
        <LegendKey dashed>Baseline: the account&apos;s ordinary post (1×)</LegendKey>
      </figcaption>

      {/* A table ignores the 1px box sr-only gives it and would widen the page: its wrapper clips it. */}
      <div className="sr-only">
        <table>
          <caption>Weekly mean score against the baseline</caption>
          <thead>
            <tr>
              <th scope="col">Week of</th>
              <th scope="col">Mean score</th>
              <th scope="col">Engagement rate</th>
              <th scope="col">Baseline rate</th>
              <th scope="col">Scored posts</th>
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

function Readout({ point, size }: { point: ChartPoint; size: ChartSize }) {
  const { week } = point;
  const fraction = point.x / size.width;
  // Beside the crosshair, on the side away from the point, so the readout never hides the line.
  const high = point.y !== null && point.y < size.height / 2;
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute z-10 min-w-40 rounded-lg border border-line bg-panel/95 px-3 py-2 text-xs shadow-[0_12px_32px_-16px_rgb(0_0_0/0.9)] backdrop-blur"
      style={{
        left: `${fraction * 100}%`,
        ...(high ? { bottom: "2.5rem" } : { top: 0 }),
        transform: `translateX(${fraction > 0.6 ? "calc(-100% - 12px)" : "12px"})`,
      }}
    >
      <p className="font-mono text-[10px] tracking-[0.12em] text-steel uppercase">
        Week of {formatWeek(week.weekOf)}
      </p>
      {week.meanScore === null ? (
        <p className="mt-1 text-steel">No scored posts</p>
      ) : (
        <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 tabular-nums">
          <dt className="flex items-center gap-1.5 text-steel">
            <span aria-hidden className="h-0.5 w-3 rounded-full bg-paper" />
            Score
          </dt>
          <dd className="text-right font-medium text-paper">{formatScore(week.meanScore)}</dd>
          <dt className="text-steel">Engagement</dt>
          <dd className="text-right text-paper">{formatRate(week.meanEngagementRate)}</dd>
          <dt className="flex items-center gap-1.5 text-steel">
            <span aria-hidden className="w-3 border-t border-dashed border-steel" />
            Baseline
          </dt>
          <dd className="text-right text-paper">{formatRate(week.baseline)}</dd>
          <dt className="text-steel">Posts</dt>
          <dd className="text-right text-paper">{week.posts}</dd>
        </dl>
      )}
    </div>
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
