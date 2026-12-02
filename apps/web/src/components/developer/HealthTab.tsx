"use client";

import { rich, t, tMessage } from "@/i18n";
import type { HealthItemDto } from "@enmo/shared";
import Link from "next/link";
import { useId, useState, type ReactNode } from "react";
import { RetryAnalysis } from "@/components/dashboard/AlertsPanel";
import { alertActionLabel } from "@/components/dashboard/alerts-model";
import { HealthReading } from "@/components/health/HealthReading";
import {
  acknowledgeProblem,
  CAUSE_LABEL,
  CAUSE_MEANING,
  CAUSE_TONE,
  causesShown,
  emptyHealthWords,
  openHref,
  readingOf,
  readProblem,
  refreshFailed,
  setAsideDay,
  splitHealth,
  staleLine,
  utcStamp,
} from "@/components/health/health-model";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { Glyph } from "@/components/ui/NavIcon";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormAlert } from "@/components/ui/Field";
import { Name } from "@/components/ui/Name";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { RelativeTime } from "@/components/ui/time";
import { useAcknowledgeHealth, useHealth, useUnacknowledgeHealth } from "@/hooks/useSystemHealth";
import { useCan } from "@/lib/auth";
import { runtimeView } from "@/lib/capabilities";
import { Queues, RecentEvents, ThisServer } from "./ServerSections";

/*
 * Developer, Health (Fixer phase 0, no AI): what is stopped or wrong, each item labelled with the
 * kind of cause and, for a stopped step, whether Retry can work; then what a person set aside;
 * then this server (its build, its start, its settings). An admin also gets the work queues and
 * the server's own events, which are not even asked for otherwise.
 *
 * The tab has no capability of its own, on purpose: a web build from before one existed refuses a
 * session that lists a capability it doesn't know, which would lock people out during a deploy.
 * So setting aside goes with tasks.resolveEscalation (Manager, Admin: those who may press Retry),
 * and the queues and events with audit.read (Admin only), as the API's routes do.
 *
 * The list is read again every minute while the tab is open: part of it raises no alert, so no
 * live event says it changed. When one of those reads fails, the list stays and a line says it
 * couldn't refresh and when what is shown was read. Setting an item aside only moves it down the
 * page for everyone; it comes back by itself when the same thing fails again.
 *
 * The list holds what the viewer is sent, which is not everything for everyone: the server's own
 * faults go to an admin only. So "Nothing needs attention." is about that list, and someone who
 * isn't an admin is told an admin sees more here.
 */

const SECTION_TITLE = "font-display text-[15px] font-semibold tracking-tight text-paper";

const LINK_CLASS =
  "inline-flex min-h-9 items-center text-xs whitespace-nowrap text-steel underline decoration-steel/40 underline-offset-4 hover:text-paper";

export function HealthTab() {
  const canSeeSystem = useCan("audit.read");
  return (
    <div className="flex flex-col gap-8">
      <HealthList />
      <ThisServer />
      {canSeeSystem ? (
        <>
          <Queues />
          <RecentEvents />
        </>
      ) : null}
    </div>
  );
}

