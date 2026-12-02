"use client";

import { rich, t } from "@/i18n";
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type DragStartEvent,
  type ScreenReaderInstructions,
} from "@dnd-kit/core";
import type { CalendarItemDto, CalendarJobItem } from "@enmo/shared";
import { PLATFORM_LABEL } from "@/i18n/shared";
import { useState } from "react";
import { cx } from "@/components/ui/cx";
import {
  clientChips,
  clientTone,
  formatDayLabel,
  formatShortDay,
  isReschedulable,
  monthOf,
  WEEKDAY_LABELS,
  type CalendarEntry,
  type MonthGrid as MonthGridDays,
} from "./calendar-model";
import { CalendarEvent, EventChip } from "./CalendarEvent";

/*
 * The month (DESIGN §G "calendar/MonthGrid"): Monday-to-Sunday weeks, each day listing the items
 * on it. A SCHEDULED job drags (pointer only, after a few pixels so a click still opens it) onto
 * another day, today or later; the drop asks for that day and the optimizer picks the hour. The
 * table keeps the days navigable for screen readers; moving by keyboard goes through the item's
 * "Move to date".
 *
 * "By client" (UI revision R20) folds each day to one chip per client with its count; a chip opens
 * that client's day, where each post opens as before (and moves with "Move to date").
 */

/** Items a cell shows before "+N more". */
const VISIBLE_PER_DAY = 3;

const SCREEN_READER_INSTRUCTIONS: ScreenReaderInstructions = {
  draggable: t(
    "Drag with a pointer to move this post to another day. With the keyboard, press Enter to open it and choose Move to date.",
  ),
};

function itemName(item: CalendarItemDto): string {
  return t("{clientName} on {platform}", {
    clientName: item.clientName,
    platform: PLATFORM_LABEL[item.platform],
  });
}

function entryOf(data: unknown): CalendarEntry | null {
  const entry = (data as { entry?: CalendarEntry } | undefined)?.entry;
  return entry ?? null;
}

const ANNOUNCEMENTS: Announcements = {
  onDragStart: ({ active }) => {
    const entry = entryOf(active.data.current);
    return entry ? t("Picked up {itemName}.", { itemName: itemName(entry.item) }) : undefined;
  },
  onDragOver: ({ over }) =>
    over
      ? t("Over {dayLabel}.", { dayLabel: formatDayLabel(String(over.id)) })
      : t("Not over a day you can move it to."),
  onDragEnd: ({ over }) =>
    over
      ? t("Dropped on {dayLabel}; finding the best hour that day.", {
          dayLabel: formatDayLabel(String(over.id)),
        })
      : t("Dropped outside the calendar; nothing moved."),
  onDragCancel: () => t("Move cancelled."),
};

export interface MonthGridProps {
  grid: MonthGridDays;
  byDay: ReadonlyMap<string, CalendarEntry[]>;
  today: string;
  viewerZone: string;
  canReschedule: boolean;
  onMove: (item: CalendarJobItem, date: string) => void;
  onOpen: (item: CalendarItemDto) => void;
  /** Opens a day's list: every item, or one client's when `clientId` is given. */
  onShowDay: (date: string, clientId?: string) => void;
  /** One chip per client per day instead of one per post. */
  byClient?: boolean;
  /** Name the client on each chip (off when the month is one client's). */
  showClient?: boolean;
}

