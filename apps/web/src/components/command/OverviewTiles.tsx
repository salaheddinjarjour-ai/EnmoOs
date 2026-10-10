"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { cx } from "@/components/ui/cx";
import { Skeleton } from "@/components/ui/Skeleton";
import { budgetUse, formatTokens, useBudget } from "@/hooks/useBudget";
import { resetLabel, type Upcoming } from "./command-model";

/*
 * The five numbers at the top of Command Center (UI revision R4), each linking to where it is
 * handled: active clients, approvals waiting on you, posts scheduled in the next seven days, takes
 * rendering now, and today's token budget. Each comes from the same read as its screen, so they
 * agree, and realtime events keep them current.
 */

export function OverviewTiles({
  clients,
  campaigns,
  waiting,
  upcoming,
  rendering,
}: {
  /** Undefined while a read is loading; null when it failed. */
  clients: number | null | undefined;
  campaigns: number | undefined;
  waiting: number | null | undefined;
  upcoming: Upcoming | null | undefined;
  rendering: { count: number; more: boolean } | null | undefined;
}) {
  return (
    <section
      aria-label="Overview"
      className="mb-8 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5"
    >
      <Tile
        href="/clients"
        label="Active clients"
        value={clients}
        detail={
          campaigns === undefined
            ? null
            : `${campaigns} ${campaigns === 1 ? "campaign" : "campaigns"}`
        }
      />
      <Tile
        href="/approvals"
        label="Waiting for you"
        value={waiting}
        tone={waiting ? "green" : undefined}
        detail={waiting ? "Posts to approve" : "Nothing to approve"}
      />
      <Tile
        href="/calendar"
        label="Scheduled · 7 days"
        value={upcoming === null ? null : upcoming?.scheduled}
        detail={
          !upcoming
            ? null
            : upcoming.planned > 0
              ? `${upcoming.planned} more planned, not yet timed`
              : "Publishing slots"
        }
      />
      <Tile
        href="/lab"
        label="Rendering now"
        value={rendering === null ? null : rendering?.count}
        suffix={rendering?.more ? "+" : undefined}
        detail={rendering?.count ? "Videos and images" : "Nothing rendering"}
      />
      <TokensTile />
    </section>
  );
}

function Tile({
  href,
  label,
  value,
  suffix,
  detail,
  tone,
  children,
}: {
  href?: string;
  label: string;
  /** Undefined while loading (a skeleton); null when the read failed (a dash). */
  value: number | string | null | undefined;
  suffix?: string;
  detail: ReactNode;
  tone?: "green" | "amber" | "red";
  children?: ReactNode;
}) {
  const failed = value === null;
  const body = (
    <>
      <span className="text-xs font-medium text-steel">{label}</span>
      {value === undefined ? (
        <Skeleton className="h-8 w-12 rounded-md" />
      ) : failed ? (
        <span className="font-display text-3xl font-medium tracking-tight text-steel">—</span>
      ) : (
        <span
          className={cx(
            "font-display text-3xl font-medium tabular-nums tracking-tight",
            tone === "green" && "text-enmo",
            tone === "amber" && "text-amber-400",
            tone === "red" && "text-red-400",
            !tone && "text-paper",
          )}
        >
          {value}
          {suffix}
        </span>
      )}
      {children}
      <span className="min-h-4 text-xs leading-snug text-steel">
        {failed ? "Couldn't load. Refresh to try again." : detail}
      </span>
    </>
  );
  const className =
    "flex min-w-0 flex-col gap-2 rounded-2xl border border-line bg-panel px-4 py-3.5 transition duration-200 ease-enmo";
  return href ? (
    <Link href={href} className={cx(className, "hover:-translate-y-px hover:border-paper/20")}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}

/** Today's tokens: used of the cap, a bar, what is left and when it resets (UTC). */
function TokensTile() {
  const budget = useBudget();
  if (!budget.data) {
    return <Tile label="Tokens today" value={budget.isError ? null : undefined} detail={null} />;
  }
  const { used, cap, remaining, blockedTasks, resetsAt } = budget.data;
  const use = budgetUse(budget.data);
  return (
    <Tile
      label="Tokens today"
      value={formatTokens(used)}
      suffix={` / ${formatTokens(cap)}`}
      tone={use.exhausted ? "red" : use.tight ? "amber" : undefined}
      detail={
        blockedTasks > 0
          ? `${blockedTasks} ${blockedTasks === 1 ? "task waits" : "tasks wait"} for the reset`
          : `${formatTokens(remaining)} left · ${resetLabel(resetsAt)}`
      }
    >
      <span
        role="meter"
        aria-label="Daily token budget"
        aria-valuemin={0}
        aria-valuemax={cap}
        aria-valuenow={Math.min(used, cap)}
        aria-valuetext={`${formatTokens(used)} of ${formatTokens(cap)} tokens used today`}
        className="flex h-1 w-full overflow-hidden rounded-full bg-paper/[0.08]"
      >
        <span
          className={cx(
            "h-full transition-[width] duration-300 ease-enmo",
            use.exhausted ? "bg-red-400" : use.tight ? "bg-amber-300" : "bg-paper/60",
          )}
          style={{ width: `${use.fraction * 100}%` }}
        />
      </span>
    </Tile>
  );
}
