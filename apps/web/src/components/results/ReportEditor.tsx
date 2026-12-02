"use client";

import { rich, t } from "@/i18n";
import { REPORT_SUMMARY_MAX, REPORT_TITLE_MAX, type ReportDto } from "@enmo/shared";
import { useState } from "react";
import { ShareLinkPanel } from "@/components/share/ShareLinkPanel";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { cx } from "@/components/ui/cx";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";
import { formatDateTime } from "@/components/ui/time";
import { useRequestReport, useUpdateReport } from "@/hooks/useResults";
import { errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";
import {
  formatCount,
  formatMeasured,
  formatPeriod,
  formatRate,
  formatVsUsual,
  reportActions,
  reportState,
} from "./results-model";

/*
 * One report, open for editing (Phase 2, unit E). The summary is the Analyst's draft; whatever a
 * person writes here is what the client reads. Ready means the numbers are built and the words are
 * approved; only a ready report shows on the client's link. Sent is final.
 */

export function ReportEditor({
  report,
  clientName,
  className,
}: {
  report: ReportDto;
  clientName: string;
  className?: string;
}) {
  const canManage = useCan("reports.manage");
  const toast = useToast();
  const update = useUpdateReport();
  const again = useRequestReport();
  const [title, setTitle] = useState(report.title);
  const [summary, setSummary] = useState(report.summary);
  const [confirmSend, setConfirmSend] = useState(false);

  const state = reportState(report);
  const actions = reportActions(report);
  const editable = canManage && actions.edit;
  const changes = {
    ...(title.trim() !== report.title ? { title } : {}),
    ...(summary.trim() !== report.summary ? { summary } : {}),
  };
  const dirty = Object.keys(changes).length > 0;
  const { totals } = report.data;

  function save(extra: { status?: "DRAFT" | "READY" | "SENT" } = {}) {
    // The panel re-keys this editor on the report's updatedAt, so it unmounts as the save lands
    // and callbacks handed to mutate() would be dropped with it: the toast waits on the promise
    // instead (the toast provider lives in the shell and outlives this form).
    update.mutateAsync({ id: report.id, ...changes, ...extra }).then(
      () => {
        setConfirmSend(false);
        if (extra.status === "READY") {
          toast.success(
            t("Marked ready"),
            t("Make the link for {clientName} below and send it.", { clientName }),
          );
        } else if (extra.status === "SENT") {
          toast.success(t("Marked sent"));
        } else if (extra.status === "DRAFT") {
          toast.success(
            t("Back to draft"),
            t("The link shows the client nothing until it is ready again."),
          );
        } else {
          toast.success(t("Saved"));
        }
      },
      (error: unknown) => toast.error(t("Couldn't save the report"), errorMessage(error)),
    );
  }

  function buildAgain() {
    again.mutate(
      {
        clientId: report.client.id,
        periodStart: report.periodStart,
        periodEnd: report.periodEnd,
      },
      {
        onSuccess: () => toast.success(t("Building the report again")),
        onError: (error) => toast.error(t("Couldn't build the report"), errorMessage(error)),
      },
    );
  }

  return (
    <div className={cx("rounded-xl border border-line bg-panel/40 p-5", className)}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="text-sm text-steel">
          {report.sentAt
            ? rich("{period} · {timezone} time · sent {dateTime}", {
                period: formatPeriod(report.periodStart, report.periodEnd),
                timezone: report.data.timezone,
                dateTime: formatDateTime(report.sentAt),
              })
            : rich("{period} · {timezone} time", {
                period: formatPeriod(report.periodStart, report.periodEnd),
                timezone: report.data.timezone,
              })}
        </p>
        <Badge tone={state.tone}>{state.label}</Badge>
      </div>
      {state.note ? (
        <p role="status" className="mt-3 text-sm text-amber-200">
          {state.note}
        </p>
      ) : null}

      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
        {[
          [t("Posts"), formatCount(totals.posts)],
          [t("Views"), formatMeasured(totals.views, totals)],
          [t("Reach"), formatMeasured(totals.reach, totals)],
          [t("Engagement rate"), formatRate(totals.engagementRate)],
          [t("Against usual"), formatVsUsual(totals.vsBaseline)],
        ].map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-steel">{label}</dt>
            <dd className="tabular-nums text-paper">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-5 flex flex-col gap-4">
        <Input
          label={t("Title")}
          value={title}
          maxLength={REPORT_TITLE_MAX}
          disabled={!editable}
          onChange={(event) => setTitle(event.target.value)}
        />
        <Textarea
          label={t("Summary")}
          hint={t(
            "What {clientName} reads at the top of the report. Plain paragraphs; separate them with a blank line.",
            { clientName },
          )}
          value={summary}
          rows={9}
          maxLength={REPORT_SUMMARY_MAX}
          showCount
          disabled={!editable}
          onChange={(event) => setSummary(event.target.value)}
        />
      </div>

      {canManage ? (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {actions.edit ? (
            <Button
              variant="secondary"
              disabled={!dirty}
              loading={update.isPending}
              onClick={() => save()}
            >
              {t("Save")}
            </Button>
          ) : null}
          {actions.markReady ? (
            <Button
              variant="primary"
              loading={update.isPending}
              onClick={() => save({ status: "READY" })}
            >
              {t("Mark ready")}
            </Button>
          ) : null}
          {actions.backToDraft ? (
            <Button
              variant="ghost"
              loading={update.isPending}
              onClick={() => save({ status: "DRAFT" })}
            >
              {t("Back to draft")}
            </Button>
          ) : null}
          {actions.markSent ? (
            <Button variant="secondary" onClick={() => setConfirmSend(true)}>
              {t("Mark as sent")}
            </Button>
          ) : null}
          {actions.buildAgain ? (
            <Button variant="ghost" loading={again.isPending} onClick={buildAgain}>
              {t("Build again")}
            </Button>
          ) : null}
        </div>
      ) : (
        <p className="mt-4 text-sm text-steel">
          {t("A manager or admin edits and sends reports.")}
        </p>
      )}
      {actions.buildAgain && canManage ? (
        <p className="mt-2 text-xs text-steel">
          {t(
            "Building again replaces the numbers and the summary, and puts the report back to a draft.",
          )}
        </p>
      ) : null}

      <div className="mt-6 border-t border-line pt-5">
        <h3 className="mb-1 font-display text-base font-medium text-paper">
          {rich("Link for {clientName}", { clientName })}
        </h3>
        {actions.link ? (
          <>
            <p className="mb-3 text-sm text-steel">
              {t(
                "The page shows the summary, the numbers and the top posts, and prints cleanly as a PDF. Nothing about the team or other clients is on it.",
              )}
            </p>
            <ShareLinkPanel
              kind="REPORT"
              target={{ reportId: report.id }}
              clientName={clientName}
            />
          </>
        ) : (
          <p className="text-sm text-steel">
            {t(
              "Mark the report ready first. A draft shows the client nothing, even through a link.",
            )}
          </p>
        )}
      </div>

      <ConfirmDialog
        open={confirmSend}
        onClose={() => setConfirmSend(false)}
        onConfirm={() => save({ status: "SENT" })}
        title={t("Mark this report as sent?")}
        description={t(
          "A sent report can't be edited or built again. Its link keeps working until it expires.",
        )}
        confirmLabel={t("Mark as sent")}
        tone="primary"
        pending={update.isPending}
      />
    </div>
  );
}
