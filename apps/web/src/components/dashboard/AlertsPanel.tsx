"use client";

import type { AlertKind } from "@enmo/shared";
import Link from "next/link";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { RelativeTime } from "@/components/ui/time";
import { budgetUse, formatTokens, useBudget } from "@/hooks/useBudget";
import { useDashboardAlerts } from "@/hooks/useDashboard";
import { errorMessage } from "@/lib/api";
import { useLiveAlerts } from "@/lib/realtime";
import { alertActionLabel, liveAlertsToShow, openAlertsToShow } from "./alerts-model";

/*
 * What needs a human (MASTER_PLAN §03 "failure/stuck alerts"): the daily token budget when work
 * waits on it, the API's open alerts for the client (GET /dashboard/alerts: flagged and failed
 * posts, escalated, failed and stuck tasks, failed publishing, expiring tokens), each with the
 * route that resolves it, and alerts that arrived live this session about something the list
 * doesn't carry. Dismissing a live alert only hides it here.
 */

const KIND_LABEL: Readonly<Record<AlertKind, string>> = {
  stuck: "Stuck",
  failed: "Failed",
  escalated: "Escalated",
  budget: "Budget",
  token_expiring: "Token",
};

const LINK_CLASS =
  "text-xs whitespace-nowrap text-steel underline decoration-steel/40 underline-offset-4 hover:text-paper";

export function AlertsPanel({
  clientId,
  hideWhenClear = false,
}: {
  clientId?: string;
  /** Render nothing (rather than "All clear") when no alert is open. */
  hideWhenClear?: boolean;
}) {
  const budget = useBudget();
  const alerts = useDashboardAlerts(clientId ? { clientId } : {});
  const { alerts: live, dismissAlert } = useLiveAlerts();

  const use = budget.data ? budgetUse(budget.data) : null;
  const budgetAlert =
    budget.data && (use?.exhausted || budget.data.blockedTasks > 0) ? budget.data : null;
  const open = openAlertsToShow(alerts.data ?? [], { showsBudget: budgetAlert !== null });
  const extra = liveAlertsToShow(live, alerts.data ?? [], {
    clientId,
    showsBudget: budgetAlert !== null,
  });
  const count = open.length + extra.length + (budgetAlert ? 1 : 0);
  const clear = count === 0 && !alerts.isError;
  if (hideWhenClear && (clear || alerts.isPending)) return null;

  return (
    <section aria-label="Alerts" className="flex flex-col gap-3">
      <h2 className="flex items-baseline gap-2.5 font-display text-base font-medium tracking-tight text-paper">
        Alerts
        {alerts.isSuccess ? (
          <span className="font-mono text-[11px] text-steel tabular-nums">{count}</span>
        ) : null}
      </h2>
      {alerts.isError ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-400/25 bg-red-500/[0.04] px-4 py-3 text-sm text-red-200">
          <span>Alerts couldn&apos;t load: {errorMessage(alerts.error)}</span>
          <Button size="sm" variant="ghost" onClick={() => void alerts.refetch()}>
            Try again
          </Button>
        </div>
      ) : null}
      {alerts.isPending ? (
        <p className="rounded-xl border border-line bg-panel/50 px-4 py-3 text-sm text-steel">
          Checking what needs a human…
        </p>
      ) : clear ? (
        <p className="rounded-xl border border-line bg-panel/50 px-4 py-3 text-sm text-steel">
          All clear. Nothing is waiting on a human.
        </p>
      ) : count > 0 ? (
        <ul className="flex flex-col gap-2">
          {budgetAlert ? (
            <AlertRow kind="Budget">
              {use?.exhausted
                ? `Today's token budget is spent (${formatTokens(budgetAlert.used)}/${formatTokens(budgetAlert.cap)}).`
                : `${formatTokens(budgetAlert.remaining)} tokens left today.`}{" "}
              {budgetAlert.blockedTasks > 0
                ? `${budgetAlert.blockedTasks} ${budgetAlert.blockedTasks === 1 ? "task waits" : "tasks wait"} for the reset at UTC midnight.`
                : ""}
            </AlertRow>
          ) : null}
          {open.map((alert) => (
            <AlertRow
              key={alert.id}
              kind={KIND_LABEL[alert.kind]}
              meta={<RelativeTime iso={alert.createdAt} />}
              action={
                alert.href ? (
                  <Link href={alert.href} className={LINK_CLASS}>
                    {alertActionLabel(alert.href)}
                  </Link>
                ) : null
              }
            >
              {alert.message}
            </AlertRow>
          ))}
          {extra.map((alert) => (
            <AlertRow
              key={alert.id}
              kind={KIND_LABEL[alert.kind]}
              meta={<RelativeTime iso={alert.receivedAt} />}
              action={
                <>
                  {alert.campaignId ? (
                    <Link
                      href={`/brief/${encodeURIComponent(alert.campaignId)}`}
                      className={LINK_CLASS}
                    >
                      Open thread
                    </Link>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => dismissAlert(alert.id)}
                    className={LINK_CLASS}
                  >
                    Dismiss
                  </button>
                </>
              }
            >
              {alert.message}
            </AlertRow>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function AlertRow({
  kind,
  meta,
  action,
  children,
}: {
  kind: string;
  meta?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <li
      className={cx(
        "flex flex-wrap items-start justify-between gap-3 rounded-xl border border-amber-300/20 bg-amber-300/[0.03] px-4 py-3",
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span className="mt-0.5 font-mono text-[10px] tracking-[0.16em] whitespace-nowrap text-amber-200 uppercase">
          {kind}
        </span>
        <p className="min-w-0 text-sm leading-relaxed text-paper/85">{children}</p>
      </div>
      <div className="flex items-center gap-3 font-mono text-[10px] text-steel">
        {meta}
        {action}
      </div>
    </li>
  );
}
