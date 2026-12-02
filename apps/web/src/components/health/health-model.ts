import { intlLocale, t, tMessage } from "@/i18n";
import type {
  AgentTaskDto,
  BuildInfo,
  HealthCause,
  HealthItemDto,
  QueueDto,
  RetryVerdict,
  SchedulerDto,
  SettingRowDto,
  SettingState,
  SystemEventLevel,
} from "@enmo/shared";
import { z } from "zod";
import type { BadgeTone } from "@/components/ui/Badge";
import { ApiError, errorMessage } from "@/lib/api";

/*
 * The health list's words, as plain data (Fixer phase 0, no AI): what each kind of cause is called
 * and means, what the playbook's Retry verdict reads as, and how Developer's Health tab groups what
 * the server reports about itself. Developer's Health tab and a campaign's stopped step both read
 * from here, so the same stop is said the same way in both places.
 *
 * Nothing here adds a claim: every sentence about an item comes from the API (its title, the
 * playbook's explanation, the Retry note), shown in the app's language. These are only the labels
 * around them.
 */

/* ── Causes ─────────────────────────────────────────────────────────────────────────────────── */

/** In the order the legend lists them. */
export const HEALTH_CAUSES: readonly HealthCause[] = ["work", "setting", "code", "unknown"];

export const CAUSE_LABEL: Readonly<Record<HealthCause, string>> = {
  work: t("Stuck work"),
  setting: t("A setting"),
  code: t("A code fault"),
  unknown: t("Not known yet"),
};

/** Who can do something about it, in one line. */
export const CAUSE_MEANING: Readonly<Record<HealthCause, string>> = {
  work: t("Something in the app moves it."),
  setting: t("Changed in the server's settings or the client's accounts."),
  code: t("Needs a release. Nothing here can fix it."),
  unknown: t("This kind of failure has no explanation yet."),
};

export const CAUSE_TONE: Readonly<Record<HealthCause, BadgeTone>> = {
  work: "neutral",
  setting: "warning",
  code: "negative",
  unknown: "muted",
};

/** The causes among `items`, in the legend's order: only those are explained above a list. */
export function causesShown(items: readonly Pick<HealthItemDto, "cause">[]): HealthCause[] {
  const present = new Set(items.map((item) => item.cause));
  return HEALTH_CAUSES.filter((cause) => present.has(cause));
}

/* ── Retry ──────────────────────────────────────────────────────────────────────────────────── */

export const RETRY_LABEL: Readonly<Record<RetryVerdict, string>> = {
  should_pass: t("Retry should pass"),
  may_pass: t("Retry may pass"),
  unlikely: t("Retry is unlikely to pass"),
  cannot: t("Retry cannot work"),
};

export const RETRY_TONE: Readonly<Record<RetryVerdict, BadgeTone>> = {
  should_pass: "positive",
  may_pass: "neutral",
  unlikely: "warning",
  cannot: "warning",
};

/** What a playbook says about an item: its words, whether Retry can work, and what Retry costs. */
export interface HealthReading {
  explanation: string | null;
  verdict: { label: string; tone: BadgeTone } | null;
  /** Only ever beside a verdict: it is about pressing Retry. */
  retryNote: string | null;
}

export function readingOf(
  item: Pick<HealthItemDto, "explanation" | "retry" | "retryNote">,
): HealthReading {
  return {
    explanation: item.explanation === null ? null : tMessage(item.explanation),
    verdict:
      item.retry === null ? null : { label: RETRY_LABEL[item.retry], tone: RETRY_TONE[item.retry] },
    retryNote: item.retry === null || item.retryNote === null ? null : tMessage(item.retryNote),
  };
}

/* ── A campaign's stopped steps ─────────────────────────────────────────────────────────────── */

const TASK_ITEM = "agent-task:";

/** The health item's id for a stopped step (the API's alert id for the task). */
export function taskHealthId(taskId: string): string {
  return `${TASK_ITEM}${taskId}`;
}

/** The items about stopped steps, by the step's task id. */
export function healthByTask(
  items: readonly HealthItemDto[] | undefined,
): ReadonlyMap<string, HealthItemDto> {
  const byTask = new Map<string, HealthItemDto>();
  for (const item of items ?? []) {
    if (item.id.startsWith(TASK_ITEM)) byTask.set(item.id.slice(TASK_ITEM.length), item);
  }
  return byTask;
}

