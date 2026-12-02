"use client";

import { rich, t, tPlural } from "@/i18n";
import Link from "next/link";
import type { ReactNode } from "react";
import { initials } from "@/components/shell/UserMenu";
import { cx } from "@/components/ui/cx";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { withClient } from "@/lib/client-param";
import type { ClientStatusRow } from "./command-model";

/*
 * Clients at a glance (UI revision R6): one row per client with what needs a person (questions
 * from the agents, failures, posts held off the schedule, approved posts nobody has put on a day,
 * approvals waiting on you) and what is moving (scheduled this week, rendering now), then the way
 * into that client's dashboard, brief, Lab and calendar. Each state is a word, and the ones a
 * person acts on link to where that happens.
 */

export function ClientStatusList({
  rows,
  loading,
  loadingRows,
  canAddClient,
  onOpen,
}: {
  rows: readonly ClientStatusRow[];
  loading: boolean;
  /** How many rows are coming, once the clients are known: the skeleton draws that many. */
  loadingRows?: number;
  canAddClient: boolean;
  /** Opens the client's dashboard tab below. */
  onOpen: (clientId: string) => void;
}) {
  return (
    <section
      aria-labelledby="client-status"
      className="card-shadow flex min-w-0 flex-col rounded-2xl border border-line bg-panel"
    >
      <header className="flex items-baseline justify-between gap-3 border-b border-line px-5 py-4">
        <h2
          id="client-status"
          className="font-display text-[15px] font-semibold tracking-tight text-paper"
        >
          {t("Clients at a glance")}
        </h2>
        {rows.length > 0 ? (
          <span className="text-xs font-medium tabular-nums text-steel">
            {rich("{count} need attention", { count: rows.filter((row) => !row.quiet).length })}
          </span>
        ) : null}
      </header>
      {loading ? (
        <LoadingRegion label={t("Loading client status")}>
          <ul className="divide-y divide-line">
            {Array.from({ length: Math.max(1, loadingRows ?? 3) }, (_, index) => (
              <RowSkeleton key={index} />
            ))}
          </ul>
        </LoadingRegion>
      ) : rows.length === 0 ? (
        <p className="px-5 py-8 text-sm text-steel">
          {rich("No clients yet. {detail}", {
            detail: canAddClient ? (
              <Link href="/clients" className="text-enmo underline underline-offset-4">
                {t("Add the first one")}
              </Link>
            ) : (
              t("An admin or manager adds them.")
            ),
          })}
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {rows.map((row) => (
            <li key={row.id} className={ROW_CLASS}>
              <span
                aria-hidden
                className="grid size-9 place-items-center rounded-xl bg-enmo-soft font-display text-sm font-semibold text-enmo"
              >
                {initials(row.name) || "?"}
              </span>
              <div className="flex min-w-0 flex-col gap-1.5">
                <button
                  type="button"
                  onClick={() => onOpen(row.id)}
                  className="w-fit max-w-full truncate text-start text-sm font-medium text-paper hover:underline hover:underline-offset-4"
                >
                  {row.name}
                </button>
                <span className="flex flex-wrap gap-1.5">
                  {row.needsInput > 0 ? (
                    <Pill tone="amber" onClick={() => onOpen(row.id)}>
                      {tPlural(row.needsInput, {
                        one: "{count} question for you",
                        other: "{count} questions for you",
                      })}
                    </Pill>
                  ) : null}
                  {row.failed > 0 ? (
                    <Pill tone="red" onClick={() => onOpen(row.id)}>
                      {rich("{failed} failed or stuck", { failed: row.failed })}
                    </Pill>
                  ) : null}
                  {row.held > 0 ? (
                    <Pill tone="amber" onClick={() => onOpen(row.id)}>
                      {rich("{held} held", { held: row.held })}
                    </Pill>
                  ) : null}
                  {row.unscheduled > 0 ? (
                    <Pill tone="amber" href={withClient("/calendar", row.id)}>
                      {rich("{unscheduled} approved, not scheduled", {
                        unscheduled: row.unscheduled,
                      })}
                    </Pill>
                  ) : null}
                  {row.waiting > 0 ? (
                    <Pill tone="green" href={withClient("/approvals", row.id)}>
                      {rich("{waiting} to approve", { waiting: row.waiting })}
                    </Pill>
                  ) : null}
                  {row.scheduled > 0 ? (
                    <Pill>
                      {rich("{scheduled} scheduled this week", { scheduled: row.scheduled })}
                    </Pill>
                  ) : null}
                  {row.rendering > 0 ? (
                    <Pill>{rich("{rendering} rendering", { rendering: row.rendering })}</Pill>
                  ) : null}
                  {row.quiet && row.scheduled + row.rendering === 0 ? (
                    <Pill>{t("All quiet")}</Pill>
                  ) : null}
                </span>
              </div>
              <div className={ROW_END_CLASS}>
                <span className="text-[13px] font-medium tabular-nums text-paper">
                  {tPlural(row.posts, { one: "{count} post", other: "{count} posts" })}
                </span>
                <nav
                  aria-label={t("{row} shortcuts", { row: row.name })}
                  className="-me-2 flex shrink-0 items-center gap-1 text-xs text-steel"
                >
                  <Shortcut href={withClient("/brief", row.id)}>{t("Brief")}</Shortcut>
                  <Shortcut href={withClient("/lab", row.id)}>{t("Lab")}</Shortcut>
                  <Shortcut href={withClient("/calendar", row.id)}>{t("Calendar")}</Shortcut>
                </nav>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const ROW_CLASS =
  "grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3.5 gap-y-2 px-5 py-3.5 sm:grid-cols-[auto_minmax(0,1fr)_auto]";
const ROW_END_CLASS =
  "col-start-2 flex items-center justify-between gap-4 sm:col-start-3 sm:flex-col sm:items-end sm:justify-center sm:gap-0.5";

/**
 * A row still loading, in a row's own grid with blocks in its lines (the initial, the name, one
 * pill, the post count, the 36px shortcuts), so the list keeps its height when the rows land.
 */
function RowSkeleton() {
  return (
    <li aria-hidden className={ROW_CLASS}>
      <Skeleton className="size-9 rounded-xl" />
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="text-sm">
          <Skeleton className="inline-block h-3 w-32 align-middle" />
        </div>
        <Skeleton className="h-6 w-36 rounded-full" />
      </div>
      <div className={ROW_END_CLASS}>
        <div className="text-[13px]">
          <Skeleton className="inline-block h-2.5 w-14 align-middle" />
        </div>
        <div className="flex min-h-9 items-center">
          <Skeleton className="h-2.5 w-36" />
        </div>
      </div>
    </li>
  );
}

/** A 36px-tall link: a tap target on a phone, not a line of 16px text. */
function Shortcut({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex min-h-9 items-center rounded-lg px-2 transition-colors hover:bg-raised hover:text-paper"
    >
      {children}
    </Link>
  );
}

const PILL_CLASS = "inline-flex h-6 items-center rounded-full px-2.5 text-xs font-medium";

function toneClass(tone?: "amber" | "red" | "green"): string {
  return cx(
    tone === "amber" && "bg-amber-400/12 text-amber-200",
    tone === "red" && "bg-red-500/12 text-red-300",
    tone === "green" && "bg-enmo-soft text-enmo",
    !tone && "border border-line-strong text-steel",
  );
}

/** A state word; with `href` or `onClick` it is also the way to where that state is dealt with. */
export function Pill({
  tone,
  href,
  onClick,
  children,
}: {
  tone?: "amber" | "red" | "green";
  href?: string;
  onClick?: () => void;
  children: ReactNode;
}) {
  const className = cx(PILL_CLASS, toneClass(tone));
  // The pill stays 24px tall so the row reads as before; the reach is padded out to 36px.
  const reach =
    "relative before:absolute before:-inset-x-1 before:-inset-y-1.5 before:content-['']";
  if (href) {
    return (
      <Link
        href={href}
        className={cx(className, reach, "hover:underline hover:underline-offset-4")}
      >
        {children}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={cx(className, reach, "hover:underline hover:underline-offset-4")}
      >
        {children}
      </button>
    );
  }
  return <span className={className}>{children}</span>;
}
