"use client";

import { t, tPlural } from "@/i18n";
import Link from "next/link";
import type { ReactNode } from "react";
import { cx } from "@/components/ui/cx";
import { Progress } from "@/components/ui/Progress";
import { budgetUse, formatTokens, useBudget } from "@/hooks/useBudget";
import { readFailed, resetLabel, type Upcoming } from "./command-model";

/*
 * The five numbers at the top of Overview (UI revision R4), each linking to where it is
 * handled: active clients, approvals waiting on you, posts scheduled in the next seven days, takes
 * rendering now, and today's token budget. Each comes from the same read as its screen, so they
 * agree, and realtime events keep them current.
 *
 * Style refresh: one hero card. Active clients is the big number, today's tokens its progress bar,
 * and the other three are the small stat column on the right.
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
      aria-label={t("Overview")}
      className="hero-surface mb-8 grid grid-cols-1 rounded-2xl lg:grid-cols-[minmax(0,1fr)_21rem]"
    >
      <div className="flex min-w-0 flex-col justify-between gap-8 p-5 sm:p-7">
        <LeadStat
          href="/clients"
          label={t("Active clients")}
          value={clients}
          detail={
            campaigns === undefined
              ? null
              : tPlural(campaigns, { one: "{count} campaign", other: "{count} campaigns" })
          }
        />
        <TokensBar />
      </div>
      <div className="hero-line flex flex-col border-t lg:border-t-0 lg:border-s">
        <Stat
          href="/approvals"
          label={t("Waiting for you")}
          value={waiting}
          highlight={Boolean(waiting)}
          detail={waiting ? t("Posts to approve") : t("Nothing to approve")}
        />
        <Stat
          href="/calendar"
          label={t("Scheduled · 7 days")}
          value={upcoming === null ? null : upcoming?.scheduled}
          detail={
            !upcoming
              ? null
              : upcoming.planned > 0
                ? t("{planned} more planned, not scheduled yet", { planned: upcoming.planned })
                : t("Publishing slots")
          }
        />
        <Stat
          href="/lab"
          label={t("Rendering now")}
          value={rendering === null ? null : rendering?.count}
          suffix={rendering?.more ? "+" : undefined}
          detail={rendering?.count ? t("Videos and images") : t("Nothing rendering")}
        />
      </div>
    </section>
  );
}

/**
 * A number still loading: a soft block on the hero. Each stands in the box of what replaces it (a
 * line of the same text size, the same bar), so nothing on the hero moves when the reads land.
 */
function HeroSkeleton({ className }: { className: string }) {
  return <span aria-hidden className={cx("shimmer rounded-lg bg-white/10", className)} />;
}

function LeadStat({
  href,
  label,
  value,
  detail,
}: {
  href: string;
  label: string;
  /** Undefined while loading (a skeleton); null when the read failed (a dash). */
  value: number | null | undefined;
  detail: ReactNode;
}) {
  const failed = value === null;
  return (
    <Link href={href} className="group/lead flex min-w-0 flex-col gap-1.5 self-start">
      <span className="flex items-center gap-3">
        <span className="hero-ink-muted text-[13px] font-medium">{label}</span>
        <span
          aria-hidden
          className="hero-line grid size-7 place-items-center rounded-lg border bg-white/[0.06] transition-colors duration-200 group-hover/lead:bg-white/[0.14]"
        >
          <svg
            viewBox="0 0 16 16"
            className="size-3"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.6}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M5 11 11 5M6 5h5v5" />
          </svg>
        </span>
      </span>
      {value === undefined ? (
        // text-6xl at leading-none is a 60px line.
        <HeroSkeleton className="block h-15 w-24" />
      ) : failed ? (
        <span className="hero-ink-muted font-display text-6xl leading-none font-semibold tracking-tight">
          —
        </span>
      ) : (
        <span className="font-display text-6xl leading-none font-semibold tracking-tight tabular-nums">
          {value}
        </span>
      )}
      <span className="hero-ink-muted min-h-5 text-sm">
        {failed ? t("Couldn't load. Refresh to try again.") : detail}
      </span>
    </Link>
  );
}

