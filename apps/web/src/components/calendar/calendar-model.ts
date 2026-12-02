import { intlLocale, t, tMessage, apart } from "@/i18n";
import {
  CANCELLABLE_PUBLISH_STATUSES,
  RESCHEDULABLE_PUBLISH_STATUSES,
  RETRYABLE_PUBLISH_STATUSES,
  type CalendarGhostItem,
  type CalendarItemDto,
  type CalendarJobItem,
  type CalendarProposalItem,
  type CalendarQuery,
  type CalendarResponse,
  type PostStatus,
  type PublishJobDto,
  type SlotSource,
} from "@enmo/shared";
import { PLATFORM_LABEL } from "@/i18n/shared";
import { publishMark, type PublishMarkStatus } from "@/components/post/publishing";
import { formatDayTimeIn, formatTimeIn, joined, partsOf } from "./zoned-time";

export { formatDayTimeIn, formatTimeIn, viewerTimeZone } from "./zoned-time";

/*
 * The calendar's view model (DESIGN §E "calendar", §G MonthGrid, MASTER_PLAN §03 Calendar): the
 * month grid and the range it asks GET /calendar for, where each item sits (its client-local day,
 * or the day a drag is moving it to), how its time reads in the client's zone and the viewer's,
 * and the cache patch a finished reschedule applies. Days are ISO calendar dates ("2026-10-01"),
 * computed in UTC so no viewer time zone can shift them. Pure, so it is unit-tested.
 */

const DAY_MS = 86_400_000;
const MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** A month as the address carries it: "2026-10". */
export type MonthKey = string;

const pad = (value: number, width = 2) => String(value).padStart(width, "0");

function dayMs(isoDate: string): number {
  return Date.parse(`${isoDate}T00:00:00Z`);
}

function isoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(isoDate: string, days: number): string {
  return isoDay(dayMs(isoDate) + days * DAY_MS);
}

/** Monday = 0 … Sunday = 6 (the grid starts its weeks on Monday, ISO style). */
function mondayIndex(isoDate: string): number {
  return (new Date(dayMs(isoDate)).getUTCDay() + 6) % 7;
}

/** The viewer's own calendar day: where the today marker goes. */
export function viewerToday(now: Date = new Date()): string {
  return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function monthOf(isoDate: string): MonthKey {
  return isoDate.slice(0, 7);
}

/** A well-formed "YYYY-MM", else null. */
export function parseMonth(value: string | null | undefined): MonthKey | null {
  return value && MONTH_PATTERN.test(value) ? value : null;
}

export function shiftMonth(month: MonthKey, delta: number): MonthKey {
  const [year, monthNumber] = month.split("-").map(Number) as [number, number];
  const index = year * 12 + (monthNumber - 1) + delta;
  return `${pad(Math.floor(index / 12), 4)}-${pad((index % 12) + 1)}`;
}

function lastDayOf(month: MonthKey): string {
  return addDays(`${shiftMonth(month, 1)}-01`, -1);
}

export const WEEKDAY_LABELS = [
  t("Mon"),
  t("Tue"),
  t("Wed"),
  t("Thu"),
  t("Fri"),
  t("Sat"),
  t("Sun"),
] as const;

/** The same days where a column is a thumb wide (MonthDots). */
export const WEEKDAY_SHORT_LABELS = [
  t("Mo"),
  t("Tu"),
  t("We"),
  t("Th"),
  t("Fr"),
  t("Sa"),
  t("Su"),
] as const;

export interface MonthGrid {
  month: MonthKey;
  /** Whole Monday-to-Sunday weeks covering the month (4 to 6 of them). */
  weeks: string[][];
  from: string;
  to: string;
}

export function monthGrid(month: MonthKey): MonthGrid {
  const first = `${month}-01`;
  const last = lastDayOf(month);
  const from = addDays(first, -mondayIndex(first));
  const to = addDays(last, 6 - mondayIndex(last));
  const weeks: string[][] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    if (mondayIndex(day) === 0) weeks.push([]);
    weeks.at(-1)!.push(day);
  }
  return { month, weeks, from, to };
}

/** GET /calendar for the grid: all of its days, one client or all. */
export function calendarQuery(grid: MonthGrid, clientId: string | null): CalendarQuery {
  return { from: grid.from, to: grid.to, ...(clientId ? { clientId } : {}) };
}

