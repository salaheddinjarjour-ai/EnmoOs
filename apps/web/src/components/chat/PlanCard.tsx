"use client";

import { rich, richPlural, t, tPlural } from "@/i18n";
import type { TaskGraphDto } from "@enmo/shared";
import { formatCalendarDay } from "@/components/post/format";
import { PlatformChips, PostTypeChip } from "@/components/post/PlatformChips";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { UserText } from "@/components/ui/UserText";
import { cx } from "@/components/ui/cx";
import { FormAlert } from "@/components/ui/Field";
import { Skeleton, SkeletonText } from "@/components/ui/Skeleton";
import { formatDateTime } from "@/components/ui/time";
import { useApprovePlan, useRequestPlanChanges, useTaskGraph } from "@/hooks/useTaskGraph";
import { errorMessage } from "@/lib/api";
import { deliverables, expectedOutput, PLAN_STATUS_BADGE, postingTimeline } from "./plan-model";
import { PlanDecision, PlanEstimate } from "./plan-parts";

/*
 * The plan, for a human to approve BEFORE any generation spend (DESIGN "Plan approval"): the
 * plain-language summary, the checklist (deliverables per platform, the expected output, the
 * posting timeline and the approval it waits on; UI revision R13), every planned post, and the
 * code-computed estimate against what is left of today's token budget. Approving (MANAGER+) creates the posts and starts the Arsenal; anyone
 * who can brief may ask for a new version, with their words passed to the Manager verbatim. The
 * estimate and the decision are plan-parts': the campaign's Plan view shows the same two.
 */

export function PlanCard({ graphId, version }: { graphId: string; version: number }) {
  const graph = useTaskGraph(graphId);

  if (graph.isPending) {
    return (
      <section
        aria-label={t("Plan v{version}", { version })}
        aria-busy="true"
        className="flex flex-col gap-4 rounded-xl border border-line bg-panel px-5 py-4"
      >
        <Skeleton className="h-5 w-40" />
        <SkeletonText lines={3} />
        <Skeleton className="h-24 w-full" />
      </section>
    );
  }
  if (graph.isError) {
    return (
      <section
        aria-label={t("Plan v{version}", { version })}
        className="flex flex-col items-start gap-3"
      >
        <FormAlert>{errorMessage(graph.error)}</FormAlert>
        <Button size="sm" onClick={() => void graph.refetch()}>
          {t("Try again")}
        </Button>
      </section>
    );
  }
  return <PlanBody graph={graph.data} />;
}

function PlanBody({ graph }: { graph: TaskGraphDto }) {
  // Owned here, not by PlanDecision: approving unmounts the actions, and the mutation must still
  // hear back (its toast) after they are gone.
  const approve = useApprovePlan();
  const requestChanges = useRequestPlanChanges();
  const proposed = graph.status === "PROPOSED";
  const inactive = graph.status === "SUPERSEDED" || graph.status === "REJECTED";
  const badge = PLAN_STATUS_BADGE[graph.status];

  return (
    <section
      aria-label={t("Plan v{version}", { version: graph.version })}
      className={cx(
        "flex flex-col gap-5 rounded-xl border bg-panel px-5 py-4 transition-opacity duration-300 ease-enmo",
        graph.status === "APPROVED" ? "border-enmo/40" : "border-line",
        inactive && "opacity-60",
      )}
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex items-center gap-2.5 font-display text-lg font-medium tracking-tight text-paper">
          {t("The plan")}
          <span className="tabular-nums text-xs text-steel">
            {t("v{version}", { version: graph.version })}
          </span>
        </h3>
        <Badge tone={badge.tone}>{badge.label}</Badge>
      </header>

      {graph.changeRequest !== null ? (
        <blockquote className="border-s border-paper/20 ps-3 text-sm text-steel">
          <span className="mb-1 block text-xs font-medium">{t("You asked")}</span>
          <span dir="auto" className="whitespace-pre-wrap text-paper/80">
            {graph.changeRequest}
          </span>
        </blockquote>
      ) : null}

      <p dir="auto" className="text-[15px] leading-relaxed whitespace-pre-line text-paper/90">
        {graph.summary}
      </p>

      <details className="text-sm">
        <summary className="cursor-pointer text-xs font-medium text-steel hover:text-paper">
          {t("Timeline")}
        </summary>
        <div className="mt-3 flex flex-col gap-4">
          <PlanChecklist graph={graph} />
          {proposed ? null : <PlanEstimate graph={graph} live={false} />}
        </div>
      </details>

      {proposed ? <PlanEstimate graph={graph} live /> : null}

      <div className="flex flex-col gap-2">
        <h4 className="text-xs text-steel font-medium">
          {tPlural(graph.posts.length, {
            one: "{count} planned post",
            other: "{count} planned posts",
          })}
        </h4>
        <ol
          aria-label={t("Planned posts")}
          tabIndex={0}
          className="flex max-h-96 flex-col divide-y divide-line overflow-y-auto rounded-lg border border-line focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-enmo"
        >
          {graph.posts.map((post) => (
            <li
              key={post.ref}
              className="grid grid-cols-[2.5rem_1fr] items-start gap-x-3 gap-y-1.5 px-3 py-2.5 sm:grid-cols-[2.5rem_6.5rem_1fr_auto]"
            >
              <span className="tabular-nums text-xs text-paper">{post.ref}</span>
              <span className="flex items-center">
                <PostTypeChip type={post.type} />
              </span>
              <span className="col-span-2 text-sm leading-snug text-paper/85 sm:col-span-1">
                <UserText>{post.angle}</UserText>
              </span>
              <span className="col-span-2 flex items-center gap-2 sm:col-span-1 sm:justify-end">
                <PlatformChips platforms={post.platforms} compact />
                <span className="tabular-nums text-xs text-steel ">
                  {formatCalendarDay(post.targetDate)}
                </span>
              </span>
            </li>
          ))}
        </ol>
      </div>

      {proposed ? (
        <PlanDecision graph={graph} approve={approve} requestChanges={requestChanges} />
      ) : null}
      {graph.status === "APPROVED" && !graph.approvedBy ? (
        <p className="text-xs text-steel font-medium">
          {t("Started right away: it's a small request.")}
        </p>
      ) : null}
      {graph.status === "APPROVED" && graph.approvedBy ? (
        <p className="text-xs text-steel font-medium">
          {graph.approvedAt
            ? rich("Approved by {approvedBy} · {dateTime}", {
                approvedBy: <UserText>{graph.approvedBy.name}</UserText>,
                dateTime: formatDateTime(graph.approvedAt),
              })
            : rich("Approved by {approvedBy}", {
                approvedBy: <UserText>{graph.approvedBy.name}</UserText>,
              })}
        </p>
      ) : null}
    </section>
  );
}