/** A step that waits for a person: handed over, or failed. */
function isStopped(status: AgentTaskDto["status"] | undefined): boolean {
  return status === "ESCALATED" || status === "FAILED";
}

/**
 * Whether any of these steps waits for a person now: only then is the campaign's health read. A
 * step whose state isn't known yet doesn't count.
 */
export function hasStoppedStep(
  taskIds: readonly string[],
  tasks: ReadonlyMap<string, Pick<AgentTaskDto, "status">> | undefined,
): boolean {
  if (!tasks) return false;
  return taskIds.some((id) => isStopped(tasks.get(id)?.status));
}

/** One escalation card in a campaign's chat: the message that draws it and the step it is about. */
export interface EscalationRef {
  messageId: string;
  taskId: string;
  /** When the message was written (ISO). */
  at: string;
}

/** Two ISO times that name the same moment, however each is written. */
function sameMoment(a: string, b: string | null): boolean {
  if (b === null) return false;
  const first = Date.parse(a);
  return Number.isFinite(first) && first === Date.parse(b);
}

/** Each step's newest escalation: the latest written, and of two written together the later id. */
function newestEscalations(escalations: readonly EscalationRef[]): Map<string, EscalationRef> {
  const newest = new Map<string, EscalationRef>();
  for (const escalation of escalations) {
    const held = newest.get(escalation.taskId);
    const later =
      !held ||
      Date.parse(escalation.at) > Date.parse(held.at) ||
      (Date.parse(escalation.at) === Date.parse(held.at) && escalation.messageId > held.messageId);
    if (later) newest.set(escalation.taskId, escalation);
  }
  return newest;
}

/**
 * What the health list says about a campaign's stopped steps, by the id of the escalation card
 * that carries it. A card not in the result adds nothing under its reason.
 *
 * A step can stop more than once, and every stop writes its own card, while the list has one item
 * per step, about the stop that stands now. So a reading goes:
 *   - only on the step's newest card (an older card is about an earlier stop, under its own reason);
 *   - only while the step is stopped;
 *   - only when the item is about that very stop: the item's time is the moment the step was
 *     handed over (the task's finishedAt). An item read before a Retry stays in the cache while
 *     the next read is on its way, and for good if that read fails; it is about the earlier stop,
 *     so it shows nowhere.
 * A step the list has no item for, or one whose failure it has no words for, adds nothing either.
 */
export function stoppedStepReadings(
  escalations: readonly EscalationRef[],
  tasks: ReadonlyMap<string, Pick<AgentTaskDto, "status" | "finishedAt">> | undefined,
  items: readonly HealthItemDto[] | undefined,
): ReadonlyMap<string, HealthReading> {
  const readings = new Map<string, HealthReading>();
  if (!tasks || !items) return readings;
  const byTask = healthByTask(items);
  for (const [taskId, newest] of newestEscalations(escalations)) {
    const task = tasks.get(taskId);
    const item = byTask.get(taskId);
    if (!task || !item || !isStopped(task.status)) continue;
    if (item.explanation === null || !sameMoment(item.createdAt, task.finishedAt)) continue;
    readings.set(newest.messageId, readingOf(item));
  }
  return readings;
}

/* ── The list ───────────────────────────────────────────────────────────────────────────────── */

/** Open items and the ones a person set aside, each in the order the API sent them. */
export function splitHealth(items: readonly HealthItemDto[]): {
  open: HealthItemDto[];
  setAside: HealthItemDto[];
} {
  return {
    open: items.filter((item) => item.acknowledged === null),
    setAside: items.filter((item) => item.acknowledged !== null),
  };
}

/**
 * Where "Open" leads, or null when there is nowhere else to go: an item with no route, or one
 * that points at the Health tab it is already listed on (a setting, the server's own faults).
 */
export function openHref(href: string | null): string | null {
  if (href === null) return null;
  const [path, search = ""] = href.split("?");
  if (path === "/developer" && new URLSearchParams(search).get("tab") === "health") return null;
  return href;
}

