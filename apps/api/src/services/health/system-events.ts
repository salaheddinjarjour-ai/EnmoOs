import type { Prisma } from "@enmo/db";
import type {
  SystemEventDto,
  SystemEventKind,
  SystemEventLevel,
  SystemEventListQuery,
  SystemEventListResponse,
} from "@enmo/shared";
import { settingFindings } from "../../config-report";
import type { Deps } from "../../deps";
import { DAY_MS, HOUR_MS } from "../../lib/clock";
import { keepFailedStarts, readBootReport, type BootAttempt } from "./build";
import { scrub, scrubTail } from "./scrub";

/*
 * SystemEvent rows: what the server itself went through (audit D3). Starts and what the start
 * file did first, server errors, jobs that failed for good, and the sweeper's own repairs were
 * only ever lines in the host's log; here they are kept 30 days where an Admin can read them.
 *
 * A row is built from references: a route's pattern, a job's name and id, an error's class, a
 * campaign id. The callers in the app (the error handler, the workers, the sweeper) put no
 * request body, no job data and no error text in one. The one piece of free text is what the
 * start file printed when a migration or the ffmpeg check failed; it is scrubbed of anything
 * shaped like a credential or an address, and cut short.
 *
 * Writing an event never fails the work it describes: recordSystemEvent catches everything.
 */

export const SYSTEM_EVENT_RETENTION_MS = 30 * DAY_MS;

/**
 * The most rows one source (a route, a job name) may write per window, so an error storm, or a
 * timed job failing every minute, cannot fill the table: at most 120 rows a day from one source.
 * The log still has every one of them. A count read from these rows is therefore "at least".
 */
export const FLOOD_WINDOW_MS = HOUR_MS;
export const FLOOD_LIMIT = 5;
const FLOOD_SOURCES_MAX = 500;
const floodWindows = new Map<string, { startedAt: number; count: number }>();

/** Kinds a storm can produce; the others happen once per start or per repair. */
const FLOOD_LIMITED: ReadonlySet<SystemEventKind> = new Set(["http.error", "job.failed"]);

function overLimit(kind: SystemEventKind, source: string, now: number): boolean {
  if (!FLOOD_LIMITED.has(kind)) return false;
  const key = `${kind}:${source}`;
  const window = floodWindows.get(key);
  if (!window || now - window.startedAt >= FLOOD_WINDOW_MS) {
    // Bounded: sources are route patterns and job names, but nothing here should grow for ever.
    if (floodWindows.size >= FLOOD_SOURCES_MAX) floodWindows.clear();
    floodWindows.set(key, { startedAt: now, count: 1 });
    return false;
  }
  window.count += 1;
  return window.count > FLOOD_LIMIT;
}

/** For tests: forget what was counted. */
export function resetSystemEventLimits(): void {
  floodWindows.clear();
}

/** A value of `data` is a reference, never prose: this is the most of one that is kept. */
const DATA_VALUE_MAX_CHARS = 300;

export interface SystemEventInput {
  kind: SystemEventKind;
  level: SystemEventLevel;
  /** One plain sentence. Scrubbed and cut to 500 characters. */
  message: string;
  /**
   * References only: ids, names, counts. Kept as given (an id looks like a key, and scrubbing it
   * would lose the one thing that says which job or message the row is about), so never put
   * anything a person or a provider wrote in here.
   */
  data?: Record<string, string | number | boolean | null>;
  /** What the flood limit counts per: the route or the job name. */
  source?: string;
}

/** Resolves to whether the row was written; never rejects. */
export async function recordSystemEvent(
  deps: Pick<Deps, "prisma" | "logger" | "build" | "clock">,
  event: SystemEventInput,
): Promise<boolean> {
  try {
    if (overLimit(event.kind, event.source ?? "", deps.clock.now().getTime())) return false;
    const data: Prisma.InputJsonObject | undefined = event.data
      ? Object.fromEntries(
          Object.entries(event.data).map(([key, value]) => [
            key,
            typeof value === "string" ? value.slice(0, DATA_VALUE_MAX_CHARS) : value,
          ]),
        )
      : undefined;
    await deps.prisma.systemEvent.create({
      data: {
        kind: event.kind,
        level: event.level,
        message: scrub(event.message),
        build: deps.build?.id ?? null,
        ...(data === undefined ? {} : { data }),
      },
      select: { id: true },
    });
    return true;
  } catch (error) {
    deps.logger.warn({ err: error, kind: event.kind }, "a system event could not be recorded");
    return false;
  }
}

