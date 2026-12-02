"use client";

import { rich, richPlural, t } from "@/i18n";
import type { ApprovalRequestDto } from "@enmo/shared";
import { useId } from "react";
import { approvedTitle, movedNote, skippedNote } from "@/components/approvals/approvals-model";
import { Button } from "@/components/ui/Button";
import { Name } from "@/components/ui/Name";
import { useToast } from "@/components/ui/Toast";
import { useApproveAll } from "@/hooks/useApprovals";
import { errorMessage } from "@/lib/api";
import { useCan, useSession } from "@/lib/auth";

/*
 * The one shortcut past per-post review (MASTER_PLAN §01): a logged one-click "approve all" of the
 * current step of every post waiting on the viewer. The click is the decision, so there is no
 * confirmation dialog; the bar says up front that it is logged. It never skips a chain step; the
 * API writes one approval.approve_all audit row and marks each decision as made through it.
 * MANAGER+ only.
 */

export function ApproveAllBar({ requests }: { requests: readonly ApprovalRequestDto[] }) {
  const toast = useToast();
  const { user } = useSession();
  const canApproveAll = useCan("approvals.approveAll");
  const approveAll = useApproveAll();
  const noteId = useId();

  const eligible = requests.filter((request) => request.status === "PENDING" && request.canDecide);
  if (!canApproveAll || (eligible.length === 0 && !approveAll.isPending)) return null;
  const count = eligible.length;

  function approve() {
    approveAll.mutate(
      eligible.map((request) => request.id),
      {
        onSuccess: (result) => {
          const notes = [movedNote(result.pendingCount), skippedNote(result.skippedCount)];
          toast.success(
            approvedTitle(result.approvedCount),
            <>
              {rich("Logged to the audit trail as one approve-all by {user}.", {
                user: <Name>{user.name}</Name>,
              })}
              {notes.filter(Boolean).map((note) => ` ${note}`)}
            </>,
          );
        },
        onError: (error) => toast.error(t("Approve all failed"), errorMessage(error)),
      },
    );
  }

  return (
    <div
      role="region"
      aria-label={t("Approve all")}
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel/95 px-4 py-3 shadow-[0_24px_60px_-30px_rgb(0_0_0/0.9)] backdrop-blur"
    >
      <p id={noteId} className="text-sm text-paper/90">
        {richPlural(
          count,
          {
            one: "{count} post is waiting for your approval.<span>One click approves them all.</span>",
            other:
              "{count} posts are waiting for your approval.<span>One click approves them all.</span>",
          },
          {
            count: <span className="tabular-nums text-paper">{count}</span>,
            span: (text) => <span className="ms-2 text-xs text-steel">{text}</span>,
          },
        )}
      </p>
      <Button
        variant="primary"
        size="sm"
        onClick={approve}
        loading={approveAll.isPending}
        disabled={count === 0}
        aria-describedby={noteId}
      >
        {rich("Approve all {count}", { count })}
      </Button>
    </div>
  );
}
