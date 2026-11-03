"use client";

import { PLATFORM_LABEL, type CalendarItemDto, type CalendarJobItem } from "@enmo/shared";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { PostDetailDrawer } from "@/components/post/PostDetailDrawer";
import { PageHeader } from "@/components/shell/PageHeader";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { FormAlert } from "@/components/ui/Field";
import { Name } from "@/components/ui/Name";
import { Select, type SelectOption } from "@/components/ui/Select";
import { useToast } from "@/components/ui/Toast";
import { useCalendar } from "@/hooks/useCalendar";
import { useClients } from "@/hooks/useClients";
import { usePost } from "@/hooks/usePosts";
import { usePendingMoves, useReschedulePublishJob } from "@/hooks/usePublishJobs";
import { errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";
import { clientIdFromParams } from "@/lib/client-param";
import { definePreference } from "@/lib/preference";
import { AgendaList } from "./AgendaList";
import {
  agendaDays,
  calendarQuery,
  calendarSearch,
  formatDayTimeIn,
  formatMonth,
  formatShortDay,
  monthGrid,
  monthOf,
  parseMonth,
  placeItems,
  shiftMonth,
  upNext,
  viewerTimeZone,
  viewerToday,
} from "./calendar-model";
import { DayDialog } from "./DayDialog";
import { EventDialog } from "./EventDialog";
import { MonthGrid } from "./MonthGrid";
import { UpNextCard } from "./UpNextCard";

/*
 * The Calendar (MASTER_PLAN §03): a month across all clients (or one). Each publish job sits on its
 * client-local day at its client-local time; planned posts without a job show as ghost slots.
 * Dragging a SCHEDULED job to another day moves it at once, while the Publisher's optimizer picks
 * the best free hour there (a toast says which); a refusal puts it back. The address carries the
 * month and the client filter (`?month=2026-10&client=…`).
 *
 * Style refresh: one header row (month, previous / today / next, the filters), a month that fits
 * the window (three chips a day, "+N more" opens the day), "Up next" in a narrow panel beside it,
 * and below 768px an agenda grouped by day instead of the grid.
 */

/** The viewer's day, rolling over at their midnight while the page stays open. */
function useViewerToday(): string {
  const [today, setToday] = useState(viewerToday);
  useEffect(() => {
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const timer = setTimeout(
      () => setToday(viewerToday()),
      midnight.getTime() - now.getTime() + 1_000,
    );
    return () => clearTimeout(timer);
  }, [today]);
  return today;
}

/** How many posts "Up next" lists. */
const UP_NEXT_COUNT = 5;

export function CalendarScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const toast = useToast();
  const today = useViewerToday();
  const viewerZone = useMemo(() => viewerTimeZone(), []);
  const currentMonth = monthOf(today);
  const month = parseMonth(params.get("month")) ?? currentMonth;
  const clientId = clientIdFromParams(params);

  const grid = useMemo(() => monthGrid(month), [month]);
  const calendar = useCalendar(calendarQuery(grid, clientId));
  const clients = useClients();
  const moves = usePendingMoves();
  const reschedule = useReschedulePublishJob();
  const canReschedule = useCan("publish.reschedule");

  const [openItemId, setOpenItemId] = useState<string | null>(null);
  const [openDay, setOpenDay] = useState<{ day: string; clientId: string | null } | null>(null);
  const [view, setView] = VIEW.use();
  // One client's month is all one client: its posts show one by one.
  const byClient = clientId === null && view === "clients";
  const [openPostId, setOpenPostId] = useState<string | null>(null);

  const items = useMemo(() => calendar.data?.items ?? [], [calendar.data]);
  const byDay = useMemo(() => placeItems(items, moves), [items, moves]);
  const agenda = useMemo(() => agendaDays(byDay, month), [byDay, month]);
  // "Now" is when the month was last read, so the list moves on with each refetch.
  const coming = useMemo(
    () => upNext(items, calendar.dataUpdatedAt, UP_NEXT_COUNT),
    [items, calendar.dataUpdatedAt],
  );
  const openItem = items.find((item) => item.id === openItemId) ?? null;

  const show = (view: { month: string; clientId: string | null }) =>
    router.replace(`${pathname}${calendarSearch(view, currentMonth)}`, { scroll: false });

  function move(item: CalendarJobItem, date: string) {
    const what = (
      <>
        <Name>{item.clientName}</Name> · {PLATFORM_LABEL[item.platform]}
      </>
    );
    // mutateAsync: every move reports back, even when several are in flight at once.
    reschedule.mutateAsync({ jobId: item.id, date }).then(
      (job) =>
        toast.success(
          <>
            {what} moved to {formatDayTimeIn(job.scheduledFor, job.timezone)}
          </>,
          `${job.slotReason ?? "The optimizer's best free hour that day."} (${job.timezone} time)`,
        ),
      (error: unknown) =>
        toast.error(
          <>
            Couldn&apos;t move {what} to {formatShortDay(date)}
          </>,
          errorMessage(error),
        ),
    );
  }

  const clientOptions: SelectOption[] = [
    { value: "", label: "All clients" },
    ...(clients.data ?? []).map((client) => ({ value: client.id, label: client.name })),
  ];
  const jobs = items.filter((item) => item.kind === "job").length;
  const ghosts = items.length - jobs;
  const settling = calendar.isPlaceholderData && calendar.isFetching;

  return (
    <>
      <PageHeader
        hidden
        title="Calendar"
        description="Scheduled and planned posts in each client's own time zone. Drag a scheduled post to another day to move it."
      />

      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant="ghost"
            aria-label="Previous month"
            onClick={() => show({ month: shiftMonth(month, -1), clientId })}
          >
            <span aria-hidden>←</span>
          </Button>
          <h2
            aria-live="polite"
            className="min-w-36 text-center font-display text-lg font-semibold tracking-tight text-paper"
          >
            {formatMonth(month)}
          </h2>
          <Button
            size="sm"
            variant="ghost"
            aria-label="Next month"
            onClick={() => show({ month: shiftMonth(month, 1), clientId })}
          >
            <span aria-hidden>→</span>
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={month === currentMonth}
            onClick={() => show({ month: currentMonth, clientId })}
          >
            Today
          </Button>
        </div>
        {clientId === null ? (
          <div
            role="group"
            aria-label="Show"
            className="flex rounded-full border border-line bg-panel p-1"
          >
            {VIEWS.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={view === option.id}
                onClick={() => setView(option.id)}
                className={cx(
                  "h-8 rounded-full border px-3 text-xs font-medium transition-colors duration-200",
                  view === option.id
                    ? "border-line-strong bg-raised text-paper"
                    : "border-transparent text-steel hover:text-paper",
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        ) : null}
        <Select
          label="Client"
          labelHidden
          options={clientOptions}
          value={clientId ?? ""}
          onChange={(event) => show({ month, clientId: event.target.value || null })}
          className="w-48"
        />
        <p role="status" className="text-xs font-medium text-steel lg:ml-auto">
          {calendar.isPending
            ? "Loading the month…"
            : items.length === 0
              ? `Nothing scheduled or planned for ${formatMonth(month)}`
              : `${jobs} publish ${jobs === 1 ? "job" : "jobs"} · ${ghosts} planned`}
        </p>
      </div>

      {calendar.isError ? (
        <div className="mb-5 flex flex-col items-start gap-3">
          <FormAlert>{errorMessage(calendar.error)}</FormAlert>
          <Button size="sm" onClick={() => void calendar.refetch()}>
            Try again
          </Button>
        </div>
      ) : null}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <div
          aria-busy={calendar.isPending || settling || undefined}
          className={cx(
            "min-w-0 transition-opacity duration-200 ease-enmo",
            (calendar.isPending || settling) && "opacity-60",
          )}
        >
          <div className="max-md:hidden">
            <MonthGrid
              grid={grid}
              byDay={byDay}
              today={today}
              viewerZone={viewerZone}
              canReschedule={canReschedule}
              onMove={move}
              onOpen={(item: CalendarItemDto) => setOpenItemId(item.id)}
              onShowDay={(day, dayClientId) => setOpenDay({ day, clientId: dayClientId ?? null })}
              byClient={byClient}
              showClient={clientId === null}
            />
          </div>
          <div className="md:hidden">
            <AgendaList
              days={agenda}
              today={today}
              viewerZone={viewerZone}
              showClient={clientId === null}
              onOpen={(item) => setOpenItemId(item.id)}
            />
          </div>
        </div>
        <UpNextCard
          items={coming}
          month={month}
          onOpen={(item) => setOpenItemId(item.id)}
          className="max-md:hidden"
        />
      </div>

      <DayDialog
        day={openDay?.day ?? null}
        clientId={openDay?.clientId}
        entries={openDay ? (byDay.get(openDay.day) ?? []) : []}
        viewerZone={viewerZone}
        onClose={() => setOpenDay(null)}
        onOpen={(item) => setOpenItemId(item.id)}
      />
      <EventDialog
        item={openItem}
        today={today}
        viewerZone={viewerZone}
        onClose={() => setOpenItemId(null)}
        onMove={move}
        onOpenPost={setOpenPostId}
      />
      {openPostId ? <PostDrawer postId={openPostId} onClose={() => setOpenPostId(null)} /> : null}
    </>
  );
}

type CalendarView = "clients" | "posts";

const VIEWS: ReadonlyArray<{ id: CalendarView; label: string }> = [
  { id: "clients", label: "By client" },
  { id: "posts", label: "By post" },
];

/* The month's view is a per-browser preference: "By client" until someone picks "By post". */
const VIEW = definePreference<CalendarView>("enmo:calendar-view", ["clients", "posts"], "clients");

function PostDrawer({ postId, onClose }: { postId: string; onClose: () => void }) {
  const post = usePost(postId);
  return post.data ? (
    <PostDetailDrawer post={post.data} open onClose={onClose} showCampaignLink />
  ) : null;
}