export async function listSystemEvents(
  deps: Pick<Deps, "prisma">,
  query: SystemEventListQuery,
): Promise<SystemEventListResponse> {
  const rows = await deps.prisma.systemEvent.findMany({
    where: { kind: query.kind },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: query.limit,
  });
  return {
    items: rows.map((row): SystemEventDto => ({
      id: row.id,
      kind: row.kind,
      level: row.level === "error" ? "error" : row.level === "warn" ? "warn" : "info",
      message: row.message,
      data: row.data,
      build: row.build,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}

/** tick.prune: rows older than 30 days go. */
export async function pruneSystemEvents(deps: Pick<Deps, "prisma">, now: Date): Promise<number> {
  const { count } = await deps.prisma.systemEvent.deleteMany({
    where: { createdAt: { lt: new Date(now.getTime() - SYSTEM_EVENT_RETENTION_MS) } },
  });
  return count;
}

/** The end of what a start-up step printed, where its error is; scrubbed before it is cut. */
function tail(detail: string | null): string {
  return scrubTail((detail ?? "").trim());
}

/**
 * A setting changes only with a restart. A health item about one that was set aside and is now
 * resolved loses its mark here, so that if the same setting goes wrong again some day it shows
 * as new, not as already seen.
 */
async function dropResolvedSettingMarks(deps: Pick<Deps, "prisma" | "config">): Promise<void> {
  const open = settingFindings(deps.config).map((finding) => finding.id);
  await deps.prisma.healthAcknowledgement.deleteMany({
    where: { itemId: { startsWith: "setting:", notIn: open } },
  });
}

/**
 * Once the API is up: this start, what its start file checked first, and every earlier start that
 * never got this far (they could tell nobody, the API being down). Best-effort, like every event,
 * and it never rejects: the caller does not wait for it.
 *
 * A failed start is on file only while its upload is: a host that replaces the whole directory
 * with each upload takes the file with it, so a start that failed on an upload that was then
 * replaced is not recorded.
 */
export async function recordStart(deps: Deps): Promise<void> {
  try {
    const file = deps.config.ENMO_BOOT_REPORT_FILE;
    const report = readBootReport(file, deps.logger);
    const unrecorded: BootAttempt[] = [];
    for (const attempt of report?.failed ?? []) {
      const step = attempt.steps.find((candidate) => !candidate.ok);
      const recorded = await recordSystemEvent(deps, {
        kind: "boot.failed",
        level: "error",
        message: step
          ? `A start at ${attempt.at} stopped before the API came up: ${step.step} failed. ${tail(step.detail)}`
          : `A start at ${attempt.at} stopped before the API came up.`,
        data: { at: attempt.at, step: step?.step ?? null },
      });
      if (!recorded) unrecorded.push(attempt);
    }
    // Each one leaves the file once it is a row; one that could not be written stays for next time.
    if (file && report && report.failed.length > 0) {
      keepFailedStarts(file, report, unrecorded, deps.logger);
    }

    const ffmpeg = report?.current?.steps.find((step) => step.step === "ffmpeg");
    if (ffmpeg) {
      await recordSystemEvent(deps, {
        kind: "ffmpeg.selftest",
        level: ffmpeg.ok ? "info" : "warn",
        message: ffmpeg.ok
          ? "The bundled ffmpeg passed its start-up check."
          : `The bundled ffmpeg failed its start-up check, so videos stay first clips: ${tail(ffmpeg.detail) || "no reason given"}`,
        data: { ok: ffmpeg.ok },
      });
    }
    const migrate = report?.current?.steps.find((step) => step.step === "migrate");
    await recordSystemEvent(deps, {
      kind: "api.started",
      level: "info",
      message: deps.build
        ? `The API started on build ${deps.build.id}.`
        : "The API started (not a packaged build).",
      data: {
        node: process.version,
        embeddedWorker: deps.config.EMBEDDED_WORKER,
        queues: deps.config.WORKER_QUEUES.join(","),
        migrations: migrate ? (migrate.ok ? "applied" : "failed") : "not reported",
        failedStartsBefore: report?.failed.length ?? 0,
      },
    });
    await dropResolvedSettingMarks(deps);
  } catch (error) {
    deps.logger.warn({ err: error }, "the start could not be recorded");
  }
}
