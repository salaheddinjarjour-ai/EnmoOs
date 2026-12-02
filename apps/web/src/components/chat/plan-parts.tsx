"use client";

import { intlLocale, rich, t } from "@/i18n";
import { VerbatimText, type BudgetDto, type TaskGraphDto } from "@enmo/shared";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { FormAlert } from "@/components/ui/Field";
import { Skeleton } from "@/components/ui/Skeleton";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";
import { budgetUse, formatTokens, useBudget } from "@/hooks/useBudget";
import type { useApprovePlan, useRequestPlanChanges } from "@/hooks/useTaskGraph";
import { errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";

/*
 * The two parts of a plan that are the same wherever the plan is shown (the plan card in the
 * conversation, and the campaign's Plan view): the code-computed estimate against what is left of
 * today's token budget, and the decision on a plan that waits (start it, or ask for a new version
 * with the reviewer's words passed to the Manager verbatim).
 */

const USD = new Intl.NumberFormat(intlLocale("en-US"), {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 3,
});
const RESET_TIME = new Intl.DateTimeFormat(intlLocale("en-GB"), {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

const FEEDBACK_MAX = 4000;

/** The plan's estimate; `live` compares it with what is left of today's budget. */
export function PlanEstimate({ graph, live }: { graph: TaskGraphDto; live: boolean }) {
  const budget = useBudget();
  const { estimate } = graph;
  const tokens = estimate.inputTokens + estimate.outputTokens;

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-line bg-void/50 px-4 py-3.5">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h4 className="text-xs text-steel font-medium">{t("Estimate")}</h4>
        <p className="tabular-nums text-xs text-paper ">
          {rich("{calls} calls · {tokens} in · {tokens2} out · {format}", {
            calls: estimate.calls,
            tokens: formatTokens(estimate.inputTokens),
            tokens2: formatTokens(estimate.outputTokens),
            format: USD.format(estimate.usd),
          })}
        </p>
      </div>
      {live && budget.data ? <BudgetComparison tokens={tokens} budget={budget.data} /> : null}
      {live && budget.isPending ? <Skeleton className="h-1.5 w-full" /> : null}
    </div>
  );
}

function BudgetComparison({ tokens, budget }: { tokens: number; budget: BudgetDto }) {
  const over = tokens > budget.remaining;
  const used = budgetUse(budget);
  const planShare = budget.cap > 0 ? Math.min(1 - used.fraction, tokens / budget.cap) : 0;
  return (
    <div className="flex flex-col gap-2">
      <div
        role="meter"
        aria-label={t("Today's token budget with this plan")}
        aria-valuemin={0}
        aria-valuemax={budget.cap}
        aria-valuenow={Math.min(budget.cap, budget.used + tokens)}
        className="flex h-1.5 w-full overflow-hidden rounded-full bg-paper/[0.06]"
      >
        <span className="h-full bg-steel/60" style={{ width: `${used.fraction * 100}%` }} />
        <span
          className={cx("h-full", over ? "bg-amber-300/80" : "bg-paper/70")}
          style={{ width: `${planShare * 100}%` }}
        />
      </div>
      <p className={cx("text-xs leading-relaxed", over ? "text-amber-100" : "text-steel")}>
        {over ? (
          <>
            {rich(
              "<b>Over today's remaining budget.</b> This plan needs about {tokens} tokens and {tokens2} are left of {tokens3}. Work past the cap waits for the reset at {format} UTC.",
              {
                b: (text) => <strong className="font-medium">{text}</strong>,
                tokens: formatTokens(tokens),
                tokens2: formatTokens(budget.remaining),
                tokens3: formatTokens(budget.cap),
                format: RESET_TIME.format(new Date(budget.resetsAt)),
              },
            )}
          </>
        ) : (
          <>
            {rich("About {tokens} of the {tokens2} tokens left today ({tokens3} daily cap).", {
              tokens: formatTokens(tokens),
              tokens2: formatTokens(budget.remaining),
              tokens3: formatTokens(budget.cap),
            })}
          </>
        )}
      </p>
    </div>
  );
}

/**
 * Start the plan, or ask for changes. The two mutations belong to the caller: approving takes
 * these buttons away, and the mutation must still hear back (its toast) after they are gone.
 */
export function PlanDecision({
  graph,
  approve,
  requestChanges,
  className = "border-t border-line pt-4",
}: {
  graph: TaskGraphDto;
  approve: ReturnType<typeof useApprovePlan>;
  requestChanges: ReturnType<typeof useRequestPlanChanges>;
  className?: string;
}) {
  const toast = useToast();
  const canApprove = useCan("plan.approve");
  const canRequest = useCan("plan.requestChanges");
  const [editing, setEditing] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  function approvePlan() {
    approve.mutate(graph.id, {
      onSuccess: () =>
        toast.success(
          t("Plan approved"),
          t("Work has started. Your posts show up here when they are ready."),
        ),
    });
  }

  function sendChanges() {
    // Validated as sent: the feedback is never trimmed on its way to the Manager.
    if (!VerbatimText.safeParse(feedback).success) {
      setFeedbackError(t("Say what should change"));
      return;
    }
    setFeedbackError(null);
    requestChanges.mutate(
      { graphId: graph.id, feedback },
      {
        onSuccess: () => {
          setEditing(false);
          setFeedback("");
          toast.success(t("Sent to the Manager"), t("A new version of the plan is on its way."));
        },
      },
    );
  }

  const error = approve.error ?? requestChanges.error;
  return (
    <div className={cx("flex flex-col gap-3", className)}>
      {editing ? (
        <div className="flex flex-col gap-3">
          <Textarea
            label={t("What should change in the plan?")}
            value={feedback}
            onChange={(event) => setFeedback(event.target.value)}
            rows={4}
            maxLength={FEEDBACK_MAX}
            showCount
            autoFocus
            placeholder={t(
              "Swap two carousels for reels and keep everything inside the first two weeks.",
            )}
            hint={t("Sent to the Manager exactly as you write it.")}
            error={feedbackError}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" onClick={sendChanges} loading={requestChanges.isPending}>
              {t("Send to the Manager")}
            </Button>
            <Button
              variant="ghost"
              onClick={() => setEditing(false)}
              disabled={requestChanges.isPending}
            >
              {t("Cancel")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {canApprove ? (
            <Button variant="primary" onClick={approvePlan} loading={approve.isPending}>
              {t("Start making it")}
            </Button>
          ) : null}
          {canRequest ? (
            <Button onClick={() => setEditing(true)} disabled={approve.isPending}>
              {t("Request changes")}
            </Button>
          ) : null}
        </div>
      )}
      {canApprove ? (
        <p className="text-xs text-steel">{t("This starts the work and uses your AI credits.")}</p>
      ) : (
        <p className="text-xs text-steel">{t("Ask a manager on your team to start this.")}</p>
      )}
      {error ? <FormAlert>{errorMessage(error)}</FormAlert> : null}
    </div>
  );
}
