"use client";

import type { QueueDto, SettingRowDto, SystemOverviewDto } from "@enmo/shared";
import type { UseQueryResult } from "@tanstack/react-query";
import { useId, useState, type ReactNode } from "react";
import {
  BUILD_MISMATCH_NOTE,
  buildLines,
  EVENT_LEVEL_LABEL,
  EVENT_LEVEL_TONE,
  isCountedOnly,
  OPS_QUEUE_NOTE,
  queueCounts,
  queueLabel,
  readProblem,
  schedulerLine,
  SETTING_STATE_LABEL,
  SETTING_STATE_TONE,
  SETTING_VALUES_NOTE,
  settingGroups,
  settingValue,
  utcStamp,
  worthALook,
} from "@/components/health/health-model";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { Glyph } from "@/components/ui/NavIcon";
import { FormAlert } from "@/components/ui/Field";
import { LoadingRegion, SkeletonText } from "@/components/ui/Skeleton";
import { useSystemEvents, useSystemOverview, useSystemQueues } from "@/hooks/useSystemHealth";
import { runtimeView } from "@/lib/capabilities";

/*
 * Developer, Health: what the server reports about itself. "This server" (the build, its start and
 * every setting) is for everyone who can open Developer; "Queues" and "Recent events" are drawn
 * only for an admin (HealthTab decides, by audit.read), so nobody else even asks for them.
 *
 * A setting's value shows only where the server sends one (modes, model names, limits). Keys,
 * addresses and ids arrive as "set" or not, and that is all this page can say about them.
 */

/** The build this web app was made from, set when the uploads are packaged; otherwise absent. */
const WEB_BUILD = process.env.NEXT_PUBLIC_ENMO_BUILD;

const CARD = "card-shadow flex min-w-0 flex-col gap-4 rounded-2xl border border-line bg-panel p-5";
const CARD_TITLE = "font-display text-[15px] font-semibold tracking-tight text-paper";
const SUB_TITLE = "text-xs font-medium text-steel";
const MONO = "font-mono text-[12px] break-all text-paper";

/** Loading, a failure with Try again, or the section's content once the read has landed. */
function Loaded<T>({
  query,
  loading,
  problem,
  children,
}: {
  query: UseQueryResult<T>;
  /** Said once to assistive tech while the skeleton draws. */
  loading: string;
  problem: string;
  children: (data: T) => ReactNode;
}) {
  const view = runtimeView(query);
  if (view === "ready" && query.data !== undefined) return children(query.data);
  if (view === "failed") {
    return (
      <div className="flex flex-col items-start gap-3">
        <FormAlert>{readProblem(query.error ?? query.failureReason, problem)}</FormAlert>
        <Button
          size="sm"
          loading={query.fetchStatus === "fetching"}
          onClick={() => void query.refetch()}
        >
          Try again
        </Button>
      </div>
    );
  }
  return (
    <LoadingRegion label={loading}>
      <SkeletonText lines={4} />
    </LoadingRegion>
  );
}

/* ── This server ────────────────────────────────────────────────────────────────────────────── */

export function ThisServer() {
  const overview = useSystemOverview();
  return (
    <section aria-labelledby="this-server" className={CARD}>
      <h2 id="this-server" className={CARD_TITLE}>
        This server
      </h2>
      <Loaded
        query={overview}
        loading="Loading this server"
        problem="The server didn't say how it is set up."
      >
        {(data) => <Overview overview={data} />}
      </Loaded>
    </section>
  );
}