export function MonthGrid({
  grid,
  byDay,
  today,
  viewerZone,
  canReschedule,
  onMove,
  onOpen,
  onShowDay,
  byClient = false,
  showClient = true,
}: MonthGridProps) {
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // A finger holds first, so a swipe over a chip still scrolls (tablets).
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
  );
  const [dragging, setDragging] = useState<CalendarEntry | null>(null);

  function start({ active }: DragStartEvent) {
    setDragging(entryOf(active.data.current));
  }

  function end({ active, over }: DragEndEvent) {
    setDragging(null);
    const entry = entryOf(active.data.current);
    if (!entry || !over || !isReschedulable(entry.item)) return;
    const date = String(over.id);
    if (date !== entry.date) onMove(entry.item, date);
  }

  return (
    <DndContext
      id="calendar-month"
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={start}
      onDragEnd={end}
      onDragCancel={() => setDragging(null)}
      accessibility={{
        announcements: ANNOUNCEMENTS,
        screenReaderInstructions: SCREEN_READER_INSTRUCTIONS,
      }}
    >
      <div className="-mx-2 overflow-x-auto px-2 pb-2">
        <table className="w-full min-w-[44rem] table-fixed border-separate border-spacing-1">
          <caption className="sr-only">
            {t("Publish jobs and planned posts by day, in each client's own time zone")}
          </caption>
          <thead>
            <tr>
              {WEEKDAY_LABELS.map((weekday) => (
                <th
                  key={weekday}
                  scope="col"
                  className="pb-1 text-start text-xs font-normal text-steel"
                >
                  {weekday}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.weeks.map((week) => (
              <tr key={week[0]}>
                {week.map((day) => (
                  <DayCell
                    key={day}
                    day={day}
                    inMonth={monthOf(day) === grid.month}
                    today={today}
                    entries={byDay.get(day) ?? []}
                    viewerZone={viewerZone}
                    canReschedule={canReschedule}
                    dragging={dragging !== null}
                    onOpen={onOpen}
                    onShowDay={onShowDay}
                    byClient={byClient}
                    showClient={showClient}
                  />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <DragOverlay dropAnimation={null}>
        {dragging ? <EventChip entry={dragging} viewerZone={viewerZone} overlay /> : null}
      </DragOverlay>
    </DndContext>
  );
}

function DayCell({
  day,
  inMonth,
  today,
  entries,
  viewerZone,
  canReschedule,
  dragging,
  onOpen,
  onShowDay,
  byClient,
  showClient,
}: {
  day: string;
  inMonth: boolean;
  today: string;
  entries: readonly CalendarEntry[];
  viewerZone: string;
  canReschedule: boolean;
  dragging: boolean;
  onOpen: (item: CalendarItemDto) => void;
  onShowDay: (date: string, clientId?: string) => void;
  byClient: boolean;
  showClient: boolean;
}) {
  const isToday = day === today;
  // A slot has to be at least half an hour out, so the past takes no drops.
  const acceptsDrops = canReschedule && day >= today;
  const { setNodeRef, isOver } = useDroppable({ id: day, disabled: !acceptsDrops });
  const chips = byClient ? clientChips(entries) : [];
  const shown = byClient ? [] : entries.slice(0, VISIBLE_PER_DAY);
  const shownChips = chips.slice(0, VISIBLE_PER_DAY);
  const hidden = byClient ? chips.length - shownChips.length : entries.length - shown.length;
  const label = formatDayLabel(day);

  return (
    <td
      ref={setNodeRef}
      aria-current={isToday ? "date" : undefined}
      className={cx(
        // The month fits the window on a desktop: six weeks share what is left under the header.
        "h-[max(5.75rem,calc((100dvh-22rem)/6))] rounded-xl border align-top transition-colors duration-200 ease-enmo",
        inMonth ? "border-line bg-panel" : "border-transparent bg-panel/30",
        isToday && "border-enmo/60",
        isOver && "border-paper/40 bg-paper/[0.05]",
        dragging && !acceptsDrops && "opacity-40",
      )}
    >
      <div className="flex h-full flex-col gap-1 overflow-hidden p-1">
        <div className="flex items-center justify-between gap-1 px-0.5">
          <span
            aria-hidden
            className={cx(
              "inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 tabular-nums text-xs ",
              isToday
                ? "bg-enmo font-semibold text-on-enmo"
                : inMonth
                  ? "text-paper/80"
                  : "text-steel",
            )}
          >
            {Number(day.slice(8))}
          </span>
          <span className="sr-only">
            {isToday ? rich("{label}, today", { label }) : <>{label}</>}
          </span>
          {isToday ? (
            <span aria-hidden className="text-xs font-medium text-enmo">
              {t("Today")}
            </span>
          ) : null}
          {hidden > 0 ? (
            <button
              type="button"
              onClick={() => onShowDay(day)}
              aria-label={
                byClient
                  ? t("Show all {count} posts on {shortDay}", {
                      count: entries.length,
                      shortDay: formatShortDay(day),
                    })
                  : t("Show all {count} on {shortDay}", {
                      count: entries.length,
                      shortDay: formatShortDay(day),
                    })
              }
              className="ms-auto rounded px-1 text-xs tabular-nums text-steel transition-colors duration-200 hover:text-paper"
            >
              {rich("+{hidden} more{detail}", {
                hidden,
                detail: byClient ? (hidden === 1 ? " client" : " clients") : "",
              })}
            </button>
          ) : null}
        </div>
        <ul aria-label={label} className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-hidden">
          {shownChips.map((chip) => (
            <li key={chip.clientId} className="min-w-0">
              <button
                type="button"
                onClick={() => onShowDay(day, chip.clientId)}
                aria-label={
                  chip.plannedOnly
                    ? t("{clientName}: {count} on {shortDay}, planned", {
                        clientName: chip.clientName,
                        count: chip.count,
                        shortDay: formatShortDay(day),
                      })
                    : t("{clientName}: {count} on {shortDay}", {
                        clientName: chip.clientName,
                        count: chip.count,
                        shortDay: formatShortDay(day),
                      })
                }
                className={cx(
                  "flex w-full items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-start text-[11px] transition-colors duration-200 hover:border-paper/30",
                  chip.plannedOnly
                    ? "border-dashed border-paper/25 text-steel"
                    : "border-line bg-void/40 text-paper",
                  chip.moving && "opacity-60",
                )}
              >
                <span
                  aria-hidden
                  className={cx("size-2 flex-none rounded-full", clientTone(chip.clientId))}
                />
                <span dir="auto" className="min-w-0 flex-1 truncate text-app-start">
                  {chip.clientName}
                </span>
                <span className="tabular-nums text-steel">{chip.count}</span>
              </button>
            </li>
          ))}
          {shown.map((entry) => (
            <li key={entry.item.id} className="min-w-0">
              <CalendarEvent
                entry={entry}
                viewerZone={viewerZone}
                draggable={canReschedule && isReschedulable(entry.item) && !entry.moving}
                onOpen={() => onOpen(entry.item)}
                showClient={showClient}
              />
            </li>
          ))}
        </ul>
      </div>
    </td>
  );
}
