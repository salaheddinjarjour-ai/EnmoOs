"use client";

import { rich, t } from "@/i18n";
import type { ClientReviewDto, ClientReviewListQuery, FeedbackTarget } from "@enmo/shared";
import Link from "next/link";
import { useState } from "react";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { Name } from "@/components/ui/Name";
import { Select } from "@/components/ui/Select";
import { RelativeTime } from "@/components/ui/time";
import { useToast } from "@/components/ui/Toast";
import { useClientReviews, useHandleClientReview } from "@/hooks/useClientReviews";
import { errorMessage } from "@/lib/api";
import { handledNotice, WAITING_ANSWER_HELP } from "./review-model";

/*
 * What clients answered through their review links (Phase 2, unit A): the newest answer about each
 * post, newest first. A request for changes waits for a teammate, who sends it on as a normal
 * "Request changes" (the client's words become the feedback, and the approval chain's rules apply
 * to whoever does it) or sets it aside.
 */

const TARGET_OPTIONS: ReadonlyArray<{ value: FeedbackTarget; label: string }> = [
  { value: "BOTH", label: t("Copy and visuals") },
  { value: "COPY", label: t("Copy only") },
  { value: "VISUAL", label: t("Visuals only") },
];

function verdict(review: ClientReviewDto): { tone: BadgeTone; text: string } {
  if (review.decision === "APPROVED") {
    return review.outOfDate
      ? { tone: "muted", text: t("Approved an earlier version") }
      : { tone: "positive", text: t("Approved") };
  }
  return review.outOfDate
    ? { tone: "muted", text: t("Asked for changes to an earlier version") }
    : { tone: "warning", text: t("Asked for changes") };
}

export function ClientAnswers({
  query,
  emptyText = t("No answers from the client yet."),
  showCampaign = false,
}: {
  query: Partial<ClientReviewListQuery>;
  emptyText?: string;
  /** Name the campaign on each row (for a list that spans several). */
  showCampaign?: boolean;
}) {
  const reviews = useClientReviews(query);
  const handle = useHandleClientReview();
  const toast = useToast();
  const items = (reviews.data ?? []).filter((review) => review.latest);
  const anyWaiting = items.some(
    (review) => review.decision === "CHANGES_REQUESTED" && !review.handledAt,
  );

  if (reviews.isError) return <FormAlert>{errorMessage(reviews.error)}</FormAlert>;
  if (!reviews.data) return null;
  if (items.length === 0) return <p className="text-sm text-steel">{emptyText}</p>;
  return (
    <div className="flex flex-col gap-3">
      {anyWaiting ? <p className="text-sm text-steel">{WAITING_ANSWER_HELP}</p> : null}
      <ul
        aria-label={t("Client answers")}
        className="divide-y divide-line rounded-xl border border-line"
      >
        {items.map((review) => (
          <AnswerRow
            key={review.id}
            review={review}
            showCampaign={showCampaign}
            busy={handle.isPending && handle.variables?.id === review.id}
            onHandle={(action, target) =>
              handle.mutate(
                { id: review.id, action, target },
                { onSuccess: () => toast.success(handledNotice(action, review.post.ref)) },
              )
            }
          />
        ))}
      </ul>
      {handle.isError ? <FormAlert>{errorMessage(handle.error)}</FormAlert> : null}
    </div>
  );
}

function AnswerRow({
  review,
  showCampaign,
  busy,
  onHandle,
}: {
  review: ClientReviewDto;
  showCampaign: boolean;
  busy: boolean;
  onHandle: (action: "SET_ASIDE" | "REQUEST_CHANGES", target: FeedbackTarget) => void;
}) {
  const [target, setTarget] = useState<FeedbackTarget>("BOTH");
  const { tone, text } = verdict(review);
  const waiting = review.decision === "CHANGES_REQUESTED" && !review.handledAt;
  return (
    <li className="flex flex-col gap-2.5 px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="text-sm text-paper">
          {review.post.ref} · <Name>{review.reviewerName || t("The client")}</Name>
        </span>
        <Badge tone={tone}>{text}</Badge>
        <span className="text-xs text-steel">
          <RelativeTime iso={review.createdAt} />
          {showCampaign ? ` · ${review.campaign.name}` : ""}
        </span>
      </div>
      {review.comment ? (
        <p dir="auto" className="text-sm leading-relaxed whitespace-pre-wrap text-paper/85">
          {review.comment}
        </p>
      ) : null}
      {waiting ? (
        <div className="flex flex-wrap items-end gap-2">
          <Select
            label={t("What to change")}
            labelHidden
            options={TARGET_OPTIONS}
            value={target}
            onChange={(event) => setTarget(event.target.value as FeedbackTarget)}
            className="w-44"
          />
          <Button
            variant="primary"
            size="sm"
            loading={busy}
            onClick={() => onHandle("REQUEST_CHANGES", target)}
          >
            {t("Request changes")}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => onHandle("SET_ASIDE", target)}
          >
            {t("Set aside")}
          </Button>
          <Link
            href={`/brief/${encodeURIComponent(review.campaign.id)}`}
            className="inline-flex min-h-9 items-center text-xs text-steel hover:text-paper"
          >
            {t("Open the thread")}
          </Link>
        </div>
      ) : review.handledAt ? (
        <p className="text-xs text-steel">
          {review.handledBy
            ? rich("Dealt with by {name} {time}", {
                name: <Name>{review.handledBy.name}</Name>,
                time: <RelativeTime iso={review.handledAt} />,
              })
            : rich("Dealt with {time}", { time: <RelativeTime iso={review.handledAt} /> })}
        </p>
      ) : null}
    </li>
  );
}
