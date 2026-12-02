"use client";

import { t, tPlural } from "@/i18n";
import Link from "next/link";
import { useId } from "react";
import { Pill } from "./ClientStatusList";
import type { BeforeBoardRow } from "./command-model";

/*
 * The campaigns the pipeline board can't show yet (live review item 21): a campaign has no posts
 * until its plan is approved, so a brief stuck in briefing, or one whose intake failed, would
 * otherwise leave the board saying there are no campaigns while the tiles count them. One row per
 * campaign, with where it stands and the way into its thread.
 */

export function BeforeBoardList({
  rows,
  showClient,
}: {
  rows: readonly BeforeBoardRow[];
  /** All clients' tab: name each campaign's client. */
  showClient: boolean;
}) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className="card-shadow flex min-w-0 flex-col rounded-2xl border border-line bg-panel"
    >
      <header className="flex items-baseline justify-between gap-3 border-b border-line px-5 py-4">
        <h2
          id={headingId}
          className="font-display text-[15px] font-semibold tracking-tight text-paper"
        >
          {t("Not on the board yet")}
        </h2>
        <span className="text-xs font-medium tabular-nums text-steel">
          {tPlural(rows.length, {
            one: "{count} campaign in briefing or planning",
            other: "{count} campaigns in briefing or planning",
          })}
        </span>
      </header>
      <ul className="divide-y divide-line">
        {rows.map((row) => {
          const href = `/brief/${encodeURIComponent(row.id)}`;
          return (
            <li
              key={row.id}
              className="flex items-center justify-between gap-3 px-4 py-3.5 sm:gap-4 sm:px-5"
            >
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <Link
                  href={href}
                  dir="auto"
                  className="w-fit max-w-full truncate text-app-start text-sm font-medium text-paper hover:underline hover:underline-offset-4"
                >
                  {row.name}
                </Link>
                {showClient ? (
                  <span className="text-xs text-steel">
                    {row.client?.name ?? t("No client picked yet")}
                  </span>
                ) : null}
              </div>
              <Pill tone={row.tone ?? undefined} href={href}>
                {row.label}
              </Pill>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
