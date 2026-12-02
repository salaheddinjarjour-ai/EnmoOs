"use client";

import { rich, t } from "@/i18n";
import type { ApprovalRequestDto } from "@enmo/shared";
import { PlatformChips, PostTypeChip } from "@/components/post/PlatformChips";
import { PostActions } from "@/components/post/PostActions";
import { PostCard } from "@/components/post/PostCard";
import { Checkbox } from "@/components/ui/Checkbox";
import { UserText } from "@/components/ui/UserText";
import { cx } from "@/components/ui/cx";
import { isolate } from "@/components/ui/Name";
import { ClientAnswerLine } from "@/components/review/ClientAnswerLine";
import { RelativeTime } from "@/components/ui/time";
import { roundLine, waitingOn } from "./approvals-model";

/*
 * One round in the queue: the post's thumbnail (PostCard "thumb", which opens the detail drawer),
 * who and what it is for, where the chain stands, and Approve / Request changes when the viewer
 * decides the current step. A round the viewer can decide may also join the batch.
 */

export function ApprovalTile({
  request,
  viewerId,
  selectable,
  selected,
  onSelectedChange,
}: {
  request: ApprovalRequestDto;
  /** The viewer, so a step they already signed says so. */
  viewerId: string | null;
  /** Offer the batch checkbox (the viewer may approve-all, and decides this step). */
  selectable: boolean;
  selected: boolean;
  onSelectedChange: (selected: boolean) => void;
}) {
  const { post, client, campaign } = request;
  const name = `${post.ref} · ${client.name}`;

  return (
    <li className="min-w-0">
      <article
        aria-label={name}
        className={cx(
          // The decision runs the whole width of the card on a phone, under the post it is about.
          "grid h-full grid-cols-[auto_minmax(0,1fr)] grid-rows-[1fr_auto] gap-x-3 gap-y-2 rounded-xl border p-2.5 transition-colors duration-200 ease-enmo",
          selected ? "border-paper/40 bg-paper/[0.035]" : "border-line bg-panel/50",
        )}
      >
        <PostCard post={post} variant="thumb" className="shrink-0 self-start sm:row-span-2" />
        <div className="flex min-w-0 flex-1 flex-col gap-2 py-1 pe-1">
          <header className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 flex-col gap-1">
              <p className="flex items-center gap-2">
                <span className="tabular-nums text-sm text-paper">{post.ref}</span>
                <PostTypeChip type={post.type} />
              </p>
              <p
                className="truncate text-xs text-steel"
                title={`${isolate(client.name)} · ${isolate(campaign.name)}`}
              >
                <span className="text-paper/85">
                  <UserText>{client.name}</UserText>
                </span>{" "}
                · <UserText>{campaign.name}</UserText>
              </p>
            </div>
            {selectable ? (
              <Checkbox
                label={<span className="sr-only">{rich("Select {name}", { name })}</span>}
                checked={selected}
                onChange={(event) => onSelectedChange(event.target.checked)}
                className="mt-0.5"
              />
            ) : null}
          </header>
          <PlatformChips platforms={post.platforms} />
          <p
            dir="auto"
            className="line-clamp-3 text-xs leading-relaxed break-words text-paper/80 text-app-start"
          >
            {post.copy?.caption ?? post.angle ?? t("No caption yet.")}
          </p>
          <p className="text-xs leading-relaxed text-steel font-medium">
            {roundLine(request)} · {waitingOn(request, viewerId)} ·{" "}
            <RelativeTime iso={request.createdAt} className="normal-case" />
          </p>
          <ClientAnswerLine review={post.clientReview} />
        </div>
        <PostActions
          post={post}
          className="col-span-2 sm:col-span-1 sm:col-start-2 max-sm:[&>button]:flex-1"
        />
      </article>
    </li>
  );
}