function PlanChecklist({ graph }: { graph: TaskGraphDto }) {
  const delivered = deliverables(graph.posts);
  const timeline = postingTimeline(graph.posts);
  const proposed = graph.status === "PROPOSED";
  const approved = graph.status === "APPROVED" || graph.status === "COMPLETED";

  return (
    <ol
      aria-label={t("Plan checklist")}
      className="flex flex-col gap-3.5 rounded-lg border border-line bg-void/40 px-4 py-3.5"
    >
      <CheckItem state="done" title={t("Deliverables")}>
        <ul className="flex flex-col gap-0.5">
          {delivered.map((item) => (
            <li key={item.platform}>
              <span className="text-paper/90">{item.label}</span>: {item.items}
            </li>
          ))}
        </ul>
      </CheckItem>
      <CheckItem state="done" title={t("Expected output")}>
        {expectedOutput(graph.posts)}
      </CheckItem>
      <CheckItem state="done" title={t("Posting timeline")}>
        {timeline.range ? <p className="tabular-nums">{timeline.range}</p> : null}
        <ul className="mt-1 flex flex-wrap gap-1.5">
          {timeline.weeks.map((week) => (
            <li
              key={week.monday}
              className="inline-flex h-6 items-center rounded-full border border-line px-2.5 text-xs tabular-nums"
            >
              {richPlural(
                week.count,
                { one: "{week} · {count} post", other: "{week} · {count} posts" },
                { week: week.label },
              )}
            </li>
          ))}
        </ul>
      </CheckItem>
      <CheckItem
        state={approved ? "done" : proposed ? "waiting" : "inactive"}
        title={
          approved ? t("Approved") : proposed ? t("Waiting for your approval") : t("Not approved")
        }
      >
        {approved
          ? t("Production started when this plan was approved.")
          : proposed
            ? t("Nothing is made until this is started. Start it below, or ask for changes.")
            : graph.status === "REJECTED"
              ? t("This plan was set aside without being approved.")
              : t("A newer version replaced this one.")}
      </CheckItem>
    </ol>
  );
}

function CheckItem({
  state,
  title,
  children,
}: {
  state: "done" | "waiting" | "inactive";
  title: string;
  children: React.ReactNode;
}) {
  return (
    <li className="grid grid-cols-[1.25rem_1fr] gap-x-3">
      <span
        aria-hidden
        className={cx(
          "mt-0.5 flex size-5 items-center justify-center rounded-full border",
          state === "done" && "border-enmo/50 bg-enmo/15 text-enmo",
          state === "waiting" && "border-amber-400/60 text-amber-400",
          state === "inactive" && "border-line text-steel",
        )}
      >
        {state === "done" ? (
          <svg
            viewBox="0 0 16 16"
            className="size-3"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path d="m3.5 8.5 3 3 6-7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : state === "waiting" ? (
          <span className="size-1.5 rounded-full bg-current" />
        ) : null}
      </span>
      <span className="flex min-w-0 flex-col gap-1">
        <span className="text-[13px] font-medium text-paper">{title}</span>
        <span className="text-sm leading-relaxed text-steel">{children}</span>
      </span>
    </li>
  );
}
