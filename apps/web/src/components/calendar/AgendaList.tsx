"use client";

import { t } from "@/i18n";
import type { CalendarItemDto } from "@enmo/shared";
import { formatDayLabel, type AgendaDay } from "./calendar-model";
import { EventChip } from "./CalendarEvent";

/*
 * The month as an agenda, for phones (below 768px): the days that have something on them, in
 * order, each with its posts as the same chips the grid uses. Nothing here drags; a post opens
 * its dialog, which has "Move to date".
 */

export function AgendaList({
  days,
  today,
  viewerZone,
  showClient,
  onOpen,
}: {
  days: readonly AgendaDay[];
  today: string;
  viewerZone: string;
  showClient: boolean;
  onOpen: (item: CalendarItemDto) => void;
}) {
  if (days.length === 0) {
    return <p className="py-10 text-center text-sm text-steel">{t("Nothing this month.")}</p>;
  }
  return (
    <ol aria-label={t("Agenda")} className="flex flex-col gap-3">
      {days.map(({ day, entries }) => (
        <li key={day} className="rounded-2xl border border-line bg-panel p-3">
          <h3 className="mb-2 flex items-center gap-2 text-[13px] font-semibold text-paper">
            {formatDayLabel(day)}
            {day === today ? (
              <span className="rounded-full bg-enmo-soft px-2 py-px text-xs font-medium text-enmo">
                {t("Today")}
              </span>
            ) : null}
          </h3>
          <ul className="flex flex-col gap-1.5">
            {entries.map((entry) => (
              <li key={entry.item.id} className="min-w-0">
                <EventChip
                  entry={entry}
                  viewerZone={viewerZone}
                  showClient={showClient}
                  roomy
                  onOpen={() => onOpen(entry.item)}
                />
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}