function Overview({ overview }: { overview: SystemOverviewDto }) {
  const build = buildLines(overview.build, WEB_BUILD);
  const look = worthALook(overview.settings);
  return (
    <>
      <dl className="flex flex-col gap-2">
        <Fact label="API build">{build.api}</Fact>
        <Fact label="Web app build">{build.web}</Fact>
        <Fact label="Started">
          <time dateTime={overview.startedAt}>{utcStamp(overview.startedAt)}</time>
        </Fact>
      </dl>
      {build.mismatch ? (
        <p
          role="status"
          className="rounded-xl bg-amber-400/10 px-3 py-2 text-xs leading-snug text-amber-200"
        >
          {BUILD_MISMATCH_NOTE}
        </p>
      ) : null}

      <div className="flex flex-col gap-3">
        <h3 className={SUB_TITLE}>Settings</h3>
        {look.length > 0 ? (
          <div className="flex flex-col gap-2">
            <h4 className="text-[13px] font-medium text-paper">Worth a look</h4>
            <ul aria-label="Worth a look" className="flex flex-col gap-2">
              {look.map((row) => (
                <li
                  key={row.name}
                  className="flex flex-col gap-1.5 rounded-xl bg-raised px-3 py-2.5"
                >
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                    <code className={MONO}>{row.name}</code>
                    <StateBadge row={row} />
                    <SettingValue row={row} />
                  </div>
                  {row.note ? (
                    <p className="text-xs leading-relaxed text-steel">{row.note}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <AllSettings settings={overview.settings} />
        <p className="text-xs leading-relaxed text-steel">{SETTING_VALUES_NOTE}</p>
      </div>
    </>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 rounded-xl bg-raised px-3 py-2.5">
      <dt className="shrink-0 text-xs font-medium text-steel">{label}</dt>
      <dd className="min-w-0 text-right text-[13px] break-words text-paper">{children}</dd>
    </div>
  );
}

function StateBadge({ row }: { row: SettingRowDto }) {
  return <Badge tone={SETTING_STATE_TONE[row.state]}>{SETTING_STATE_LABEL[row.state]}</Badge>;
}

function SettingValue({ row }: { row: SettingRowDto }) {
  const value = settingValue(row);
  if (!value) return null;
  return (
    <span
      className={cx(
        "min-w-0 text-xs break-all",
        value.hidden ? "text-steel" : "font-mono text-[12px] text-paper/90",
      )}
    >
      {value.text}
    </span>
  );
}

const TH = "border-b border-line px-3 py-2 text-left text-xs font-normal text-steel";
/** A cell: in its column from 640px; below, a "label · value" line of its row's card. */
const TD =
  "px-3 py-2 align-top max-sm:flex max-sm:items-baseline max-sm:justify-between max-sm:gap-4 max-sm:py-1 max-sm:text-right max-sm:before:shrink-0 max-sm:before:text-left max-sm:before:text-xs max-sm:before:text-steel max-sm:before:content-[attr(data-label)]";

/** Every setting under its group, behind a disclosure: the page stays short until it is asked for. */
function AllSettings({ settings }: { settings: readonly SettingRowDto[] }) {
  const [open, setOpen] = useState(false);
  const tableId = useId();
  return (
    <div className="flex flex-col gap-3">
      <Button
        size="sm"
        variant="secondary"
        aria-expanded={open}
        aria-controls={tableId}
        onClick={() => setOpen((shown) => !shown)}
        className="self-start"
      >
        All settings ({settings.length})
        <Glyph
          d="m4 6 4 4 4-4"
          className={cx(
            "size-4 text-steel transition-transform duration-200",
            open && "rotate-180",
          )}
        />
      </Button>
      <div id={tableId} hidden={!open} className="overflow-x-auto rounded-xl border border-line">
        <table className="w-full text-sm max-sm:block">
          <caption className="sr-only">All settings, by group</caption>
          <thead className="max-sm:hidden">
            <tr>
              <th scope="col" className={TH}>
                Setting
              </th>
              <th scope="col" className={TH}>
                State
              </th>
              <th scope="col" className={TH}>
                Value
              </th>
              <th scope="col" className={TH}>
                Note
              </th>
            </tr>
          </thead>
          {settingGroups(settings).map(({ group, rows }) => (
            <tbody key={group} className="max-sm:block">
              <tr className="max-sm:block">
                <th
                  scope="rowgroup"
                  colSpan={4}
                  className="border-b border-line bg-raised px-3 py-2 text-left text-xs font-medium text-paper max-sm:block"
                >
                  {group}
                </th>
              </tr>
              {rows.map((row) => (
                <tr
                  key={row.name}
                  className="border-b border-line last:border-b-0 max-sm:block max-sm:py-2"
                >
                  <td data-label="Setting" className={TD}>
                    <code className="font-mono text-[12px] text-paper max-sm:break-all sm:whitespace-nowrap">
                      {row.name}
                    </code>
                  </td>
                  <td data-label="State" className={TD}>
                    <StateBadge row={row} />
                  </td>
                  <td
                    data-label="Value"
                    className={cx(TD, settingValue(row) === null && "max-sm:hidden")}
                  >
                    <SettingValue row={row} />
                  </td>
                  <td
                    data-label="Note"
                    className={cx(
                      TD,
                      "text-xs leading-relaxed text-steel",
                      row.note === null && "max-sm:hidden",
                    )}
                  >
                    {row.note}
                  </td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </div>
  );
}

/* ── Queues ─────────────────────────────────────────────────────────────────────────────────── */

export function Queues() {
  const queues = useSystemQueues();
  return (
    <section aria-labelledby="queues" className={CARD}>
      <h2 id="queues" className={CARD_TITLE}>
        Queues
      </h2>
      <Loaded query={queues} loading="Loading the queues" problem="The queues couldn't be read.">
        {(report) => (
          <>
            <ul aria-label="Queues" className="grid grid-cols-1 gap-3 lg:grid-cols-3">
              {report.queues.map((queue) => (
                <QueueCard key={queue.name} queue={queue} />
              ))}
            </ul>
            <div className="flex flex-col gap-2">
              <h3 className={SUB_TITLE}>Timed jobs</h3>
              {report.schedulers.length === 0 ? (
                <p className="text-sm text-steel">No timed job is listed.</p>
              ) : (
                <ul aria-label="Timed jobs" className="flex flex-col gap-2">
                  {report.schedulers.map((scheduler) => {
                    const line = schedulerLine(scheduler);
                    return (
                      <li
                        key={scheduler.name}
                        className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl bg-raised px-3 py-2.5"
                      >
                        <code className={MONO}>{scheduler.name}</code>
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-steel">
                          {line.missing ? <Badge tone="warning">Missing</Badge> : null}
                          {line.text}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </>
        )}
      </Loaded>
    </section>
  );
}

function QueueCard({ queue }: { queue: QueueDto }) {
  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-xl bg-raised p-3">
      <h3 className="text-[13px] font-medium text-paper">{queueLabel(queue.name)}</h3>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
        {queueCounts(queue).map((count) => (
          <div key={count.label} className="flex flex-col gap-0.5">
            <dt className="text-xs text-steel">{count.label}</dt>
            <dd
              className={cx(
                "text-sm font-medium tabular-nums",
                count.failed ? "text-red-300" : "text-paper",
              )}
            >
              {count.value}
            </dd>
          </div>
        ))}
      </dl>
      {isCountedOnly(queue) ? (
        <p className="text-xs leading-relaxed text-steel">{OPS_QUEUE_NOTE}</p>
      ) : queue.failed.length > 0 ? (
        <ul
          aria-label={`Failed jobs: ${queueLabel(queue.name)}`}
          className="flex flex-col gap-2 border-t border-line pt-3"
        >
          {queue.failed.map((job) => (
            <li key={job.id} className="flex min-w-0 flex-col gap-1">
              <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs text-steel">
                <code className={MONO}>{job.name}</code>
                <span>
                  {job.attempts} {job.attempts === 1 ? "attempt" : "attempts"}
                </span>
                {job.failedAt ? (
                  <time dateTime={job.failedAt}>{utcStamp(job.failedAt)}</time>
                ) : (
                  <span>time not recorded</span>
                )}
              </span>
              <p className="text-xs leading-relaxed break-words text-paper/80">{job.reason}</p>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/* ── Recent events ──────────────────────────────────────────────────────────────────────────── */

export function RecentEvents() {
  const events = useSystemEvents();
  return (
    <section aria-labelledby="recent-events" className={CARD}>
      <h2 id="recent-events" className={CARD_TITLE}>
        Recent events
      </h2>
      <Loaded
        query={events}
        loading="Loading recent events"
        problem="The server's events couldn't be read."
      >
        {(items) =>
          items.length === 0 ? (
            <p className="text-sm text-steel">Nothing recorded yet.</p>
          ) : (
            <ol aria-label="Recent events" className="flex flex-col gap-2">
              {items.map((event) => (
                <li
                  key={event.id}
                  className="flex min-w-0 flex-col gap-1.5 rounded-xl bg-raised px-3 py-2.5"
                >
                  <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-steel">
                    <time dateTime={event.createdAt} className="tabular-nums">
                      {utcStamp(event.createdAt)}
                    </time>
                    <Badge tone={EVENT_LEVEL_TONE[event.level]}>
                      {EVENT_LEVEL_LABEL[event.level]}
                    </Badge>
                    {event.build ? (
                      <span>
                        Build <code className={MONO}>{event.build}</code>
                      </span>
                    ) : null}
                  </span>
                  <p className="text-[13px] leading-relaxed break-words text-paper/90">
                    {event.message}
                  </p>
                </li>
              ))}
            </ol>
          )
        }
      </Loaded>
    </section>
  );
}
