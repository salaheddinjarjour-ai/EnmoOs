"use client";

import { t, tPlural } from "@/i18n";
import type { AgentTaskDto, PlanMedia, PostDto } from "@enmo/shared";
import { PLATFORM_LABEL } from "@/i18n/shared";
import type { UseQueryResult } from "@tanstack/react-query";
import Link from "next/link";
import { useId } from "react";
import { commaList } from "@/components/chat/plan-model";
import { PostTypeChip } from "@/components/post/PlatformChips";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { FormAlert } from "@/components/ui/Field";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { errorMessage } from "@/lib/api";
import {
  TRACKER_STATE_LABEL,
  trackerRows,
  type TrackerState,
  type TrackerStep,
} from "./campaign-view-model";

/*
 * What the approved plan is making, one row per post: its reference and what it says, its type and
 * where it goes, and how far it has come, step by step (written, shots, assembled for a video,
 * checked, approval). Every step is read from a recorded task, file or approval round
 * (campaign-view-model trackerRows): a step that has not happened shows as not done, and a post
 * whose pictures are the test server's stand-ins says so and is never called a finished video.
 * Each row opens its post in EnmoLab.
 */

const STEP_TEXT: Readonly<Record<TrackerState, string>> = {
  done: "text-paper/90",
  working: "text-paper",
  todo: "text-steel",
  stuck: "text-red-300",
  you: "font-medium text-paper",
  limited: "text-amber-200",
};

function StepMark({ state }: { state: TrackerState }) {
  if (state === "done") {
    return (
      <svg
        aria-hidden
        viewBox="0 0 16 16"
        className="size-4 shrink-0 text-enmo"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
      >
        <path d="m3.5 8.5 3 3 6-7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <span aria-hidden className="grid size-4 shrink-0 place-items-center">
      <span
        className={cx(
          "rounded-full",
          state === "working" && "size-2 animate-agent-pulse bg-enmo",
          state === "todo" && "size-2.5 border border-steel/60",
          state === "stuck" && "size-2.5 bg-red-400",
          state === "you" && "size-2.5 bg-amber-400",
          state === "limited" && "size-2.5 border border-dashed border-amber-400",
        )}
      />
    </span>
  );
}

function Step({ step }: { step: TrackerStep }) {
  return (
    <li className={cx("flex min-w-0 items-start gap-1.5 text-xs leading-4", STEP_TEXT[step.state])}>
      <StepMark state={step.state} />
      <span className="min-w-0">
        {step.text}
        <span className="sr-only"> ({TRACKER_STATE_LABEL[step.state]})</span>
      </span>
    </li>
  );
}

export function DeliverablesTracker({
  posts,
  tasks,
  videoOutput,
}: {
  posts: UseQueryResult<PostDto[]>;
  tasks: UseQueryResult<AgentTaskDto[]>;
  /** What a post planned as video comes out as on this server, once the plan has loaded. */
  videoOutput: PlanMedia["videoOutput"] | undefined;
}) {
  const titleId = useId();
  const loaded = posts.data !== undefined && tasks.data !== undefined;
  const rows = loaded ? trackerRows(posts.data, tasks.data, videoOutput) : [];
  const failed = posts.isError ? posts : tasks.isError ? tasks : null;

  return (
    <section
      aria-labelledby={titleId}
      className="mb-6 flex flex-col rounded-2xl border border-line bg-panel card-shadow"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 pt-4 pb-3 sm:px-5">
        <h2 id={titleId} className="font-display text-base font-semibold tracking-tight text-paper">
          {t("Deliverables")}
        </h2>
        <p className="text-xs text-steel">
          {loaded
            ? tPlural(rows.length, {
                one: "{count} post · each step shows only what is recorded",
                other: "{count} posts · each step shows only what is recorded",
              })
            : t("Each step shows only what is recorded")}
        </p>
      </div>

      {failed && !loaded ? (
        <div className="flex flex-col items-start gap-3 px-4 pb-4 sm:px-5">
          <FormAlert>{errorMessage(failed.error)}</FormAlert>
          <Button size="sm" onClick={() => void failed.refetch()}>
            {t("Try again")}
          </Button>
        </div>
      ) : !loaded ? (
        <LoadingRegion label={t("Loading the deliverables")}>
          <div className="flex flex-col gap-3 px-4 pb-4 sm:px-5">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        </LoadingRegion>
      ) : rows.length === 0 ? (
        <p className="px-4 pb-4 text-sm text-steel sm:px-5">{t("No posts are on record yet.")}</p>
      ) : (
        <ol
          aria-label={t("Deliverables")}
          className="flex flex-col divide-y divide-line border-t border-line"
        >
          {rows.map((row) => (
            <li
              key={row.postId}
              aria-label={t("Deliverable {ref}", { ref: row.ref })}
              className="flex flex-col gap-2.5 px-4 py-3.5 sm:px-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                <div className="flex min-w-0 flex-1 basis-56 items-start gap-2.5">
                  <span className="mt-0.5 shrink-0 text-xs font-semibold tabular-nums text-steel">
                    {row.ref}
                  </span>
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <p
                      dir="auto"
                      className="text-sm leading-snug font-medium break-words text-paper"
                    >
                      {row.title}
                    </p>
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-steel">
                      <PostTypeChip type={row.type} />
                      <span>
                        {commaList(row.platforms.map((platform) => PLATFORM_LABEL[platform]))}
                      </span>
                      {row.standIn ? <Badge tone="warning">{t("Test stand-ins")}</Badge> : null}
                    </p>
                  </div>
                </div>
                <Link
                  href={row.href}
                  aria-label={t("Open in EnmoLab: {ref}", { ref: row.ref })}
                  className="shrink-0 rounded-md text-xs font-medium text-steel underline decoration-steel/40 underline-offset-4 transition-colors duration-200 hover:text-paper"
                >
                  {t("Open in EnmoLab")}
                </Link>
              </div>
              <ol
                aria-label={t("{ref}: steps", { ref: row.ref })}
                className="flex flex-wrap gap-x-5 gap-y-1.5 sm:ps-8"
              >
                {row.steps.map((step) => (
                  <Step key={step.id} step={step} />
                ))}
              </ol>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
