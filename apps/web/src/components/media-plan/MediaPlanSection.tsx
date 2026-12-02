"use client";

import { rich, t } from "@/i18n";
import {
  MEDIA_PLAN_LIMITS,
  type CampaignDto,
  type CreateMediaPlanRequest,
  type MediaPlanDto,
} from "@enmo/shared";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { useMediaPlans, useRequestMediaPlan } from "@/hooks/useMediaPlans";
import { errorMessage } from "@/lib/api";
import {
  budgetProblem,
  budgetText,
  canPlanMedia,
  CURRENCY_CHOICES,
  draftIsStale,
  nextRequestDefaults,
  parseBudget,
  planView,
} from "./media-plan-model";
import { MediaPlanCard } from "./MediaPlanCard";
import { useNow } from "./useNow";

/*
 * The Media Buyer's advisory media plan for a campaign (Phase 2, unit H). Rendered by ThreadExtras
 * in every campaign thread; it has nothing to show until the campaign has a client and its plan is
 * approved. Anyone on the team can ask for a plan; a manager approves it. It is advice only: the
 * screen says so, and a person applies the approved plan by hand in the ad accounts.
 */

interface FormStart {
  budget: string;
  currency: string;
  request: string;
}

function AskForPlan({
  campaignId,
  start,
  hasPlans,
  drafting,
}: {
  campaignId: string;
  start: FormStart;
  hasPlans: boolean;
  drafting: boolean;
}) {
  const ask = useRequestMediaPlan();
  const [budget, setBudget] = useState(start.budget);
  const [currency, setCurrency] = useState(start.currency);
  const [request, setRequest] = useState(start.request);
  const minor = parseBudget(budget);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (minor === null) return;
    ask.mutate(
      {
        campaignId,
        totalBudgetMinor: minor,
        currency: currency as CreateMediaPlanRequest["currency"],
        ...(request.trim() ? { request: request.trim() } : {}),
      },
      { onSuccess: () => setRequest("") },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" aria-label={t("Ask for a media plan")}>
      <h3 className="text-xs font-medium tracking-wide text-steel">
        {hasPlans ? t("Ask for another version") : t("Ask for a media plan")}
      </h3>
      <div className="flex flex-wrap items-start gap-3">
        <Input
          label={t("Budget")}
          inputMode="decimal"
          value={budget}
          onChange={(event) => setBudget(event.target.value)}
          placeholder="5000"
          error={budgetProblem(budget)}
          hint={t("The plan's amounts add up to exactly this.")}
          className="w-44"
        />
        <Select
          label={t("Currency")}
          options={CURRENCY_CHOICES.map((code) => ({ value: code, label: code }))}
          value={currency}
          onChange={(event) => setCurrency(event.target.value)}
          className="w-28"
        />
      </div>
      <Textarea
        label={t("What should it take into account?")}
        hint={t("Markets, the goal, limits such as a cap on one platform. Optional.")}
        value={request}
        onChange={(event) => setRequest(event.target.value)}
        maxLength={MEDIA_PLAN_LIMITS.requestMax}
        showCount
        rows={3}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          variant="primary"
          loading={ask.isPending}
          disabled={minor === null || drafting}
        >
          {hasPlans ? t("Ask for a new version") : t("Ask for a media plan")}
        </Button>
        {drafting ? (
          <span className="text-sm text-steel">
            {t("A version is being drafted. Wait for it.")}
          </span>
        ) : null}
      </div>
      {ask.isError ? <FormAlert>{errorMessage(ask.error)}</FormAlert> : null}
    </form>
  );
}

export function MediaPlanSection({ campaign }: { campaign: CampaignDto }) {
  const allowed = canPlanMedia(campaign);
  const plans = useMediaPlans({ campaignId: campaign.id }, { enabled: allowed });
  const now = useNow(allowed);
  // "Ask again" on a failed version puts its request back in the form to change and send.
  const [again, setAgain] = useState<{ nonce: number; plan: MediaPlanDto } | null>(null);
  if (!allowed) return null;

  const list = plans.data ?? [];
  const view = planView(list);
  const { latest } = view;
  const drafting = latest?.status === "DRAFTING" && !draftIsStale(latest, now);
  const defaults = nextRequestDefaults(list);
  const start: FormStart = again
    ? {
        budget: budgetText(again.plan.totalBudgetMinor),
        currency: again.plan.currency,
        request: again.plan.request.slice(0, MEDIA_PLAN_LIMITS.requestMax),
      }
    : { ...defaults, request: "" };
  const earlier = view.earlier.filter((plan) => plan.id !== view.inForce?.id);

  return (
    <section
      aria-label={t("Media plan")}
      className="flex flex-col gap-4 rounded-2xl border border-line bg-panel/50 p-5"
    >
      <div className="flex flex-col gap-1">
        <h2 className="font-display text-lg font-medium tracking-tight text-paper">
          {t("Media plan")}
        </h2>
        <p className="text-sm leading-relaxed text-steel">
          {t(
            "The Media Buyer drafts how to spend a paid budget on this campaign: the split by platform, audiences, which posts to put money behind and what to test. It is advice only. ENMO OS never connects to an ad account or spends anything: once a manager approves a plan, a person sets it up by hand in each ad account. Whoever asks for a plan can't approve it; someone else does.",
          )}
        </p>
      </div>

      <AskForPlan
        key={`${again?.nonce ?? 0}-${plans.isSuccess ? "loaded" : "loading"}`}
        campaignId={campaign.id}
        start={start}
        hasPlans={list.length > 0}
        drafting={drafting}
      />

      {plans.isError ? <FormAlert>{errorMessage(plans.error)}</FormAlert> : null}

      {latest ? (
        <MediaPlanCard
          plan={latest}
          defaultOpen
          onAskAgain={() =>
            setAgain((current) => ({ nonce: (current?.nonce ?? 0) + 1, plan: latest }))
          }
        />
      ) : null}

      {view.inForce ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-medium tracking-wide text-steel">
            {t("The approved plan in force")}
          </h3>
          <MediaPlanCard plan={view.inForce} defaultOpen={false} />
        </div>
      ) : null}

      {earlier.length > 0 ? (
        <details className="flex flex-col gap-3">
          <summary className="cursor-pointer text-sm text-steel">
            {rich("Earlier versions ({count})", { count: earlier.length })}
          </summary>
          <div className="mt-3 flex flex-col gap-3">
            {earlier.map((plan) => (
              <MediaPlanCard key={plan.id} plan={plan} defaultOpen={false} />
            ))}
          </div>
        </details>
      ) : null}
    </section>
  );
}
