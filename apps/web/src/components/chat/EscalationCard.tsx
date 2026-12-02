"use client";

import { rich, t, tMessage } from "@/i18n";
import type { AgentTaskDto, ChatMessagePayload } from "@enmo/shared";
import { AGENT_LABEL } from "@/i18n/shared";
import { HealthReading } from "@/components/health/HealthReading";
import type { HealthReading as Reading } from "@/components/health/health-model";
import { Button } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";
import { UserText } from "@/components/ui/UserText";
import { useResolveTask } from "@/hooks/useCampaigns";
import { errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";

/*
 * A task the Arsenal gave up on (DESIGN §C/§D: contract retries used up, a refusal, a render the
 * provider refused or failed, weak takes after every regeneration). The issues are listed as the
 * agent saw them; a Manager or Admin can send the task round again with fresh attempts or, for the
 * Visual Director's shots, keep the best-scored take of each shot and let the post move on.
 *
 * While the step is stopped, everyone who can see the campaign also reads what the health list
 * says about that stop: what it means, whether Retry can work, and what Retry costs, in the same
 * words as Developer's Health tab. The page decides which card carries it (stoppedStepReadings:
 * the step's newest card, and only for the stop that stands); every other card adds nothing.
 */

const REASON: Readonly<Record<string, string>> = {
  INVALID_OUTPUT: t("Output kept failing its contract"),
  REFUSED: t("The model refused"),
  TRUNCATED: t("The answer kept running out of room"),
  WEAK_TAKES: t("Takes stayed weak after every regeneration"),
  RENDER_REJECTED: t("The visual provider refused the render"),
  RENDER_FAILED: t("The render failed"),
};

/** A resolved step's status, inside the line that says it is back at work. */
const STATUS_WORD: Readonly<Record<AgentTaskDto["status"], string>> = {
  PENDING: t("pending##task"),
  QUEUED: t("queued##task"),
  RUNNING: t("running##task"),
  WAITING: t("waiting##task"),
  SUCCEEDED: t("succeeded##task"),
  ESCALATED: t("escalated##task"),
  FAILED: t("failed##task"),
  BLOCKED_BUDGET: t("blocked_budget##task"),
  CANCELLED: t("cancelled##task"),
};

const OPEN = new Set<AgentTaskDto["status"]>(["ESCALATED", "FAILED"]);

export function EscalationCard({
  campaignId,
  payload,
  task,
  reading,
}: {
  campaignId: string;
  payload: ChatMessagePayload<"ESCALATION">;
  /** The escalated task as it stands now; undefined while loading. */
  task: AgentTaskDto | undefined;
  /** What the health list says about the stop this card is for; undefined adds nothing. */
  reading?: Reading;
}) {
  const toast = useToast();
  const canResolve = useCan("tasks.resolveEscalation");
  const resolve = useResolveTask(campaignId);
  const stillOpen = task ? OPEN.has(task.status) : true;
  const subject = payload.postRef ?? t("the campaign");
  // Only the Visual Director's shots have takes to choose between (POST /agent-tasks/:id/resolve).
  const hasTakes = payload.agent === "VISUAL_DIRECTOR" && payload.action === "direct";

  function retry() {
    resolve.mutate(
      { taskId: payload.taskId, action: "retry" },
      {
        onSuccess: () =>
          toast.success(
            t("{agent} is retrying {subject}", { agent: AGENT_LABEL[payload.agent], subject }),
            t("Fresh attempts, same brief."),
          ),
      },
    );
  }

  function acceptBest() {
    resolve.mutate(
      { taskId: payload.taskId, action: "accept_best" },
      {
        onSuccess: () =>
          toast.success(
            t("Kept the best takes for {subject}", { subject }),
            t("The post moves on to QA."),
          ),
      },
    );
  }

  return (
    <section
      aria-label={t("Escalation: {agent} on {subject}", {
        agent: AGENT_LABEL[payload.agent],
        subject,
      })}
      className="flex flex-col gap-3 rounded-xl border border-amber-300/30 bg-amber-300/[0.04] px-5 py-4"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-display text-base font-medium tracking-tight text-paper">
          {rich("{subject} needs you", { subject })}
        </h3>
      </header>
      <p className="text-sm text-paper/80">{REASON[payload.reason] ?? tMessage(payload.reason)}.</p>
      {payload.issues.length > 0 ? (
        <ul className="flex flex-col gap-1 rounded-md border border-line bg-void/50 px-3 py-2.5">
          {payload.issues.map((issue, index) => (
            <li key={index} className="text-xs leading-relaxed text-steel">
              <bdi className="tabular-nums text-paper/80">{issue.path || t("(root)")}</bdi> —{" "}
              <UserText>{tMessage(issue.message)}</UserText>
            </li>
          ))}
        </ul>
      ) : null}
      {reading && stillOpen ? <HealthReading reading={reading} /> : null}
      {stillOpen ? (
        canResolve ? (
          <div className="flex flex-wrap items-center gap-3">
            {hasTakes ? (
              <Button
                variant="primary"
                size="sm"
                onClick={acceptBest}
                disabled={resolve.isPending}
                loading={resolve.isPending && resolve.variables?.action === "accept_best"}
              >
                {t("Accept best take")}
              </Button>
            ) : null}
            <Button
              variant={hasTakes ? "secondary" : "primary"}
              size="sm"
              onClick={retry}
              disabled={resolve.isPending}
              loading={resolve.isPending && resolve.variables?.action === "retry"}
            >
              {t("Retry")}
            </Button>
            <span className="text-xs text-steel">
              {hasTakes
                ? t("Keep each shot's best-scored take, or run the shots again.")
                : t("Runs the task again with fresh attempts.")}
            </span>
          </div>
        ) : (
          <p className="text-xs text-steel">
            {hasTakes
              ? t("A Manager or Admin can accept the best take or retry it.")
              : t("A Manager or Admin can retry it.")}
          </p>
        )
      ) : (
        <p className="text-xs text-steel font-medium">
          {task ? t("Back in the pipeline · {status}", { status: STATUS_WORD[task.status] }) : null}
        </p>
      )}
      {resolve.isError ? <FormAlert>{errorMessage(resolve.error)}</FormAlert> : null}
    </section>
  );
}
