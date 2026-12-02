"use client";

import { rich, t } from "@/i18n";
import type { TaskGraphDto } from "@enmo/shared";
import type { UseQueryResult } from "@tanstack/react-query";
import { PLAN_STATUS_BADGE } from "@/components/chat/plan-model";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { planHeadline, planStarted, planStatusLabel } from "./campaign-view-model";

/*
 * The campaign's newest plan in two lines, at the top of the chat: which version it is and where
 * it stands, and what it makes and where that goes. "Review the plan" opens the Plan view; while
 * the plan waits and the viewer may ask, "Ask for a plan change" puts the cursor in the composer,
 * which sends a change request then. The full plan card stays in the conversation below.
 */

export function PlanSummaryCard({
  version,
  graph,
  canAskChange,
  onReview,
  onAskChange,
}: {
  /** The newest plan's version, known before the plan itself has loaded. */
  version: number;
  graph: UseQueryResult<TaskGraphDto>;
  /** The plan waits for approval and the viewer may ask for another version now. */
  canAskChange: boolean;
  onReview: () => void;
  onAskChange: () => void;
}) {
  const plan = graph.data;
  return (
    <section
      aria-label={t("Plan summary")}
      className="mb-6 flex flex-col gap-3 rounded-2xl border border-line bg-panel px-4 py-4 card-shadow sm:px-5"
    >
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
        <h2 className="font-display text-base font-semibold tracking-tight text-paper">
          {rich("Plan {version}", {
            version: <span className="tabular-nums">{t("v{version}", { version })}</span>,
          })}
        </h2>
        {plan ? (
          // Green is for a plan a person approved: one that started on its own stays neutral.
          <Badge
            tone={
              planStarted(plan) && !plan.approvedBy
                ? "neutral"
                : PLAN_STATUS_BADGE[plan.status].tone
            }
          >
            {planStatusLabel(plan)}
          </Badge>
        ) : null}
      </div>
      {plan ? (
        <p className="text-sm leading-relaxed text-paper/90">
          {planHeadline(plan.posts, plan.media)}
        </p>
      ) : graph.isError ? (
        <p className="text-sm text-steel">
          {t("The plan couldn't be loaded here. Open it to try again.")}
        </p>
      ) : (
        <Skeleton className="h-4 w-64 max-w-full" />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={onReview}>
          {t("Review the plan")}
        </Button>
        {canAskChange ? (
          <Button variant="ghost" size="sm" onClick={onAskChange}>
            {t("Ask for a plan change")}
          </Button>
        ) : null}
      </div>
    </section>
  );
}