/** "Needs attention" and, under it, "Set aside". */
function HealthList() {
  const health = useHealth();
  const canSetAside = useCan("tasks.resolveEscalation");
  // The server's own faults are in the list only for an admin (as the queues and events are).
  const empty = emptyHealthWords(useCan("audit.read"));
  const acknowledge = useAcknowledgeHealth();
  const unacknowledge = useUnacknowledgeHealth();
  // Why the last "Set aside" or "Bring back" didn't happen; cleared by the next one that does.
  const [problem, setProblem] = useState<string | null>(null);
  const view = runtimeView(health);
  const { open, setAside } = splitHealth(health.data ?? []);
  const busy = acknowledge.isPending || unacknowledge.isPending;

  function putAside(item: HealthItemDto) {
    acknowledge.mutate(
      { id: item.id, fingerprint: item.fingerprint },
      {
        onSuccess: () => setProblem(null),
        onError: (error) => setProblem(acknowledgeProblem(error)),
      },
    );
  }

  function bringBack(item: HealthItemDto) {
    unacknowledge.mutate(
      { id: item.id },
      {
        onSuccess: () => setProblem(null),
        onError: (error) => setProblem(acknowledgeProblem(error)),
      },
    );
  }

  return (
    <>
      <section aria-labelledby="health-open" className="flex flex-col gap-3">
        <h2 className={SECTION_TITLE}>
          <span id="health-open">{t("Needs attention")}</span>
          {view === "ready" ? (
            <span className="ms-2.5 text-xs font-normal tabular-nums text-steel">
              {open.length}
            </span>
          ) : null}
        </h2>
        {problem ? <FormAlert>{problem}</FormAlert> : null}
        {refreshFailed(health) ? (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl bg-amber-400/10 px-3 py-2 text-xs leading-snug text-amber-200"
          >
            <span>{staleLine(health.dataUpdatedAt)}</span>
            <Button
              size="sm"
              loading={health.fetchStatus === "fetching"}
              onClick={() => void health.refetch()}
            >
              {t("Try again")}
            </Button>
          </div>
        ) : null}
        {view === "loading" ? (
          <LoadingRegion label={t("Loading the health list")}>
            <div className="flex flex-col gap-3">
              {[0, 1].map((slot) => (
                <Skeleton key={slot} className="h-28 w-full rounded-2xl" />
              ))}
            </div>
          </LoadingRegion>
        ) : view === "failed" ? (
          <div className="flex flex-col items-start gap-3">
            <FormAlert>
              {readProblem(
                health.error ?? health.failureReason,
                t("The health list couldn't be read."),
              )}
            </FormAlert>
            <Button
              size="sm"
              loading={health.fetchStatus === "fetching"}
              onClick={() => void health.refetch()}
            >
              {t("Try again")}
            </Button>
          </div>
        ) : open.length === 0 ? (
          <EmptyState headingLevel="h3" title={empty.title} description={empty.description} />
        ) : (
          <>
            <dl className="flex flex-col gap-1 text-xs leading-relaxed text-steel">
              {causesShown(open).map((cause) => (
                <div key={cause} className="flex flex-wrap gap-x-1.5">
                  <dt className="font-medium text-paper/80">{CAUSE_LABEL[cause]}:</dt>
                  <dd>{CAUSE_MEANING[cause]}</dd>
                </div>
              ))}
            </dl>
            <ul aria-label={t("Needs attention")} className="flex flex-col gap-3">
              {open.map((item) => (
                <OpenItem
                  key={item.id}
                  item={item}
                  canSetAside={canSetAside}
                  busy={busy}
                  pending={acknowledge.isPending && acknowledge.variables.id === item.id}
                  onSetAside={() => putAside(item)}
                />
              ))}
            </ul>
          </>
        )}
      </section>
      {setAside.length > 0 ? (
        <SetAside
          items={setAside}
          canBringBack={canSetAside}
          busy={busy}
          pendingId={unacknowledge.isPending ? unacknowledge.variables.id : null}
          onBringBack={bringBack}
        />
      ) : null}
    </>
  );
}

/**
 * A title still in the API's words (it may be an Arabic brand's) finds its own direction; one shown
 * in the app's language runs with the page, even when it opens with a Latin name.
 */
function titleDirection(item: Pick<HealthItemDto, "title">): "auto" | undefined {
  return tMessage(item.title) === item.title ? "auto" : undefined;
}

/** "Set aside by Rana, 14 Nov", or without a name when the account is gone. */
function setAsideWords({ by, at }: NonNullable<HealthItemDto["acknowledged"]>): ReactNode {
  const day = <time dateTime={at}>{setAsideDay(at)}</time>;
  return by
    ? rich("Set aside by {person}, {day}", { person: <Name>{by}</Name>, day })
    : rich("Set aside, {day}", { day });
}

