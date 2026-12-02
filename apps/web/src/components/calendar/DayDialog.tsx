"use client";

import { t, tPlural } from "@/i18n";
import type { CalendarItemDto } from "@enmo/shared";
import { Dialog } from "@/components/ui/Dialog";
import { Name } from "@/components/ui/Name";
import { formatDayLabel, type CalendarEntry } from "./calendar-model";
import { EventChip } from "./CalendarEvent";

/**
 * Every item of one day: a crowded day whose cell shows only the first few, or one client's day
 * when its chip is opened in the "By client" month (UI revision R20).
 */
export function DayDialog({
  day,
  clientId = null,
  entries,
  viewerZone,
  onClose,
  onOpen,
}: {
  day: string | null;
  /** Only this client's items. */
  clientId?: string | null;
  entries: readonly CalendarEntry[];
  viewerZone: string;
  onClose: () => void;
  onOpen: (item: CalendarItemDto) => void;
}) {
  const shown = clientId ? entries.filter((entry) => entry.item.clientId === clientId) : entries;
  const clientName = clientId ? shown[0]?.item.clientName : undefined;
  const title = day ? (
    <>
      {clientName ? (
        <>
          <Name>{clientName}</Name> ·{" "}
        </>
      ) : null}
      {formatDayLabel(day)}
    </>
  ) : (
    ""
  );
  return (
    <Dialog
      open={day !== null}
      onClose={onClose}
      title={title}
      description={
        clientName
          ? tPlural(shown.length, {
              one: "{count} post that day. Open one to see it or move it to another date.",
              other: "{count} posts that day. Open one to see it or move it to another date.",
            })
          : t("Drag from the month to move a post; here, open one to move it to another date.")
      }
      size="sm"
    >
      <ul
        aria-label={
          day ? t("Everything on {dayLabel}", { dayLabel: formatDayLabel(day) }) : undefined
        }
        className="flex flex-col gap-1.5"
      >
        {shown.map((entry) => (
          <li key={entry.item.id}>
            <EventChip
              entry={entry}
              viewerZone={viewerZone}
              // One client's day names the posts and their platforms; the client is in the title.
              showClient={!clientId}
              roomy
              onOpen={() => {
                onClose();
                onOpen(entry.item);
              }}
            />
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
