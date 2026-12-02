"use client";

import { rich, t, tPlural } from "@/i18n";
import type { CalendarItemDto, CalendarJobItem } from "@enmo/shared";
import { PLATFORM_LABEL } from "@/i18n/shared";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { PostDetailDrawer } from "@/components/post/PostDetailDrawer";
import { PageHeader } from "@/components/shell/PageHeader";
import { Button, ButtonLink } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { FormAlert } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";
import { UserText } from "@/components/ui/UserText";
import { useCalendar } from "@/hooks/useCalendar";
import { usePost } from "@/hooks/usePosts";
import { usePendingMoves, useReschedulePublishJob } from "@/hooks/usePublishJobs";
import { useChangeSchedule, useSchedulePlan } from "@/hooks/useSchedulePlan";
import { errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";
import { clientIdFromParams } from "@/lib/client-param";
import { usePageTools } from "@/lib/page-tools";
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
  suggestedCount,
  upNext,
  viewerTimeZone,
  viewerToday,
} from "./calendar-model";
import { CalendarLegend } from "./CalendarLegend";
import { DayDialog } from "./DayDialog";
import { EventDialog } from "./EventDialog";
import { MonthDots } from "./MonthDots";
import { MonthGrid } from "./MonthGrid";
import { planHref } from "./plan-model";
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
 *
 * Milestone 7: the times the Publisher suggested, waiting for a manager, sit on the calendar too,
 * dashed in amber and never draggable; a legend says what every look means, and the header's
 * "Publishing plan" (a Calendar tool in the rail too) counts the ones waiting for the client
 * chosen (with all clients there is no one plan, so no count).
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
  const moves = usePendingMoves();
  const reschedule = useReschedulePublishJob();
  // A suggested time's change, made in its dialog: held here, so the answer still arrives (as a
  // toast) when the dialog has closed by then.
  const change = useChangeSchedule();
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

  // What waits for a manager: one client's whole plan, else the suggestions in this month's view.
  const plan = useSchedulePlan(clientId ? { clientId } : null);
  const waiting = clientId ? (plan.data?.waiting.length ?? suggestedCount(items)) : 0;
  const planLink = planHref(clientId);
  usePageTools([
    {
      id: "publishing-plan",
      label: t("Publishing plan"),
      icon: "schedule",
      href: planLink,
      count: waiting,
    },
  ]);

  const show = (view: { month: string; clientId: string | null }) =>
    router.replace(`${pathname}${calendarSearch(view, currentMonth)}`, { scroll: false });

  function move(item: CalendarJobItem, date: string) {
    const what = (
      <>
        <UserText>{item.clientName}</UserText> · {PLATFORM_LABEL[item.platform]}
      </>
    );
    // mutateAsync: every move reports back, even when several are in flight at once.
    reschedule.mutateAsync({ jobId: item.id, date }).then(
      (job) =>
        toast.success(
          <>
            {rich("{what} moved to {dayTimeIn}", {
              what,
              dayTimeIn: formatDayTimeIn(job.scheduledFor, job.timezone),
            })}
          </>,
          t("{slotReason} ({timezone} time)", {
            slotReason: job.slotReason ?? t("The optimizer's best free hour that day."),
            timezone: job.timezone,
          }),
        ),
      (error: unknown) =>
        toast.error(
          <>
            {rich("Couldn't move {what} to {shortDay}", { what, shortDay: formatShortDay(date) })}
          </>,
          errorMessage(error),
        ),
    );
  }

  const jobs = items.filter((item) => item.kind === "job").length;
  const suggested = suggestedCount(items);
  const ghosts = items.length - jobs - suggested;
  const settling = calendar.isPlaceholderData && calendar.isFetching;

  return (
    <>
      <PageHeader
        hidden
        title={t("Calendar")}
        description={
          <>
            {rich(
              "Scheduled, suggested and planned posts in each client's own time zone.<span> Drag a scheduled post to another day to move it.</span>",
              { span: (text) => <span className="max-md:hidden">{text}</span> },
            )}
          </>
        }
        actions={
          <ButtonLink
            href={planLink}
            variant={waiting > 0 ? "primary" : "secondary"}
            size="sm"
            // On a narrow window it is one of the header's tabs, with the same count.
            className="max-lg:hidden"
            aria-label={
              waiting > 0
                ? tPlural(waiting, {
                    one: "Publishing plan, {count} time waiting for approval",
                    other: "Publishing plan, {count} times waiting for approval",
                  })
                : t("Publishing plan")
            }
          >
            {rich("Publishing plan{detail}", {
              detail:
                waiting > 0 ? (
                  <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-on-enmo px-1.5 text-xs font-semibold tabular-nums text-enmo">
                    {waiting}
                  </span>
                ) : null,
            })}
          </ButtonLink>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex items-center gap-1 max-sm:w-full max-sm:justify-between">
          <Button
            size="sm"
            variant="ghost"
            aria-label={t("Previous month")}
            onClick={() => show({ month: shiftMonth(month, -1), clientId })}
          >
            <span aria-hidden className="flip-rtl">
              ←
            </span>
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
            aria-label={t("Next month")}
            onClick={() => show({ month: shiftMonth(month, 1), clientId })}
          >
            <span aria-hidden className="flip-rtl">
              →
            </span>
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={month === currentMonth}
            onClick={() => show({ month: currentMonth, clientId })}
          >
            {t("Today")}
          </Button>
        </div>
        {clientId === null ? (
          <div
            role="group"
            aria-label={t("Show")}
            className="flex rounded-full border border-line bg-panel p-1 max-md:hidden"
          >
            {VIEWS.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={view === option.id}
                onClick={() => setView(option.id)}
                className={cx(
                  "h-8 rounded-full border px-3 text-xs pointer-coarse:h-9 font-medium transition-colors duration-200",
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
        <p role="status" className="text-xs font-medium text-steel lg:ms-auto">
          {calendar.isPending
            ? t("Loading the month…")
            : items.length === 0
              ? t("Nothing planned for {month} yet. Approved posts show up here.", {
                  month: formatMonth(month),
                })
              : tPlural(
                  jobs,
                  {
                    one: "{count} publish job · {suggested} suggested · {ghosts} planned",
                    other: "{count} publish jobs · {suggested} suggested · {ghosts} planned",
                  },
                  { suggested, ghosts },
                )}
        </p>
      </div>
      <CalendarLegend className="mb-4" />

      {calendar.isError ? (
        <div className="mb-5 flex flex-col items-start gap-3">
          <FormAlert>{errorMessage(calendar.error)}</FormAlert>
          <Button size="sm" onClick={() => void calendar.refetch()}>
            {t("Try again")}
          </Button>
        </div>
      ) : null}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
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
          <div className="flex flex-col gap-5 md:hidden">
            <MonthDots
              grid={grid}
              byDay={byDay}
              today={today}
              onShowDay={(day) => setOpenDay({ day, clientId: null })}
            />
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
        change={change}
        onClose={() => setOpenItemId(null)}
        onCloseItem={(itemId) => setOpenItemId((current) => (current === itemId ? null : current))}
        onMove={move}
        onOpenPost={setOpenPostId}
      />
      {openPostId ? <PostDrawer postId={openPostId} onClose={() => setOpenPostId(null)} /> : null}
    </>
  );
}

type CalendarView = "clients" | "posts";

const VIEWS: ReadonlyArray<{ id: CalendarView; label: string }> = [
  { id: "clients", label: t("By client") },
  { id: "posts", label: t("By post") },
];

/* The month's view is a per-browser preference: "By client" until someone picks "By post". */
const VIEW = definePreference<CalendarView>("enmo:calendar-view", ["clients", "posts"], "clients");

function PostDrawer({ postId, onClose }: { postId: string; onClose: () => void }) {
  const post = usePost(postId);
  return post.data ? (
    <PostDetailDrawer post={post.data} open onClose={onClose} showCampaignLink />
  ) : null;
}
