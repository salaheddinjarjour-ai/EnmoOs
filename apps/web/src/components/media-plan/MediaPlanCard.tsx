"use client";

import { rich, t, tMessage } from "@/i18n";
import { formatMinor, type MediaPlanDto } from "@enmo/shared";
import { mediaPlanApprovalBlock } from "@/i18n/shared";
import { useState, type FormEvent } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { Name } from "@/components/ui/Name";
import { Textarea } from "@/components/ui/Textarea";
import { UserText } from "@/components/ui/UserText";
import { formatDateTime } from "@/components/ui/time";
import { useApproveMediaPlan, useReviseMediaPlan } from "@/hooks/useMediaPlans";
import { errorMessage } from "@/lib/api";
import { useCan, useMe } from "@/lib/auth";
import { csvDownload, draftIsStale, statusLabel, statusTone } from "./media-plan-model";
import { PlanBody } from "./PlanBody";
import { useNow } from "./useNow";

/*
 * One version of a campaign's media plan (Phase 2, unit H): its state, the plan, and what a
 * manager can do with it. A plan waiting for approval is approved by someone other than whoever
 * asked for it (the API enforces the same rule), or sent back with feedback, which drafts the next
 * version. Export gives the plan as a CSV file. Nothing here reaches an ad account.
 */

function downloadCsv(plan: MediaPlanDto) {
  const file = csvDownload(plan);
  if (!file) return;
  const url = URL.createObjectURL(new Blob([file.content], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function Decision({ plan }: { plan: MediaPlanDto }) {
  const canApprove = useCan("mediaPlans.approve");
  const me = useMe();
  const approve = useApproveMediaPlan();
  const revise = useReviseMediaPlan();
  const [sendingBack, setSendingBack] = useState(false);
  const [feedback, setFeedback] = useState("");

  if (!canApprove) {
    return <p className="text-sm text-steel">{t("A manager or admin approves media plans.")}</p>;
  }
  const blocked = mediaPlanApprovalBlock(plan, me.data?.user.id ?? "");

  function sendBack(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    revise.mutate(
      { id: plan.id, feedback },
      {
        onSuccess: () => {
          setFeedback("");
          setSendingBack(false);
        },
      },
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          loading={approve.isPending}
          disabled={blocked !== null}
          onClick={() => approve.mutate(plan.id)}
        >
          {t("Approve this plan")}
        </Button>
        <Button variant="secondary" onClick={() => setSendingBack((open) => !open)}>
          {t("Ask for changes")}
        </Button>
      </div>
      {blocked ? <p className="text-sm text-steel">{blocked}</p> : null}
      {approve.isError ? <FormAlert>{errorMessage(approve.error)}</FormAlert> : null}
      {sendingBack ? (
        <form onSubmit={sendBack} className="flex flex-col gap-3">
          <Textarea
            label={t("What should change?")}
            hint={t(
              "The Media Buyer drafts the next version from this, and this version is replaced.",
            )}
            value={feedback}
            onChange={(event) => setFeedback(event.target.value)}
            maxLength={1500}
            showCount
            rows={3}
          />
          <div>
            <Button
              type="submit"
              variant="secondary"
              loading={revise.isPending}
              disabled={!feedback.trim()}
            >
              {t("Send feedback")}
            </Button>
          </div>
          {revise.isError ? <FormAlert>{errorMessage(revise.error)}</FormAlert> : null}
        </form>
      ) : null}
    </div>
  );
}

export function MediaPlanCard({
  plan,
  defaultOpen,
  onAskAgain,
}: {
  plan: MediaPlanDto;
  defaultOpen: boolean;
  /** Offered on a failed version: ask again with the same budget. */
  onAskAgain?: () => void;
}) {
  const now = useNow(plan.status === "DRAFTING");
  const stale = draftIsStale(plan, now);
  const written = plan.plan !== null;

  return (
    <article
      aria-label={t("Version {version}", { version: plan.version })}
      className="flex flex-col gap-4 rounded-xl border border-line bg-void/40 p-4"
    >
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h3 className="font-display text-base font-medium text-paper">
          {t("Version {version}", { version: plan.version })}
        </h3>
        <Badge tone={statusTone(plan)} dot>
          {statusLabel(plan)}
        </Badge>
        <span className="text-sm text-steel">
          {plan.requestedBy
            ? rich("{money}, asked for by {name}, {time}", {
                money: formatMinor(plan.totalBudgetMinor, plan.currency),
                name: <Name>{plan.requestedBy.name}</Name>,
                time: formatDateTime(plan.createdAt),
              })
            : t("{money}, {time}", {
                money: formatMinor(plan.totalBudgetMinor, plan.currency),
                time: formatDateTime(plan.createdAt),
              })}
        </span>
        {written ? (
          <Button size="sm" variant="ghost" className="ms-auto" onClick={() => downloadCsv(plan)}>
            {t("Export CSV")}
          </Button>
        ) : null}
      </header>

      {plan.status === "DRAFTING" ? (
        <p role="status" className="text-sm leading-relaxed text-steel">
          {stale
            ? t(
                "This is taking longer than it should. Ask for a new version if it does not appear.",
              )
            : t("The Media Buyer is drafting this version. It appears here when it is ready.")}
        </p>
      ) : null}

      {plan.status === "FAILED" ? (
        <div className="flex flex-col gap-3">
          <FormAlert>
            {plan.error ? tMessage(plan.error) : t("This plan could not be drafted.")}
          </FormAlert>
          {onAskAgain ? (
            <div>
              <Button variant="secondary" size="sm" onClick={onAskAgain}>
                {t("Ask again")}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {written ? (
        <>
          <p className="text-sm leading-relaxed text-paper/90">
            <UserText>{plan.summary}</UserText>
          </p>
          {plan.status === "APPROVED" ? (
            <p className="text-sm leading-relaxed text-steel">
              {plan.approvedAt
                ? t(
                    "Approved by {name}, {time}. A person now applies it by hand in the ad accounts.",
                    {
                      name: plan.approvedBy?.name ?? t("a manager"),
                      time: formatDateTime(plan.approvedAt),
                    },
                  )
                : t("Approved by {name}. A person now applies it by hand in the ad accounts.", {
                    name: plan.approvedBy?.name ?? t("a manager"),
                  })}
            </p>
          ) : null}
          {plan.status === "SUPERSEDED" ? (
            <p className="text-sm text-steel">{t("A newer version replaced this one.")}</p>
          ) : null}
          {plan.request.trim() ? (
            <details className="text-sm text-steel">
              <summary className="cursor-pointer">{t("What was asked for")}</summary>
              <p dir="auto" className="mt-2 whitespace-pre-line leading-relaxed text-paper/80">
                {plan.request}
              </p>
            </details>
          ) : null}
          <details open={defaultOpen}>
            <summary className="cursor-pointer text-sm font-medium text-paper">
              {t("The plan")}
            </summary>
            <div className="mt-4">
              <PlanBody plan={plan} />
            </div>
          </details>
          {plan.status === "PROPOSED" ? <Decision plan={plan} /> : null}
        </>
      ) : null}
    </article>
  );
}
