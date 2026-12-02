"use client";

import { rich, t } from "@/i18n";
import type { ClientDto } from "@enmo/shared";
import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { UserText } from "@/components/ui/UserText";
import { cx } from "@/components/ui/cx";
import { useToast } from "@/components/ui/Toast";
import { useReports, useRequestReport } from "@/hooks/useResults";
import { errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";
import { ReportEditor } from "./ReportEditor";
import { formatPeriod, reportRowLine, reportState } from "./results-model";

/*
 * The client's reports (Phase 2, unit E), under its results: the ones made so far, newest period
 * first, and a button to make one for the days on screen. A new report is built in the background
 * (the numbers, then the Analyst's summary); a person edits the summary, marks it ready and sends
 * the client its link.
 */

export function ReportsPanel({
  client,
  range,
  nothingPublished = false,
  className,
}: {
  client: Pick<ClientDto, "id" | "name">;
  /** The days on screen: what "make a report" covers. */
  range: { from: string; to: string };
  /** No post went out in those days: there is nothing to put in a report. */
  nothingPublished?: boolean;
  className?: string;
}) {
  const canManage = useCan("reports.manage");
  const toast = useToast();
  const reports = useReports({ clientId: client.id });
  const request = useRequestReport();
  const [openId, setOpenId] = useState<string | null>(null);
  const items = reports.data ?? [];
  const open = items.find((report) => report.id === openId) ?? null;

  function make() {
    request.mutate(
      { clientId: client.id, periodStart: range.from, periodEnd: range.to },
      {
        onSuccess: (report) => {
          setOpenId(report.id);
          toast.success(t("Building the report"), t("The numbers and summary appear in a moment."));
        },
        onError: (error) => toast.error(t("Couldn't make the report"), errorMessage(error)),
      },
    );
  }

  return (
    <section aria-label={t("Reports")} className={className}>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-medium tracking-tight text-paper">
            {t("Reports")}
          </h2>
          <p className="mt-1 text-sm text-steel">
            {rich("What {client} reads: the numbers and a short summary, on a private link.", {
              client: <UserText>{client.name}</UserText>,
            })}
          </p>
        </div>
        {canManage ? (
          <Button
            variant="secondary"
            loading={request.isPending}
            disabled={nothingPublished}
            onClick={make}
          >
            {rich("Make a report for {period}", { period: formatPeriod(range.from, range.to) })}
          </Button>
        ) : null}
      </div>
      {canManage && nothingPublished ? (
        <p className="mb-4 text-sm text-steel">
          {t(
            "Nothing was published in these days, so there is nothing to report yet. Pick other days above.",
          )}
        </p>
      ) : null}

      {reports.isError ? (
        <p role="alert" className="text-sm text-paper/80">
          {errorMessage(reports.error)}
        </p>
      ) : items.length === 0 ? (
        <p className="rounded-xl border border-line bg-panel/40 px-4 py-6 text-sm text-steel">
          {reports.isPending
            ? t("Loading reports")
            : t(
                "No report for {client} yet. Make one above, or wait: a draft for last month appears in the first days of each month once {client} has had posts published.",
                { client: client.name },
              )}
        </p>
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line bg-panel/40">
          {items.map((report) => {
            const state = reportState(report);
            const expanded = report.id === openId;
            return (
              <li key={report.id}>
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setOpenId(expanded ? null : report.id)}
                  className={cx(
                    "flex w-full items-center justify-between gap-4 px-4 py-3 text-start transition-colors hover:bg-paper/[0.03]",
                    expanded && "bg-paper/[0.03]",
                  )}
                >
                  <span className="flex min-w-0 flex-col">
                    <span dir="auto" className="truncate text-sm text-paper text-app-start">
                      {report.title}
                    </span>
                    <span className="text-xs text-steel">{reportRowLine(report)}</span>
                  </span>
                  <Badge tone={state.tone}>{state.label}</Badge>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {open ? (
        <ReportEditor
          // A saved edit or a finished build starts the form from what is stored.
          key={`${open.id}:${open.updatedAt}`}
          report={open}
          clientName={client.name}
          className="mt-4"
        />
      ) : null}
    </section>
  );
}
