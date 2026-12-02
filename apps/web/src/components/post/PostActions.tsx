"use client";

import { t, tPlural } from "@/i18n";
import type { ApprovalRequestDto, PostDto } from "@enmo/shared";
import { CLIP_POST_CHANGES_NOTE } from "@/i18n/shared";
import { useState } from "react";
import { stepProgress } from "@/components/approvals/approvals-model";
import { agentsCanRevise } from "@/components/clips/clip-post-model";
import { Button, type ButtonSize } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { useToast } from "@/components/ui/Toast";
import { useDecide } from "@/hooks/useApprovals";
import { errorMessage } from "@/lib/api";
import { useCan, useSession } from "@/lib/auth";
import { useRuntimeCapabilities } from "@/lib/capabilities";
import { RequestChangesDialog } from "./RequestChangesDialog";

/*
 * Approve / Request Changes / Edit for one post, shared by the card and the detail drawer. The
 * decision buttons show only when the viewer may decide the round's current step (the API's
 * `canDecide`); Approve is optimistic, so the green border lands with the click.
 */

/**
 * The API's own answer (PostDto.editable): the copy waits on a human or is approved and unpublished,
 * no agent still owes the post work, and its campaign isn't archived.
 */
export function canEditPost(post: PostDto): boolean {
  return post.editable && post.copy !== null;
}

export function isDecidable(post: PostDto): boolean {
  return post.currentApproval?.status === "PENDING" && post.currentApproval.canDecide;
}

/**
 * The toast after the viewer's Approve, from the round as the API returns it: the post approved
 * outright; the viewer's signature on a step that needs more ("1 of 2"); or their step done and
 * the next one holding the round.
 */
export function approvedNotice(
  request: ApprovalRequestDto,
  postRef: string,
  viewerId: string,
): { title: string; detail?: string } {
  if (request.status === "APPROVED")
    return {
      title: t("{postRef} approved", { postRef }),
      detail: t("You can find it in EnmoLab and on the Calendar."),
    };
  const progress = stepProgress(request, viewerId);
  if (progress.signed && progress.approvals < progress.required) {
    const left = progress.required - progress.approvals;
    return {
      title: t("You signed {postRef}", { postRef }),
      detail: tPlural(
        left,
        {
          one: "{approvals} of {required} approvals on this step; one more approver is needed before it moves on.",
          other:
            "{approvals} of {required} approvals on this step; {count} more approvers are needed before it moves on.",
        },
        { approvals: progress.approvals, required: progress.required },
      ),
    };
  }
  return {
    title: t("{postRef}: step approved", { postRef }),
    detail: t("The next step of the chain has it now."),
  };
}

const PLACEHOLDER_BLOCK_NOTE = t(
  "Placeholder visuals: ask for another take of each shot before approving.",
);

export function PostActions({
  post,
  onEdit,
  size = "sm",
  className,
}: {
  post: PostDto;
  /** Shown when set and the viewer may edit this post's copy now. */
  onEdit?: () => void;
  size?: ButtonSize;
  className?: string;
}) {
  const runtime = useRuntimeCapabilities();
  const blockedByPlaceholder =
    post.placeholderVisuals && (runtime.data?.visual.provider ?? "mock") !== "mock";
  const toast = useToast();
  const { user } = useSession();
  const decide = useDecide();
  const mayEdit = useCan("posts.editCopy");
  const [requesting, setRequesting] = useState(false);
  const approval = post.currentApproval;
  const decidable = isDecidable(post);
  const editable = Boolean(onEdit) && mayEdit && canEditPost(post);
  // A post made from a clip has no agents to send changes to: its caption is edited by hand.
  const askable = agentsCanRevise(post);

  function approve() {
    if (!approval) return;
    decide.mutate(
      { requestId: approval.id, postId: post.id, decision: "APPROVE" },
      {
        onSuccess: (request) => {
          const notice = approvedNotice(request, post.ref, user.id);
          toast.success(notice.title, notice.detail);
        },
        onError: (error) =>
          toast.error(t("Couldn't approve {ref}", { ref: post.ref }), errorMessage(error)),
      },
    );
  }

  // The dialog outlives the buttons: once changes are requested the round closes and the buttons go,
  // but the dialog still has to hear back from its request.
  if (!decidable && !editable && !requesting) return null;

  return (
    <div className={cx("flex flex-wrap items-center gap-2 empty:hidden", className)}>
      {decidable ? (
        <>
          <Button
            variant="primary"
            size={size}
            onClick={approve}
            loading={decide.isPending}
            disabled={blockedByPlaceholder}
            title={blockedByPlaceholder ? PLACEHOLDER_BLOCK_NOTE : undefined}
          >
            {t("Approve")}
          </Button>
          {askable ? (
            <Button size={size} onClick={() => setRequesting(true)} disabled={decide.isPending}>
              {t("Request changes")}
            </Button>
          ) : null}
          {blockedByPlaceholder ? (
            <span className="text-xs text-steel">{PLACEHOLDER_BLOCK_NOTE}</span>
          ) : null}
        </>
      ) : null}
      {editable ? (
        <Button variant="ghost" size={size} onClick={onEdit}>
          {t("Edit")}
        </Button>
      ) : null}
      {decidable && !askable ? (
        <p className="basis-full text-xs leading-relaxed text-steel">{CLIP_POST_CHANGES_NOTE}</p>
      ) : null}
      {requesting ? (
        <RequestChangesDialog post={post} open onClose={() => setRequesting(false)} />
      ) : null}
    </div>
  );
}
