"use client";

import { t } from "@/i18n";
import type { PublicReviewPost, PublicReviewVisual } from "@enmo/shared";
import { PLATFORM_LABEL } from "@/i18n/shared";
import { useState, type FormEvent } from "react";
import { PlatformChips, PostTypeChip } from "@/components/post/PlatformChips";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { FormAlert } from "@/components/ui/Field";
import { Textarea } from "@/components/ui/Textarea";
import { formatDate } from "@/components/ui/time";
import { useSubmitPublicReview } from "@/hooks/useClientReviews";
import { errorMessage } from "@/lib/api";
import { commaList } from "@/lib/comma-list";
import {
  groupPlatforms,
  hashtagText,
  needsAnswer,
  ownAnswerLine,
  REVIEWER_NAME_FIELD,
  STAGE_LABEL,
  type PlatformGroup,
} from "./review-model";

/*
 * One post on the client's page: what goes out on each platform (platforms with the same words and
 * pictures shown together), where the post stands, and the client's answer. Approving is one
 * click; asking for changes opens a box for the client's own words, which reach the team exactly
 * as typed. The answer is sent with the version the page showed, so a post that changed under the
 * page is refused and the page reloads it instead of recording an answer nobody saw.
 */

export function PostReviewCard({
  token,
  post,
  reviewerName,
}: {
  token: string;
  post: PublicReviewPost;
  /** The page's "Your name" field. */
  reviewerName: string;
}) {
  const submit = useSubmitPublicReview(token);
  const [asking, setAsking] = useState(false);
  const [changing, setChanging] = useState(false);
  const [comment, setComment] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const { answer } = post;
  const open = needsAnswer(post) || changing;
  const label = t("Post {number}", { number: post.ref.replace(/^p/, "") });

  function done() {
    setAsking(false);
    setChanging(false);
    setComment("");
    setProblem(null);
  }

  function send(decision: "APPROVED" | "CHANGES_REQUESTED") {
    const name = reviewerName.trim();
    if (!name) {
      setProblem(t("Add your name above first, so the team knows who answered."));
      document.getElementById(REVIEWER_NAME_FIELD)?.focus();
      return;
    }
    if (decision === "CHANGES_REQUESTED" && comment.trim() === "") {
      setProblem(t("Say what you would like changed."));
      return;
    }
    setProblem(null);
    submit.mutate(
      {
        postId: post.id,
        decision,
        reviewerName: name,
        version: post.version,
        ...(decision === "CHANGES_REQUESTED" ? { comment } : {}),
      },
      { onSuccess: done },
    );
  }

  function askForChanges(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    send("CHANGES_REQUESTED");
  }

  return (
    <li>
      <article
        aria-label={label}
        className="flex flex-col gap-5 rounded-2xl border border-line bg-panel p-4 sm:p-6"
      >
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-display text-xl font-medium tracking-tight text-paper">{label}</h2>
            <PostTypeChip type={post.type} />
            {post.targetDate ? (
              <span className="text-xs text-steel">
                {t("Planned for {date}", { date: formatDate(post.targetDate) })}
              </span>
            ) : null}
          </div>
          <Badge tone={post.stage === "REVIEW" ? "warning" : "muted"}>
            {STAGE_LABEL[post.stage]}
          </Badge>
        </header>

        <div className="flex flex-col gap-6">
          {groupPlatforms(post.platforms).map((group) => (
            <PlatformBlock key={group.platforms.join("+")} group={group} label={label} />
          ))}
        </div>

        <div className="flex flex-col gap-3 border-t border-line pt-4">
          {answer ? (
            <p
              className={cx(
                "text-sm",
                answer.outOfDate
                  ? "text-amber-200"
                  : answer.decision === "APPROVED"
                    ? "text-enmo"
                    : "text-paper",
              )}
            >
              {ownAnswerLine(answer)}
            </p>
          ) : null}
          {answer && !answer.outOfDate && answer.comment ? (
            <p
              dir="auto"
              className="border-s-2 border-line ps-3 text-sm leading-relaxed whitespace-pre-wrap text-paper/80"
            >
              {answer.comment}
            </p>
          ) : null}

          {open ? (
            asking ? (
              <form onSubmit={askForChanges} className="flex flex-col gap-3">
                <Textarea
                  label={t("What would you like changed?")}
                  value={comment}
                  onChange={(event) => setComment(event.target.value)}
                  rows={4}
                  maxLength={4000}
                  dir="auto"
                  autoFocus
                />
                <div className="flex flex-wrap gap-2 max-sm:[&>button]:h-12 max-sm:[&>button]:flex-1">
                  <Button type="submit" variant="primary" loading={submit.isPending}>
                    {t("Send to the team")}
                  </Button>
                  <Button variant="ghost" onClick={() => setAsking(false)}>
                    {t("Back")}
                  </Button>
                </div>
              </form>
            ) : (
              <div className="flex flex-wrap gap-2 max-sm:[&>button]:h-12 max-sm:[&>button]:flex-1">
                <Button
                  variant="primary"
                  aria-label={t("Approve {label}", { label })}
                  loading={submit.isPending}
                  onClick={() => send("APPROVED")}
                >
                  {t("Approve")}
                </Button>
                <Button
                  variant="secondary"
                  aria-label={t("Ask for changes to {label}", { label })}
                  onClick={() => setAsking(true)}
                >
                  {t("Ask for changes")}
                </Button>
                {changing ? (
                  <Button variant="ghost" onClick={() => setChanging(false)}>
                    {t("Keep my answer")}
                  </Button>
                ) : null}
              </div>
            )
          ) : (
            <div>
              <Button variant="ghost" size="sm" onClick={() => setChanging(true)}>
                {t("Change my answer")}
              </Button>
            </div>
          )}
          {problem ? <FormAlert>{problem}</FormAlert> : null}
          {submit.isError ? <FormAlert>{errorMessage(submit.error)}</FormAlert> : null}
        </div>
      </article>
    </li>
  );
}