function Stat({
  href,
  label,
  value,
  suffix,
  detail,
  highlight,
}: {
  href: string;
  label: string;
  /** Undefined while loading (a skeleton); null when the read failed (a dash). */
  value: number | null | undefined;
  suffix?: string;
  detail: ReactNode;
  /** The number is something waiting on a person: it takes the mint accent. */
  highlight?: boolean;
}) {
  const failed = value === null;
  return (
    <Link
      href={href}
      className="hero-line grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-0.5 border-t px-5 py-3.5 transition-colors duration-200 first:border-t-0 hover:bg-white/[0.05] sm:px-6"
    >
      <span className="hero-ink-muted col-start-1 row-start-1 text-xs font-medium">{label}</span>
      {value === undefined ? (
        // A text-3xl line is 36px.
        <HeroSkeleton className="col-start-2 row-span-2 row-start-1 block h-9 w-10" />
      ) : failed ? (
        <span className="hero-ink-muted col-start-2 row-span-2 row-start-1 font-display text-3xl font-semibold">
          —
        </span>
      ) : (
        <span
          className={cx(
            "col-start-2 row-span-2 row-start-1 font-display text-3xl font-semibold tracking-tight tabular-nums",
            highlight && "text-(--hero-fill)",
          )}
        >
          {value}
          {suffix}
        </span>
      )}
      <span className="hero-ink-muted col-start-1 row-start-2 min-h-lh text-xs leading-snug">
        {failed ? t("Couldn't load. Refresh to try again.") : detail}
      </span>
    </Link>
  );
}

/** Today's tokens: used of the cap, a bar, what is left and when it resets (UTC). */
function TokensBar() {
  const budget = useBudget();
  const label = <span className="hero-ink-muted text-[13px] font-medium">{t("Tokens today")}</span>;
  if (readFailed(budget)) {
    return (
      <div className="flex flex-col gap-2">
        {label}
        <span className="hero-ink-muted text-sm">{t("Couldn't load. Refresh to try again.")}</span>
      </div>
    );
  }
  if (!budget.data) {
    // The loaded layout with blocks in its lines and an empty bar, so it is the same height.
    return (
      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-3">
          {label}
          <span className="font-display text-lg font-semibold">
            <HeroSkeleton className="inline-block h-4 w-24 align-baseline" />
          </span>
        </div>
        <Progress variant="hero" value={0} />
        <span className="text-xs leading-snug">
          <HeroSkeleton className="inline-block h-2.5 w-40 align-baseline" />
        </span>
      </div>
    );
  }
  const { used, cap, remaining, blockedTasks, resetsAt } = budget.data;
  const use = budgetUse(budget.data);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        {label}
        <span
          className={cx(
            "font-display text-lg font-semibold tabular-nums",
            use.exhausted && "text-[#fecaca]",
            use.tight && !use.exhausted && "text-[#fde68a]",
          )}
        >
          {formatTokens(used)}
          <span className="hero-ink-muted font-normal">{` / ${formatTokens(cap)}`}</span>
        </span>
      </div>
      <Progress
        variant="hero"
        value={use.fraction}
        fillClassName={use.exhausted ? "bg-[#f87171]" : use.tight ? "bg-[#fcd34d]" : undefined}
        meter={{
          label: t("Daily token budget"),
          now: Math.min(used, cap),
          max: cap,
          text: t("{tokens} of {tokens2} tokens used today", {
            tokens: formatTokens(used),
            tokens2: formatTokens(cap),
          }),
        }}
      />
      <span className="hero-ink-muted text-xs leading-snug">
        {blockedTasks > 0
          ? tPlural(blockedTasks, {
              one: "{count} task waits for the reset",
              other: "{count} tasks wait for the reset",
            })
          : t("{tokens} left · {resetLabel}", {
              tokens: formatTokens(remaining),
              resetLabel: resetLabel(resetsAt),
            })}
      </span>
    </div>
  );
}
