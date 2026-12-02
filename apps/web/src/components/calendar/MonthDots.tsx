"use client";

import { t, tPlural } from "@/i18n";
import { cx } from "@/components/ui/cx";
import {
  formatDayLabel,
  monthOf,
  WEEKDAY_LABELS,
  WEEKDAY_SHORT_LABELS,
  type CalendarEntry,
  type MonthGrid,
} from "./calendar-model";

/*
 * The month at a glance, for phones (below 768px): the whole month in one screen, a dot for each
 * post on a day (three at most), over the agenda that spells them out. A day with posts opens its
 * list; an empty one has nothing to open, so it is not a button.
 */

/** Dots drawn on a day; the agenda and the day's list carry the real count. */
const MAX_DOTS = 3;

export function MonthDots({
  grid,
  byDay,
  today,
  onShowDay,
}: {
  grid: MonthGrid;
  byDay: ReadonlyMap<string, CalendarEntry[]>;
  today: string;
  onShowDay: (day: string) => void;
}) {
  return (
    <div className="rounded-2xl border border-line bg-panel p-2">
      <table className="w-full table-fixed border-collapse text-center">
        <caption className="sr-only">{t("The month, with the days that have posts")}</caption>
        <thead>
          <tr>
            {WEEKDAY_LABELS.map((weekday, index) => (
              <th
                key={weekday}
                scope="col"
                abbr={weekday}
                className="py-1.5 text-[11px] font-medium text-steel"
              >
                {WEEKDAY_SHORT_LABELS[index]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {grid.weeks.map((week) => (
            <tr key={week[0]}>
              {week.map((day) => (
                <td key={day} className="p-0">
                  <Day
                    day={day}
                    inMonth={monthOf(day) === grid.month}
                    isToday={day === today}
                    count={byDay.get(day)?.length ?? 0}
                    onShow={() => onShowDay(day)}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Day({
  day,
  inMonth,
  isToday,
  count,
  onShow,
}: {
  day: string;
  inMonth: boolean;
  isToday: boolean;
  count: number;
  onShow: () => void;
}) {
  const face = (
    <>
      <span
        className={cx(
          "flex size-7 items-center justify-center rounded-full text-sm tabular-nums",
          isToday
            ? "bg-enmo font-semibold text-on-enmo"
            : inMonth
              ? cx("text-paper", count > 0 && "font-semibold")
              : // Muted, never faded: a day of the next month still has to be readable.
                "text-steel",
        )}
      >
        {Number(day.slice(8))}
      </span>
      <span aria-hidden className="flex h-1.5 items-center gap-0.5">
        {Array.from({ length: Math.min(count, MAX_DOTS) }, (_, index) => (
          <span key={index} className="size-1.5 rounded-full bg-enmo" />
        ))}
      </span>
    </>
  );
  const box = "mx-auto flex h-12 w-full flex-col items-center justify-center gap-0.5 rounded-xl";
  return count > 0 ? (
    <button
      type="button"
      onClick={onShow}
      aria-label={tPlural(
        count,
        { one: "{day}, {count} post", other: "{day}, {count} posts" },
        { day: formatDayLabel(day) },
      )}
      className={box}
    >
      {face}
    </button>
  ) : (
    <span className={box}>{face}</span>
  );
}