/** One open item: its cause, what is wrong, what the list says about it, and the ways out. */
function OpenItem({
  item,
  canSetAside,
  busy,
  pending,
  onSetAside,
}: {
  item: HealthItemDto;
  canSetAside: boolean;
  busy: boolean;
  pending: boolean;
  onSetAside: () => void;
}) {
  const canRun = useCan("analyst.run");
  const href = openHref(item.href);
  const title = tMessage(item.title);
  return (
    <li className="card-shadow flex min-w-0 flex-col gap-3 rounded-2xl border border-line bg-panel p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <Badge tone={CAUSE_TONE[item.cause]} title={CAUSE_MEANING[item.cause]}>
          {CAUSE_LABEL[item.cause]}
        </Badge>
        <RelativeTime iso={item.createdAt} className="text-xs text-steel" />
      </div>
      <p
        dir={titleDirection(item)}
        className="text-sm leading-relaxed font-medium break-words text-paper"
      >
        {title}
      </p>
      <HealthReading reading={readingOf(item)} />
      {item.setting ? (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-steel">
          {t("Setting:")}
          <code className="rounded-md border border-line bg-raised px-1.5 py-0.5 font-mono text-[12px] break-all text-paper">
            {item.setting}
          </code>
        </p>
      ) : null}
      {href || (item.action && canRun) || canSetAside ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {href ? (
            <Link href={href} className={LINK_CLASS}>
              {alertActionLabel(href)}
            </Link>
          ) : null}
          {item.action && canRun ? <RetryAnalysis action={item.action} /> : null}
          {canSetAside ? (
            <Button
              size="sm"
              aria-label={t("Set aside: {item}", { item: title })}
              loading={pending}
              disabled={busy}
              onClick={onSetAside}
            >
              {t("Set aside")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

/** The items a person set aside, folded until asked for: who did, when, and the way back. */
function SetAside({
  items,
  canBringBack,
  busy,
  pendingId,
  onBringBack,
}: {
  items: readonly HealthItemDto[];
  canBringBack: boolean;
  busy: boolean;
  pendingId: string | null;
  onBringBack: (item: HealthItemDto) => void;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  return (
    <section aria-labelledby="health-set-aside" className="flex flex-col gap-3">
      <h2 id="health-set-aside">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setOpen((shown) => !shown)}
          className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-line bg-panel px-4 text-start transition-colors duration-200 hover:bg-raised"
        >
          <span className={SECTION_TITLE}>{t("Set aside ({count})", { count: items.length })}</span>
          <Glyph
            d="m4 6 4 4 4-4"
            className={cx(
              "size-4 text-steel transition-transform duration-200",
              open && "rotate-180",
            )}
          />
        </button>
      </h2>
      <ul
        id={listId}
        hidden={!open}
        aria-label={t("Set aside##list")}
        className="flex flex-col gap-2"
      >
        {items.map((item) => (
          <li
            key={item.id}
            className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-panel/60 px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4"
          >
            <div className="flex min-w-0 flex-col gap-1.5">
              <Badge tone={CAUSE_TONE[item.cause]} className="self-start">
                {CAUSE_LABEL[item.cause]}
              </Badge>
              <p
                dir={titleDirection(item)}
                className="text-sm leading-relaxed break-words text-paper/90"
              >
                {tMessage(item.title)}
              </p>
              {item.acknowledged ? (
                <p className="text-xs text-steel" title={utcStamp(item.acknowledged.at)}>
                  {setAsideWords(item.acknowledged)}
                </p>
              ) : null}
            </div>
            {canBringBack ? (
              <Button
                size="sm"
                variant="ghost"
                aria-label={t("Bring back: {item}", { item: tMessage(item.title) })}
                loading={pendingId === item.id}
                disabled={busy}
                onClick={() => onBringBack(item)}
                className="self-start"
              >
                {t("Bring back")}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