function PlatformBlock({ group, label }: { group: PlatformGroup; label: string }) {
  const names = commaList(group.platforms.map((platform) => PLATFORM_LABEL[platform]));
  return (
    <section aria-label={t("{label} on {names}", { label, names })} className="flex flex-col gap-3">
      <PlatformChips platforms={group.platforms} />
      {group.visuals.length > 0 ? (
        <ul className="flex flex-wrap gap-3 max-sm:justify-center">
          {group.visuals.map((visual, index) => (
            <li key={visual.id} className="max-w-full">
              <Visual
                visual={visual}
                alt={t("{label} on {names}, picture {index} of {count}", {
                  label,
                  names,
                  index: index + 1,
                  count: group.visuals.length,
                })}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-steel">{t("The pictures are not ready to show yet.")}</p>
      )}
      {group.caption ? (
        <p dir="auto" className="text-[15px] leading-relaxed whitespace-pre-wrap text-paper">
          {group.caption}
        </p>
      ) : null}
      {group.hashtags.length > 0 ? (
        <p dir="auto" className="text-sm leading-relaxed break-words text-steel">
          {group.hashtags.map(hashtagText).join(" ")}
        </p>
      ) : null}
    </section>
  );
}

function Visual({ visual, alt }: { visual: PublicReviewVisual; alt: string }) {
  const frame =
    "max-h-[28rem] w-auto max-w-full rounded-lg border border-line bg-void object-contain";
  return visual.kind === "VIDEO" ? (
    <video
      src={visual.url}
      poster={visual.posterUrl ?? undefined}
      controls
      playsInline
      preload="metadata"
      aria-label={alt}
      className={frame}
    />
  ) : (
    // The files live on the storage host, not a next/image allowed host.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={visual.url} alt={alt} loading="lazy" className={frame} />
  );
}
