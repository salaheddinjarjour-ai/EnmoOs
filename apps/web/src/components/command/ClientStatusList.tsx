"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { cx } from "@/components/ui/cx";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { LEGACY_CLIENT_PARAM, withClient } from "@/lib/client-param";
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
  canAddClient,
  onOpen,
}: {
  rows: readonly ClientStatusRow[];
  loading: boolean;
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
          Clients at a glance
        </h2>
        {rows.length > 0 ? (
          <span className="text-xs font-medium tabular-nums text-steel">
            {rows.filter((row) => !row.quiet).length} need attention
          </span>
        ) : null}
      </header>
      {loading ? (
        <LoadingRegion label="Loading client status">
          <div className="flex flex-col gap-3 p-5">
            {Array.from({ length: 3 }, (_, index) => (
              <Skeleton key={index} className="h-10 w-full rounded-xl" />
            ))}
          </div>
        </LoadingRegion>
      ) : rows.length === 0 ? (
        <p className="px-5 py-8 text-sm text-steel">
          No clients yet.{" "}
          {canAddClient ? (
            <Link href="/clients" className="text-enmo underline underline-offset-4">
              Add the first one
            </Link>
          ) : (
            "An admin or manager adds them."
          )}
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {rows.map((row) => (
            <li
              key={row.id}
              className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3.5 gap-y-2 px-5 py-3.5 sm:grid-cols-[auto_minmax(0,1fr)_auto]"
            >
              <span
                aria-hidden
                className="grid size-9 place-items-center rounded-xl bg-enmo-soft font-display text-sm font-semibold text-enmo"
              >
                {Array.from(row.name.trim())[0]?.toUpperCase() ?? "?"}
              </span>
              <div className="flex min-w-0 flex-col gap-1.5">
                <button
                  type="button"
                  onClick={() => onOpen(row.id)}
                  className="w-fit max-w-full truncate text-left text-sm font-medium text-paper hover:underline hover:underline-offset-4"
                >
                  {row.name}
                </button>
                <span className="flex flex-wrap gap-1.5">
                  {row.needsInput > 0 ? (
                    <Pill tone="amber" onClick={() => onOpen(row.id)}>
                      {row.needsInput} {row.needsInput === 1 ? "question" : "questions"} for you
                    </Pill>
                  ) : null}
                  {row.failed > 0 ? (
                    <Pill tone="red" onClick={() => onOpen(row.id)}>
                      {row.failed} failed or stuck
                    </Pill>
                  ) : null}
                  {row.held > 0 ? (
                    <Pill tone="amber" onClick={() => onOpen(row.id)}>
                      {row.held} held
                    </Pill>
                  ) : null}
                  {row.unscheduled > 0 ? (
                    <Pill tone="amber" href={withClient("/calendar", row.id)}>
                      {row.unscheduled} approved, not scheduled
                    </Pill>
                  ) : null}
                  {row.waiting > 0 ? (
                    <Pill
                      tone="green"
                      // The Approvals screen still reads only the older name (approvals-model.ts).
                      href={withClient("/approvals", row.id, LEGACY_CLIENT_PARAM)}
                    >
                      {row.waiting} to approve
                    </Pill>
                  ) : null}
                  {row.scheduled > 0 ? <Pill>{row.scheduled} scheduled this week</Pill> : null}
                  {row.rendering > 0 ? <Pill>{row.rendering} rendering</Pill> : null}
                  {row.quiet && row.scheduled + row.rendering === 0 ? <Pill>All quiet</Pill> : null}
                </span>
              </div>
              <div className="col-start-2 flex items-center justify-between gap-4 sm:col-start-3 sm:flex-col sm:items-end sm:justify-center sm:gap-0.5">
                <span className="text-[13px] font-medium tabular-nums text-paper">
                  {row.posts} {row.posts === 1 ? "post" : "posts"}
                </span>
                <nav
                  aria-label={`${row.name} shortcuts`}
                  className="-mr-2 flex shrink-0 items-center gap-1 text-xs text-steel"
                >
                  <Shortcut href={withClient("/brief", row.id)}>Brief</Shortcut>
                  <Shortcut href={withClient("/lab", row.id)}>Lab</Shortcut>
                  <Shortcut href={withClient("/calendar", row.id)}>Calendar</Shortcut>
                </nav>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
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
function Pill({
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
