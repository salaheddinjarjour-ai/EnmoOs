import { t } from "@/i18n";
import type { ApprovalStep } from "@enmo/shared";

/*
 * The approval chain editor's pure parts (DESIGN §E), so they are unit-tested.
 */

/**
 * A new step added after `steps`: it starts with the previous step's approvers (its roles, or
 * its named approvers when it has no roles), because a second step is most often the same people
 * signing again or a stricter pass by them; the first step of all starts with admins and
 * managers, the default chain's approvers. One approval, a placeholder name.
 */
export function nextStepDefaults(steps: readonly ApprovalStep[]): ApprovalStep {
  const previous = steps[steps.length - 1];
  const approverRoles = previous
    ? [...previous.approverRoles]
    : ["ADMIN" as const, "MANAGER" as const];
  const approverUserIds =
    previous && previous.approverRoles.length === 0 ? [...previous.approverUserIds] : [];
  return {
    name: t("Step {count}", { count: steps.length + 1 }),
    approverRoles,
    approverUserIds,
    minApprovals: 1,
  };
}