const DAY_MONTH = new Intl.DateTimeFormat(intlLocale("en-GB"), {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

/** "14 Nov": the day an item was set aside, in UTC like every date on Developer. */
export function setAsideDay(iso: string): string {
  return DAY_MONTH.format(new Date(iso));
}

/** Why setting an item aside (or bringing it back) didn't happen, in a sentence. */
export function acknowledgeProblem(error: unknown): string {
  if (error instanceof ApiError && error.status === 409) return t("This changed since you looked.");
  if (error instanceof ApiError && error.status === 404) {
    return t("This is no longer on the list.");
  }
  return errorMessage(error);
}

/**
 * What the list says when it holds nothing open. Someone who is not sent the server's own faults
 * (they are for an admin) isn't told those show here; they are told an admin sees them here.
 */
export function emptyHealthWords(seesServerFaults: boolean): {
  title: string;
  description: string;
} {
  return {
    title: t("Nothing needs attention."),
    description: seesServerFaults
      ? t("Stopped work, settings that hold the server back and the server's own faults show here.")
      : t(
          "Stopped work and settings that hold the server back show here. An admin also sees the server's own faults here.",
        ),
  };
}

/** The parts of a read's state that say whether what is on screen is still the newest read. */
export interface ReadState {
  data: unknown;
  isError: boolean;
  failureCount: number;
  fetchStatus: "fetching" | "paused" | "idle";
}

/**
 * Whether the list on screen is older than it looks: it was read once, and a later read failed.
 * While that later read is still being tried, nothing is said yet.
 */
export function refreshFailed(read: ReadState): boolean {
  if (read.data === undefined) return false;
  return read.isError || (read.failureCount > 0 && read.fetchStatus !== "fetching");
}

/** Said above a list a later read couldn't replace; `readAt` is when it was last read (ms). */
export function staleLine(readAt: number): string {
  return t("Couldn't refresh. Showing what was read at {time}.", {
    time: utcStamp(new Date(readAt).toISOString()),
  });
}

/** An API from before the health list has no such route, and answers 404. */
export function hasNoSuchRoute(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

/**
 * Why a section of the Health tab couldn't be read, as a second sentence after `couldnt` ("The health
 * list couldn't be read."). The web app can be newer than its API: one that has no such route
 * (404), or answers in a form this web app can't read, is said as a version mismatch, not as an
 * outage. Anything else may pass on another try.
 */
export function readProblem(error: unknown, couldnt: string): string {
  if (hasNoSuchRoute(error)) {
    return `${couldnt} ${t("The API doesn't know this request. It may be an older version than the web app: deploy them together.")}`;
  }
  if (error instanceof z.ZodError) {
    return `${couldnt} ${t("The API answered in a form this version of the web app can't read: deploy them together.")}`;
  }
  return `${couldnt} ${t("Check that the API is up, then try again.")}`;
}

/* ── This server ────────────────────────────────────────────────────────────────────────────── */

const UTC_DAY = new Intl.DateTimeFormat(intlLocale("en-GB"), {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const UTC_TIME = new Intl.DateTimeFormat(intlLocale("en-GB"), {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "UTC",
});

/** "13 Nov 2026 06:14 UTC", the way the API writes a build's time. */
export function utcStamp(iso: string): string {
  const at = new Date(iso);
  return t("{day} {time} UTC", { day: UTC_DAY.format(at), time: UTC_TIME.format(at) });
}

export interface BuildLines {
  /** The API's build and when it was packaged, or that it wasn't. */
  api: string;
  /** The build the web app was made from, or that it carries no stamp. */
  web: string;
  /** Both are stamped and they differ. */
  mismatch: boolean;
}

export const BUILD_MISMATCH_NOTE = t("The web app and the API are from different builds.");

/**
 * The two builds side by side. `web` is NEXT_PUBLIC_ENMO_BUILD, set when the uploads are packaged;
 * a web app built any other way has none, and then nothing can be said about a mismatch.
 */
export function buildLines(
  api: Pick<BuildInfo, "id" | "builtAt"> | null,
  web: string | undefined,
): BuildLines {
  const stamped = web?.trim() ? web.trim() : null;
  return {
    api: api
      ? t("{id}, packaged {time}", { id: api.id, time: utcStamp(api.builtAt) })
      : t("Not a packaged build"),
    web: stamped ?? t("not stamped"),
    mismatch: api !== null && stamped !== null && api.id !== stamped,
  };
}

export const SETTING_STATE_LABEL: Readonly<Record<SettingState, string>> = {
  set: t("Set##setting"),
  default: t("Default##setting"),
  stand_in: t("Stand-in##setting"),
};

export const SETTING_STATE_TONE: Readonly<Record<SettingState, BadgeTone>> = {
  set: "neutral",
  default: "muted",
  stand_in: "warning",
};

export const SETTING_VALUES_NOTE = t(
  "Values show only for modes, model names and limits. Keys, addresses and ids show only whether they are set.",
);

/**
 * What the Value column holds: the value when the server shows one; "hidden" for a setting that is
 * set but never shown (a key, an address, an id); nothing for one left at a default it doesn't show.
 */
export function settingValue(
  row: Pick<SettingRowDto, "state" | "value">,
): { text: string; hidden: boolean } | null {
  if (row.value !== null) return { text: row.value, hidden: false };
  return row.state === "set" ? { text: t("hidden##setting"), hidden: true } : null;
}

/** The settings to look at first: a stand-in for the real thing, or one the server has a note on. */
export function worthALook(settings: readonly SettingRowDto[]): SettingRowDto[] {
  return settings.filter((row) => row.state === "stand_in" || row.note !== null);
}

/** Every setting under its group, groups and rows in the order the server lists them. */
export function settingGroups(
  settings: readonly SettingRowDto[],
): Array<{ group: string; rows: SettingRowDto[] }> {
  const groups = new Map<string, SettingRowDto[]>();
  for (const row of settings) {
    const rows = groups.get(row.group);
    if (rows) rows.push(row);
    else groups.set(row.group, [row]);
  }
  return [...groups].map(([group, rows]) => ({ group, rows }));
}

/* ── Queues and events ──────────────────────────────────────────────────────────────────────── */

const QUEUE_LABEL: Readonly<Record<string, string>> = {
  agents: t("Agents"),
  media: t("Pictures and video"),
  ops: t("Publishing and timed jobs"),
};

/** A queue's name in plain words; one this version doesn't know keeps the server's name. */
export function queueLabel(name: string): string {
  return QUEUE_LABEL[name] ?? name;
}

/** The ops queue's jobs (publishing, the timed jobs) are never listed, only counted. */
export const OPS_QUEUE_NOTE = t("Publishing and timed jobs are counted, not read.");

export function isCountedOnly(queue: Pick<QueueDto, "name">): boolean {
  return queue.name === "ops";
}

/** The four counts, in reading order; "running" is what BullMQ calls active. */
export function queueCounts(
  queue: Pick<QueueDto, "counts">,
): Array<{ label: string; value: number; failed: boolean }> {
  return [
    { label: t("Waiting"), value: queue.counts.waiting, failed: false },
    { label: t("Running##jobs"), value: queue.counts.active, failed: false },
    { label: t("Delayed##jobs"), value: queue.counts.delayed, failed: false },
    { label: t("Failed##jobs"), value: queue.counts.failed, failed: queue.counts.failed > 0 },
  ];
}

/**
 * When a timed job runs next. One the server has lost for now reads "Missing" (the caller draws
 * that as a warning) with what happens about it.
 */
export function schedulerLine(scheduler: Pick<SchedulerDto, "registered" | "next">): {
  text: string;
  missing: boolean;
} {
  if (!scheduler.registered) {
    return { text: t("It is put back within a few minutes."), missing: true };
  }
  return {
    text: scheduler.next
      ? t("Next at {time}", { time: utcStamp(scheduler.next) })
      : t("No next time is set"),
    missing: false,
  };
}

export const EVENT_LEVEL_LABEL: Readonly<Record<SystemEventLevel, string>> = {
  info: t("Info"),
  warn: t("Warning"),
  error: t("Error"),
};

export const EVENT_LEVEL_TONE: Readonly<Record<SystemEventLevel, BadgeTone>> = {
  info: "muted",
  warn: "warning",
  error: "negative",
};
