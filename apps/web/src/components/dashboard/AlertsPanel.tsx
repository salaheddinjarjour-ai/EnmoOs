"use client";

import { rich, richPlural, t } from "@/i18n";
import type { AlertAction, AlertKind } from "@enmo/shared";
import Link from "next/link";
import { useEffect, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { RelativeTime } from "@/components/ui/time";
import { useToast } from "@/components/ui/Toast";
import { budgetUse, formatTokens, useBudget } from "@/hooks/useBudget";
import { useAnalyzeClient, useDashboardAlerts } from "@/hooks/useDashboard";
import { errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";
import { useLiveAlerts } from "@/lib/realtime";
import {
  ALERT_KIND_LABEL,
  ALERT_KIND_TONE,
  alertActionLabel,
  coveredLiveAlerts,
  liveAlertsToShow,
  openAlertsToShow,
  type AlertTone,
} from "./alerts-model";
import { analysisNotice } from "./learning-model";

/*
 * What needs a human (MASTER_PLAN §03 "failure/stuck alerts"): the daily token budget when work
 * waits on it, the API's open alerts for the client (GET /dashboard/alerts: flagged and failed
 * posts, posts held off the schedule, escalated, failed and stuck tasks, failed publishing,
 * unreadable metrics, failed weekly analyses, expiring tokens), each with the route or action that
 * resolves it (Retry analysis runs a failed week again, for MANAGER+), and alerts that arrived live
 * this session about something the list doesn't carry. A live alert the list has carried is
 * retired, so it can't come back once the list drops it; dismissing one only hides it here. The
 * kind words and colours are the bell's (alerts-model.ts), so both say the same thing.
 */

const LINK_CLASS =
  "inline-flex min-h-9 items-center text-xs whitespace-nowrap text-steel underline decoration-steel/40 underline-offset-4 hover:text-paper";

const KIND_CLASS: Readonly<Record<AlertTone, string>> = {
  red: "text-red-300",
  amber: "text-amber-200",
  green: "text-enmo",
};

const ROW_CLASS: Readonly<Record<AlertTone, string>> = {
  red: "border-red-400/25 bg-red-500/[0.04]",
  amber: "border-amber-300/20 bg-amber-300/[0.03]",
  green: "border-enmo/20 bg-enmo/[0.04]",
};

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
  const canRun = useCan("analyst.run");

  useEffect(() => {
    if (!alerts.data) return;
    for (const id of coveredLiveAlerts(live, alerts.data)) dismissAlert(id);
  }, [live, alerts.data, dismissAlert]);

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
    <section aria-label={t("Alerts")} className="flex flex-col gap-3">
      <h2 className="flex items-baseline gap-2.5 font-display text-base font-medium tracking-tight text-paper">
        {rich("Alerts{detail}", {
          detail: alerts.isSuccess ? (
            <span className="tabular-nums text-xs text-steel ">{count}</span>
          ) : null,
        })}
      </h2>
      {alerts.isError ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-400/25 bg-red-500/[0.04] px-4 py-3 text-sm text-red-200">
          <span>
            {rich("Alerts couldn't load: {errorMessage}", {
              errorMessage: errorMessage(alerts.error),
            })}
          </span>
          <Button size="sm" variant="ghost" onClick={() => void alerts.refetch()}>
            {t("Try again")}
          </Button>
        </div>
      ) : null}
      {alerts.isPending ? (
        <p className="rounded-xl border border-line bg-panel/50 px-4 py-3 text-sm text-steel">
          {t("Checking what needs a human…")}
        </p>
      ) : clear ? (
        <p className="rounded-xl border border-line bg-panel/50 px-4 py-3 text-sm text-steel">
          {t("All clear. No failures, stuck work, held posts or unusual results to act on.")}
        </p>
      ) : count > 0 ? (
        <ul className="flex flex-col gap-2">
          {budgetAlert ? (
            <AlertRow kind="budget">
              {use?.exhausted
                ? budgetAlert.blockedTasks > 0
                  ? richPlural(
                      budgetAlert.blockedTasks,
                      {
                        one: "Today's token budget is spent ({tokens}/{tokens2}). {count} task waits for the reset at UTC midnight.",
                        other:
                          "Today's token budget is spent ({tokens}/{tokens2}). {count} tasks wait for the reset at UTC midnight.",
                      },
                      {
                        tokens: formatTokens(budgetAlert.used),
                        tokens2: formatTokens(budgetAlert.cap),
                      },
                    )
                  : rich("Today's token budget is spent ({tokens}/{tokens2}). ", {
                      tokens: formatTokens(budgetAlert.used),
                      tokens2: formatTokens(budgetAlert.cap),
                    })
                : budgetAlert.blockedTasks > 0
                  ? richPlural(
                      budgetAlert.blockedTasks,
                      {
                        one: "{tokens} tokens left today. {count} task waits for the reset at UTC midnight.",
                        other:
                          "{tokens} tokens left today. {count} tasks wait for the reset at UTC midnight.",
                      },
                      { tokens: formatTokens(budgetAlert.remaining) },
                    )
                  : rich("{tokens} tokens left today. ", {
                      tokens: formatTokens(budgetAlert.remaining),
                    })}
            </AlertRow>
          ) : null}
          {open.map((alert) => (
            <AlertRow
              key={alert.id}
              kind={alert.kind}
              meta={<RelativeTime iso={alert.createdAt} />}
              action={
                alert.action && canRun ? (
                  <RetryAnalysis action={alert.action} />
                ) : alert.href ? (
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
              kind={alert.kind}
              meta={<RelativeTime iso={alert.receivedAt} />}
              action={
                <>
                  {alert.campaignId ? (
                    <Link
                      href={`/brief/${encodeURIComponent(alert.campaignId)}`}
                      className={LINK_CLASS}
                    >
                      {t("Open thread")}
                    </Link>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => dismissAlert(alert.id)}
                    className={LINK_CLASS}
                  >
                    {t("Dismiss")}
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

/**
 * Runs a failed week's analysis again (POST /clients/:id/analyze {weekOf}). Developer's Health tab
 * draws the same button for the same alert.
 */
export function RetryAnalysis({ action }: { action: AlertAction }) {
  const analyze = useAnalyzeClient(action.clientId);
  const toast = useToast();
  return (
    <button
      type="button"
      disabled={analyze.isPending}
      title={t("Run the weekly analysis of the week of {weekOf} again", { weekOf: action.weekOf })}
      onClick={() =>
        analyze.mutate(
          { weekOf: action.weekOf },
          {
            onSuccess: (result) => toast.show(analysisNotice(result)),
            onError: (error) => toast.error(t("The analysis didn't run"), errorMessage(error)),
          },
        )
      }
      className={cx(LINK_CLASS, "disabled:opacity-50")}
    >
      {analyze.isPending ? t("Asking…") : t("Retry analysis")}
    </button>
  );
}

/**
 * One alert: its kind word (coloured like the bell's dot), the message, when, and the way out. On a
 * phone the three stack, so the message keeps the full width instead of a dozen characters.
 */
function AlertRow({
  kind,
  meta,
  action,
  children,
}: {
  kind: AlertKind;
  meta?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  const tone = ALERT_KIND_TONE[kind];
  return (
    <li
      className={cx(
        "flex flex-col gap-1 rounded-xl border px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-3",
        ROW_CLASS[tone],
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-start sm:gap-3">
        <span className={cx("mt-0.5 text-xs font-medium whitespace-nowrap", KIND_CLASS[tone])}>
          {ALERT_KIND_LABEL[kind]}
        </span>
        <p className="min-w-0 text-sm leading-relaxed text-paper/85">{children}</p>
      </div>
      <div className="flex items-center gap-3 tabular-nums text-xs text-steel sm:shrink-0 sm:pt-0.5">
        {meta}
        {action}
      </div>
    </li>
  );
}
