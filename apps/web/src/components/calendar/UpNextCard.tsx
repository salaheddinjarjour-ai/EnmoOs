"use client";

import { rich, t } from "@/i18n";
import type { CalendarJobItem } from "@enmo/shared";
import { PLATFORM_LABEL } from "@/i18n/shared";
import { PLATFORM_DOT } from "@/components/clients/platforms";
import { cx } from "@/components/ui/cx";
import { formatDayTimeIn, formatMonth } from "./calendar-model";

/*
 * "Up next" beside the month: the next few scheduled posts in the month on screen, soonest first,
 * so nobody scrolls below the grid to find them. Each opens the same dialog as its chip.
 */

export function UpNextCard({
  items,
  month,
  onOpen,
  className,
}: {
  items: readonly CalendarJobItem[];
  month: string;
  onOpen: (item: CalendarJobItem) => void;
  className?: string;
}) {
  return (
    <section
      aria-labelledby="calendar-up-next"
      className={cx("card-shadow rounded-2xl border border-line bg-panel", className)}
    >
      <header className="flex items-baseline justify-between gap-3 border-b border-line px-4 py-3.5">
        <h2
          id="calendar-up-next"
          className="font-display text-[15px] font-semibold tracking-tight text-paper"
        >
          {t("Up next")}
        </h2>
        {items.length > 0 ? (
          <span className="text-xs font-medium tabular-nums text-steel">{items.length}</span>
        ) : null}
      </header>
      {items.length === 0 ? (
        <p className="px-4 py-5 text-sm leading-relaxed text-steel">
          {rich("Nothing is scheduled to go out in {month} from now on.", {
            month: formatMonth(month),
          })}
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5 p-2">
          {items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => onOpen(item)}
                className="flex w-full items-center gap-3 rounded-xl bg-raised px-3 py-2.5 text-start transition-colors duration-200 hover:bg-paper/[0.07]"
              >
                <span
                  aria-hidden
                  className={cx("h-8 w-[3px] flex-none rounded-full", PLATFORM_DOT[item.platform])}
                />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span
                    dir="auto"
                    className="truncate text-[13px] font-medium text-paper text-app-start"
                  >
                    {item.clientName}
                  </span>
                  <span className="truncate text-xs text-steel">
                    {PLATFORM_LABEL[item.platform]} ·{" "}
                    {formatDayTimeIn(item.scheduledFor, item.timezone)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