const MONTH_LABEL = new Intl.DateTimeFormat(intlLocale("en-GB"), {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const DAY_LABEL = new Intl.DateTimeFormat(intlLocale("en-GB"), {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const SHORT_DAY = new Intl.DateTimeFormat(intlLocale("en-GB"), {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

/** "2026-10" → "October 2026" */
export function formatMonth(month: MonthKey): string {
  return joined(partsOf(MONTH_LABEL, dayMs(`${month}-01`)), ["month", "year"]);
}

/** "2026-10-01" → "Thursday 1 October 2026" (a day cell's accessible name). */
export function formatDayLabel(isoDate: string): string {
  return joined(partsOf(DAY_LABEL, dayMs(isoDate)), ["weekday", "day", "month", "year"]);
}

/** "2026-10-01" → "Thu 1 Oct" */
export function formatShortDay(isoDate: string): string {
  return joined(partsOf(SHORT_DAY, dayMs(isoDate)), ["weekday", "day", "month"]);
}

/** The address of a calendar view; the current month and "all clients" are left out. */
export function calendarSearch(
  view: { month: MonthKey; clientId: string | null },
  currentMonth: MonthKey,
): string {
  const params = new URLSearchParams();
  if (view.month !== currentMonth) params.set("month", view.month);
  if (view.clientId) params.set("client", view.clientId);
  const search = params.toString();
  return search ? `?${search}` : "";
}

/* ── Times: the client's zone first, the viewer's on hover ───────────────────────────────────── */

export interface EventTime {
  /** "19:00", in the client's zone: the cell's day is the client's day too. */
  local: string;
  /** "Thu 1 Oct, 19:00" in the viewer's zone, or null when it reads the same as the client's. */
  viewer: string | null;
  /** Both, spelled out for a tooltip. */
  tooltip: string;
}

export function eventTime(scheduledFor: string, clientZone: string, viewerZone: string): EventTime {
  const local = formatTimeIn(scheduledFor, clientZone);
  const clientDayTime = formatDayTimeIn(scheduledFor, clientZone);
  const viewerDayTime = formatDayTimeIn(scheduledFor, viewerZone);
  const viewer = viewerDayTime === clientDayTime ? null : viewerDayTime;
  const tooltip = viewer
    ? t("{clientDayTime} client time ({clientZone}) · {viewer} your time ({viewerZone})", {
        clientDayTime,
        clientZone,
        viewer,
        viewerZone,
      })
    : t("{clientDayTime} ({clientZone}, also your time)", { clientDayTime, clientZone });
  return { local, viewer, tooltip };
}

/* ── Items ──────────────────────────────────────────────────────────────────────────────────── */

/** A time the Publisher suggested, waiting for a person in the publishing plan (milestone 7). */
export function isProposal(item: CalendarItemDto): item is CalendarProposalItem {
  return item.kind === "proposal";
}

/** When an item goes (or would go) out: a job's slot, a suggestion's; a ghost has no time yet. */
export function itemTime(item: CalendarItemDto): string | null {
  switch (item.kind) {
    case "job":
      return item.scheduledFor;
    case "proposal":
      return item.slotStart;
    case "ghost":
      return null;
  }
}

/** A suggestion never drags: changing its time makes a new version in the publishing plan. */
export function isReschedulable(item: CalendarItemDto): item is CalendarJobItem {
  return item.kind === "job" && RESCHEDULABLE_PUBLISH_STATUSES.includes(item.status);
}

export function isCancellable(item: CalendarItemDto): item is CalendarJobItem {
  return item.kind === "job" && CANCELLABLE_PUBLISH_STATUSES.includes(item.status);
}

export function isRetryable(item: CalendarItemDto): item is CalendarJobItem {
  return item.kind === "job" && RETRYABLE_PUBLISH_STATUSES.includes(item.status);
}

/**
 * Post statuses whose unscheduled platforms a teammate can put on a day (POST /publish-jobs): an
 * approved post, even with its other platforms out or failed, until it is scored.
 */
const SCHEDULABLE_GHOST_POST_STATUSES: readonly PostStatus[] = [
  "APPROVED",
  "SCHEDULED",
  "PUBLISHING",
  "LIVE",
  "FAILED",
];

/** A ghost of an approved post: "Schedule on date" can place it. */
export function isGhostSchedulable(item: CalendarItemDto): item is CalendarGhostItem {
  return item.kind === "ghost" && SCHEDULABLE_GHOST_POST_STATUSES.includes(item.postStatus);
}

const PUT_IT_ON_A_DAY = t("Put it on a day: the optimizer picks that day's best free hour.");

/**
 * What a ghost means for its post: a planned slot waiting on approval or, once the post is past
 * approval, a platform with nothing scheduled (its publish cancelled, or no free slot left in the
 * campaign window) and whether it can still be scheduled.
 */
export function ghostNote(item: CalendarGhostItem): string {
  const platform = PLATFORM_LABEL[item.platform];
  switch (item.postStatus) {
    case "APPROVED":
    case "SCHEDULED":
      return `${t(
        "The post is approved, but nothing is scheduled on {platform}: the Publisher found no free slot for it inside the campaign window (or the window had passed), or its publish there was cancelled.",
        { platform },
      )} ${PUT_IT_ON_A_DAY}`;
    case "FAILED":
      return `${t(
        "Nothing is scheduled on {platform}, and another platform's publish failed: retry or cancel that one from its own chip.",
        { platform },
      )} ${PUT_IT_ON_A_DAY}`;
    case "PUBLISHING":
    case "LIVE":
      return `${t(
        "The post is going out without {platform}: nothing is scheduled there (the Publisher found no free slot for it inside the campaign window, or its publish there was cancelled).",
        { platform },
      )} ${PUT_IT_ON_A_DAY}`;
    case "SCORED":
      return t(
        "The post went out without {platform}, and it has been scored: nothing is scheduled there any more.",
        { platform },
      );
    case "IDEA":
    case "DRAFTING":
    case "VISUALIZING":
    case "ADAPTING":
    case "QA":
    case "CHANGES_REQUESTED":
    case "PENDING_APPROVAL":
      return t(
        "The campaign plan puts this post here; nothing is scheduled yet. Once the post is approved, the Publisher picks its slot on {platform}.",
        { platform },
      );
  }
}

/** A published job with somewhere to go: its chip links to the live post. */
export function liveUrlOf(item: CalendarItemDto): string | null {
  return item.kind === "job" && item.status === "PUBLISHED" && !item.dryRun ? item.liveUrl : null;
}

/**
 * A job's publish state (a published one reads Live); a ghost is Planned; a time the Publisher
 * suggested is Suggested until a person approves it, never Scheduled.
 */
export function eventStatus(item: CalendarItemDto): PublishMarkStatus {
  if (item.kind === "ghost") return { label: t("Planned"), tone: "planned" };
  if (item.kind === "proposal") return { label: t("Suggested"), tone: "suggested" };
  return item.status === "PUBLISHED" && item.dryRun
    ? { label: t("Not posted (test)"), tone: "waiting" }
    : publishMark(item.status);
}

export const SLOT_SOURCE_LABEL: Readonly<Record<SlotSource, string>> = {
  publisher: t("Picked by the Publisher"),
  optimizer: t("The optimizer's best hour"),
  manual: t("Set by a teammate"),
};

/**
 * Why that time, as it is shown: the Publisher (an agent) wrote its own words, which stay as they
 * are; the optimizer's and a teammate's reason is the server's sentence.
 */
export function slotReasonText(source: SlotSource, reason: string): string {
  return source === "publisher" ? reason : tMessage(reason);
}

/**
 * A chip's accessible name: who, where, when, what state, then the post's title. A chip being
 * moved has no time yet (the optimizer picks the hour on the new day).
 */
export function eventLabel(item: CalendarItemDto, time: string | null): string {
  const where = `${apart(item.clientName)} · ${PLATFORM_LABEL[item.platform]}`;
  if (item.kind === "ghost") return t("{where} · planned · {title}", { where, title: item.title });
  if (item.kind === "proposal") {
    return t("{where} · {time} · suggested, waiting for approval · {title}", {
      where,
      time: time ?? t("time to come"),
      title: item.title,
    });
  }
  const when = time ?? t("moving");
  return `${where} · ${when} · ${eventStatus(item).label} · ${apart(item.title)}`;
}

/** An item where the grid draws it: on its own day, or on the day a pending drag moves it to. */
export interface CalendarEntry {
  item: CalendarItemDto;
  date: string;
  /** A reschedule of this job is in flight: it sits on the target day, hour still unknown. */
  moving: boolean;
}

export interface PendingMove {
  jobId: string;
  date: string;
}

/**
 * Places every item by day, with in-flight reschedules drawn on their target day (the latest move
 * of a job wins). Moving items go after the day's others: their hour is still being picked.
 */
export function placeItems(
  items: readonly CalendarItemDto[],
  moves: readonly PendingMove[],
): Map<string, CalendarEntry[]> {
  const target = new Map<string, string>();
  for (const move of moves) target.set(move.jobId, move.date);
  const byDay = new Map<string, CalendarEntry[]>();
  const moving: CalendarEntry[] = [];
  for (const item of items) {
    const movedTo = item.kind === "job" ? target.get(item.id) : undefined;
    const entry: CalendarEntry = movedTo
      ? { item, date: movedTo, moving: true }
      : { item, date: item.date, moving: false };
    if (entry.moving) moving.push(entry);
    else pushTo(byDay, entry);
  }
  for (const entry of moving) pushTo(byDay, entry);
  return byDay;
}

/* ── By client (UI revision R20) ─────────────────────────────────────────────────────────────── */

/** One client's share of a day: a chip in the "By client" month. */
export interface ClientDayChip {
  clientId: string;
  clientName: string;
  /** Every item of that client on the day: jobs and planned posts. */
  count: number;
  /** Planned, none of them scheduled yet: drawn dashed like a ghost. */
  plannedOnly: boolean;
  /** A reschedule onto this day is still in flight. */
  moving: boolean;
}

/** A day's entries folded per client, in the order the client first appears that day. */
export function clientChips(entries: readonly CalendarEntry[]): ClientDayChip[] {
  const chips = new Map<string, ClientDayChip>();
  for (const { item, moving } of entries) {
    const chip = chips.get(item.clientId);
    if (chip) {
      chip.count += 1;
      chip.plannedOnly &&= item.kind === "ghost";
      chip.moving ||= moving;
    } else {
      chips.set(item.clientId, {
        clientId: item.clientId,
        clientName: item.clientName,
        count: 1,
        plannedOnly: item.kind === "ghost",
        moving,
      });
    }
  }
  return [...chips.values()];
}

/** The dot that tells clients apart in the month, stable per client id. */
const CLIENT_TONES = [
  "bg-enmo",
  "bg-sky-400",
  "bg-violet-400",
  "bg-amber-400",
  "bg-rose-400",
  "bg-teal-400",
] as const;

export function clientTone(clientId: string): (typeof CLIENT_TONES)[number] {
  let hash = 0;
  for (let i = 0; i < clientId.length; i++) hash = (hash * 31 + clientId.charCodeAt(i)) >>> 0;
  return CLIENT_TONES[hash % CLIENT_TONES.length]!;
}

function pushTo(byDay: Map<string, CalendarEntry[]>, entry: CalendarEntry): void {
  const day = byDay.get(entry.date);
  if (day) day.push(entry);
  else byDay.set(entry.date, [entry]);
}

/** The API's order: by day, a day's timed items (jobs, suggestions) by time before its ghosts. */
function compareItems(a: CalendarItemDto, b: CalendarItemDto): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  const at = itemTime(a);
  const bt = itemTime(b);
  if (at === null || bt === null) return at === bt ? 0 : at === null ? 1 : -1;
  return Date.parse(at) - Date.parse(bt);
}

/**
 * A cached calendar range once the API has answered a reschedule, retry or cancel with the job:
 * the item takes the job's day, time and state, and leaves the range when its new day is outside
 * it. A CANCELLED job leaves the calendar (its platform shows as a ghost again after the refetch).
 */
export function withJob(response: CalendarResponse, job: PublishJobDto): CalendarResponse {
  const current = response.items.find((item) => item.kind === "job" && item.id === job.id);
  if (!current || current.kind !== "job") return response;
  const others = response.items.filter((item) => item !== current);
  const stays = job.status !== "CANCELLED" && job.date >= response.from && job.date <= response.to;
  if (!stays) return { ...response, items: others };
  const updated: CalendarJobItem = {
    ...current,
    date: job.date,
    timezone: job.timezone,
    status: job.status,
    scheduledFor: job.scheduledFor,
    publishedAt: job.publishedAt,
    liveUrl: job.liveUrl,
    dryRun: job.dryRun,
    slotSource: job.slotSource,
    slotReason: job.slotReason,
    lastError: job.lastError,
  };
  return { ...response, items: [...others, updated].sort(compareItems) };
}

/* ── The legend (milestone 7) ───────────────────────────────────────────────────────────────── */

export type LegendState =
  "planned" | "suggested" | "scheduled" | "live" | "not-posted" | "failed" | "test-tag";

/**
 * Every way an item can look, in the order a post moves through them, with what each means, then
 * the "Test" tag any test run wears (scheduled or done).
 */
export const CALENDAR_LEGEND: ReadonlyArray<{ id: LegendState; label: string; note: string }> = [
  { id: "planned", label: t("Planned"), note: t("In the campaign plan, no time yet") },
  { id: "suggested", label: t("Suggested"), note: t("A time waiting for a manager's approval") },
  { id: "scheduled", label: t("Scheduled"), note: t("Approved: goes out at its time") },
  { id: "live", label: t("Live"), note: t("Out on the platform") },
  { id: "not-posted", label: t("Not posted (test)"), note: t("A test run whose time came") },
  { id: "failed", label: t("Failed"), note: t("Publishing failed: open it to retry") },
  { id: "test-tag", label: t("Test"), note: t("A test run: nothing is posted on the account") },
];

/**
 * How an item looks on the calendar: one of the legend's states, or a job on its way out (Queued,
 * Publishing) or called off, which the legend doesn't list. A chip and its legend sample draw a
 * state the same way (STATE_SURFACE, STATE_MARK), so what the legend shows is what the month shows.
 */
export type CalendarState = Exclude<LegendState, "test-tag"> | "working" | "cancelled";

export function calendarState(item: CalendarItemDto): CalendarState {
  if (item.kind === "ghost") return "planned";
  if (item.kind === "proposal") return "suggested";
  switch (item.status) {
    case "SCHEDULED":
      return "scheduled";
    case "QUEUED":
    case "PUBLISHING":
      return "working";
    case "PUBLISHED":
      return item.dryRun ? "not-posted" : "live";
    case "FAILED":
      return "failed";
    case "CANCELLED":
      return "cancelled";
  }
}

/** Each state's border and background, on a chip and on its legend sample alike. */
export const STATE_SURFACE: Readonly<Record<CalendarState, string>> = {
  planned: "border-dashed border-paper/35 bg-transparent",
  suggested: "border-dashed border-amber-400/70 bg-amber-400/[0.08]",
  scheduled: "border-line-strong bg-panel",
  working: "border-line-strong bg-panel",
  live: "border-line-strong bg-panel",
  "not-posted": "border-line bg-raised",
  failed: "border-red-400/50 bg-panel",
  cancelled: "border-line bg-panel",
};

/** The shapes a state's mark takes (CalendarStateMark draws them). */
export type MarkShape = "dot" | "ring" | "clock" | "crossed";

export interface StateMark {
  shape: MarkShape;
  /** Its colour (and motion), as classes. */
  tone: string;
}

/**
 * Each state's mark, on a chip and on its legend sample alike: an amber ring (suggested), a clock
 * (scheduled), a green dot (live; pulsing while on its way out), a crossed-out circle (not posted),
 * a red dot (failed). Planned and cancelled have none. Scheduled and Not posted are told apart by
 * the shape itself, not by a hairline, as well as by their ground.
 */
export const STATE_MARK: Readonly<Record<CalendarState, StateMark | null>> = {
  planned: null,
  suggested: { shape: "ring", tone: "border-amber-400" },
  scheduled: { shape: "clock", tone: "text-paper/80" },
  working: { shape: "dot", tone: "animate-agent-pulse bg-enmo" },
  live: { shape: "dot", tone: "bg-enmo" },
  "not-posted": { shape: "crossed", tone: "text-steel" },
  failed: { shape: "dot", tone: "bg-red-400" },
  cancelled: null,
};

/**
 * A chip's hover text: its state in words first (a mouse user reads it without opening the
 * item), then its time and platform, the post's title, and the time spelled out in both zones.
 */
export function chipTitle(
  item: CalendarItemDto,
  time: Pick<EventTime, "local" | "tooltip"> | null,
): string {
  const where = PLATFORM_LABEL[item.platform];
  const line = `${eventStatus(item).label} · ${time ? `${time.local} ${where}` : where} · ${item.title}`;
  return time ? `${line}\n${time.tooltip}` : line;
}

/** Suggested times on the calendar: what the "Publishing plan" button counts. */
export function suggestedCount(items: readonly CalendarItemDto[]): number {
  return items.filter(isProposal).length;
}

/* ── Agenda and Up next (style refresh) ─────────────────────────────────────────────────────── */

/** One day of the phone agenda: a day of the month that has something on it. */
export interface AgendaDay {
  day: string;
  entries: CalendarEntry[];
}

/** The month's days that have items, in date order (days of the neighbouring months drop out). */
export function agendaDays(
  byDay: ReadonlyMap<string, CalendarEntry[]>,
  month: MonthKey,
): AgendaDay[] {
  return [...byDay.entries()]
    .filter(([day, entries]) => monthOf(day) === month && entries.length > 0)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([day, entries]) => ({ day, entries }));
}

/** The next scheduled jobs that have not gone out yet, soonest first. */
export function upNext(
  items: readonly CalendarItemDto[],
  nowMs: number,
  limit: number,
): CalendarJobItem[] {
  return items
    .filter(isReschedulable)
    .filter((item) => Date.parse(item.scheduledFor) >= nowMs)
    .sort((a, b) => Date.parse(a.scheduledFor) - Date.parse(b.scheduledFor))
    .slice(0, limit);
}
