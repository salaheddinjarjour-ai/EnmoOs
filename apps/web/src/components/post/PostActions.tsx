"use client";

import { CLIP_POST_CHANGES_NOTE, type ApprovalRequestDto, type PostDto } from "@enmo/shared";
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
      title: `${postRef} approved`,
      detail: "You can find it in My work and on the Calendar.",
    };
  const progress = stepProgress(request, viewerId);
  if (progress.signed && progress.approvals < progress.required) {
    const left = progress.required - progress.approvals;
    return {
      title: `You signed ${postRef}`,
      detail: `${progress.approvals} of ${progress.required} approvals on this step; ${left === 1 ? "one more approver is" : `${left} more approvers are`} needed before it moves on.`,
    };
  }
  return { title: `${postRef}: step approved`, detail: "The next step of the chain has it now." };
}

const PLACEHOLDER_BLOCK_NOTE =
  "Placeholder visuals: ask for another take of each shot before approving.";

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
        onError: (error) => toast.error(`Couldn't approve ${post.ref}`, errorMessage(error)),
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
            Approve
          </Button>
          {askable ? (
            <Button size={size} onClick={() => setRequesting(true)} disabled={decide.isPending}>
              Request changes
            </Button>
          ) : null}
          {blockedByPlaceholder ? (
            <span className="text-xs text-steel">{PLACEHOLDER_BLOCK_NOTE}</span>
          ) : null}
        </>
      ) : null}
      {editable ? (
        <Button variant="ghost" size={size} onClick={onEdit}>
          Edit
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
