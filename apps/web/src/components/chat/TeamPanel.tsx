"use client";

import { t } from "@/i18n";
import Link from "next/link";
import type { CampaignDto, ChatMessageDto } from "@enmo/shared";
import { AgentAvatar } from "@/components/agent/AgentAvatar";
import { cx } from "@/components/ui/cx";
import { teamHeadline, teamSteps, type StepState } from "./team-model";

/*
 * The team at work (UI revision R11): the campaign as ENMO's process, Brief → Plan → Create →
 * Approve → Publish → Learn, each step with the agents who own it (pulsing while they work) and
 * where it stands. The headline names the step that is moving or waiting on you. Everything here
 * is read from the thread's own live events, so it moves as the agents do.
 */

const STATE_LABEL: Readonly<Record<StepState, string>> = {
  done: t("done"),
  active: t("in progress"),
  you: t("waiting on you"),
  upcoming: t("not started"),
};

export function TeamPanel({
  campaign,
  messages,
  waitingApprovals,
}: {
  campaign: Pick<CampaignDto, "status" | "latestGraph">;
  messages: readonly ChatMessageDto[];
  waitingApprovals: number;
}) {
  if (campaign.status === "ARCHIVED") {
    return (
      <p className="mb-10 rounded-2xl border border-line px-5 py-3 text-sm text-steel">
        {t("This campaign is archived. Its posts and plan stay readable; nothing more is made.")}
      </p>
    );
  }
  const steps = teamSteps(campaign, messages, waitingApprovals);
  const headline = teamHeadline(steps);

  return (
    <section
      aria-labelledby="team-at-work"
      className="mb-10 flex flex-col gap-3 rounded-2xl border border-line bg-panel px-4 py-4 sm:px-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="team-at-work" className="text-xs font-medium text-steel">
          <Link href="/team" className="transition-colors hover:text-paper">
            {t("Team at work")}
          </Link>
        </h2>
        <p aria-live="polite" className="text-sm text-paper">
          {headline}
        </p>
      </div>
      <details>
        <summary className="cursor-pointer text-xs font-medium text-steel hover:text-paper">
          {t("Show the steps")}
        </summary>
        <div className="-mx-1 mt-3 overflow-x-auto px-1 pb-1">
          <ol className="grid min-w-[44rem] grid-cols-6 gap-2">
            {steps.map((step, index) => (
              <li
                key={step.id}
                aria-label={`${index + 1}. ${step.label}: ${STATE_LABEL[step.state]}. ${step.note}`}
                className={cx(
                  "flex min-w-0 flex-col gap-2 rounded-xl border px-3 py-2.5 transition-colors duration-300",
                  step.state === "active" && "border-enmo/40 bg-enmo/[0.04]",
                  step.state === "you" && "border-amber-400/50 bg-amber-400/[0.05]",
                  step.state === "done" && "border-line",
                  step.state === "upcoming" && "border-dashed border-line",
                )}
              >
                <span className="flex items-center gap-1.5 text-xs font-medium text-paper">
                  <span
                    aria-hidden
                    className={cx(
                      "size-1.5 rounded-full",
                      step.state === "active" && "animate-agent-pulse bg-enmo",
                      step.state === "you" && "bg-amber-400",
                      step.state === "done" && "bg-paper/60",
                      step.state === "upcoming" && "bg-steel/40",
                    )}
                  />
                  <span className="tabular-nums text-steel">{index + 1}</span>
                  {step.label}
                </span>
                <span aria-hidden className="flex min-h-7 items-center -space-x-1.5">
                  {step.agents.length > 0 ? (
                    step.agents.map((agent) => (
                      <AgentAvatar
                        key={agent}
                        agent={agent}
                        size="sm"
                        active={step.busy.includes(agent)}
                      />
                    ))
                  ) : (
                    <span className="inline-flex h-7 items-center rounded-full border border-line px-2.5 text-xs text-steel">
                      {t("You")}
                    </span>
                  )}
                </span>
                <span
                  aria-hidden
                  className={cx(
                    "line-clamp-3 text-xs leading-snug",
                    step.state === "upcoming" ? "text-steel/80" : "text-steel",
                  )}
                >
                  {step.note}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </details>
    </section>
  );
}
