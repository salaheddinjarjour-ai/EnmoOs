"use client";

import { type ClientDto, type Confidence, type LearningDto } from "@enmo/shared";
import Link from "next/link";
import { useState } from "react";
import { PlatformChips, PostTypeChip } from "@/components/post/PlatformChips";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { FormAlert } from "@/components/ui/Field";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { formatDate, formatDateTime } from "@/components/ui/time";
import { useAnalyzeClient, useLearnings } from "@/hooks/useDashboard";
import { errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";
import { formatWeek } from "./growth-model";
import {
  analysisNotice,
  arrivedSince,
  conditionLabel,
  formatLift,
  learningStanding,
  liftCheck,
} from "./learning-model";

/*
 * The weekly learnings feed (MASTER_PLAN §03, DESIGN §F "Weekly Analyst", "Applied learnings"),
 * newest first: each takeaway with its recommendation, the lift the Analyst claimed beside the one
 * the scores show, its confidence and scope, and whether a Strategist has applied it (and in which
 * campaign), or, for what no strategy sets (post type, time of day, captions), that it is the
 * team's to weigh. A new report arrives over the stream (learning.created refetches the feed) and its
 * learnings land on top, marked new. MANAGER+ can run the Analyst now for one client.
 */

const CONFIDENCE_TONE: Readonly<Record<Confidence, BadgeTone>> = {
  HIGH: "neutral",
  MEDIUM: "muted",
  LOW: "warning",
};

export function LearningsFeed({
  client,
  clientNames,
}: {
  /** One client's feed (with Run analysis now), or every active client's without. */
  client?: Pick<ClientDto, "id" | "name">;
  /** Names each learning's client on the all-clients feed. */
  clientNames?: ReadonlyMap<string, string>;
}) {
  const learnings = useLearnings(client ? { clientId: client.id } : {});
  const canRun = useCan("analyst.run");
  const items = learnings.data?.pages.flatMap((page) => page.items) ?? [];

  // What was already there on first load; anything newer is marked as it lands on top.
  const [seen, setSeen] = useState<ReadonlySet<string> | null>(null);
  if (seen === null && learnings.isSuccess && !learnings.isPlaceholderData) {
    setSeen(new Set(items.map((learning) => learning.id)));
  }
  const arrived = arrivedSince(seen, items);

  return (
    <section
      aria-label="Learnings"
      className="flex min-w-0 flex-col gap-4 rounded-xl border border-line bg-panel/60 p-5"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex items-baseline gap-2.5 font-mono text-[10px] tracking-[0.16em] text-steel uppercase">
          Learnings
          {learnings.isSuccess ? (
            <span className="text-[11px] tracking-normal tabular-nums">
              {items.length}
              {learnings.hasNextPage ? "+" : ""}
            </span>
          ) : null}
        </h3>
        {client && canRun ? <RunAnalysisButton client={client} /> : null}
      </header>

      {learnings.isPending ? (
        <LoadingRegion label="Loading learnings">
          <div className="flex flex-col gap-3">
            <Skeleton className="h-24 w-full rounded-lg" />
            <Skeleton className="h-24 w-full rounded-lg" />
          </div>
        </LoadingRegion>
      ) : learnings.isError ? (
        <div className="flex flex-col items-start gap-3">
          <FormAlert>{errorMessage(learnings.error)}</FormAlert>
          <Button size="sm" onClick={() => void learnings.refetch()}>
            Try again
          </Button>
        </div>
      ) : items.length === 0 ? (
        <p className="text-sm leading-relaxed text-steel">
          No learnings yet. Every Monday the Analyst reads the week&apos;s scored posts and writes
          down what worked; the Strategist picks it up in the next brief.
        </p>
      ) : (
        <>
          <ol
            aria-label="Learnings, newest first"
            className={cx(
              "flex flex-col gap-3 transition-opacity duration-200",
              learnings.isPlaceholderData && "opacity-60",
            )}
          >
            {items.map((learning) => (
              <li key={learning.id} className={arrived.has(learning.id) ? "animate-fade-in" : ""}>
                <LearningItem
                  learning={learning}
                  isNew={arrived.has(learning.id)}
                  clientName={client ? undefined : clientNames?.get(learning.clientId)}
                />
              </li>
            ))}
          </ol>
          {learnings.hasNextPage ? (
            <Button
              size="sm"
              variant="ghost"
              className="self-start"
              loading={learnings.isFetchingNextPage}
              onClick={() => void learnings.fetchNextPage()}
            >
              Show older learnings
            </Button>
          ) : null}
        </>
      )}
    </section>
  );
}

function LearningItem({
  learning,
  isNew,
  clientName,
}: {
  learning: LearningDto;
  isNew: boolean;
  clientName?: string;
}) {
  const check = liftCheck(learning);
  const evidence = learning.evidencePostIds.length;
  return (
    <article
      aria-label={`Learning: ${learning.takeaway}`}
      className="flex flex-col gap-3 rounded-lg border border-line bg-void/40 p-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-[10px] tracking-[0.12em] text-steel uppercase">
          {conditionLabel(learning)}
        </span>
        <span aria-hidden className="text-steel/40">
          ·
        </span>
        <span className="font-mono text-[10px] tracking-[0.12em] text-steel uppercase">
          {learning.weekOf ? `Week of ${formatWeek(learning.weekOf)}` : "No report"}
        </span>
        {clientName ? (
          <>
            <span aria-hidden className="text-steel/40">
              ·
            </span>
            <span className="text-xs text-steel">{clientName}</span>
          </>
        ) : null}
        <span className="ml-auto flex items-center gap-1.5">
          {isNew ? <Badge tone="neutral">New</Badge> : null}
          <Badge tone={CONFIDENCE_TONE[learning.confidence]} title="The Analyst's confidence">
            {learning.confidence.toLowerCase()} confidence
          </Badge>
        </span>
      </div>

      <div className="flex flex-col gap-1">
        <p className="text-[15px] leading-snug text-paper">{learning.takeaway}</p>
        <p className="text-sm leading-relaxed text-steel">{learning.recommendation}</p>
      </div>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-[auto_auto_1fr]">
        <div className="flex flex-col gap-0.5">
          <dt className="font-mono text-[10px] tracking-[0.12em] text-steel uppercase">Claimed</dt>
          <dd className="font-mono text-sm text-paper/80 tabular-nums">
            {formatLift(learning.claimedLift)}
          </dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="font-mono text-[10px] tracking-[0.12em] text-steel uppercase">Measured</dt>
          <dd className="font-mono text-sm text-paper tabular-nums">
            {formatLift(learning.computedLift)}
          </dd>
        </div>
        <div className="col-span-2 flex flex-col gap-0.5 sm:col-span-1">
          <dt className="font-mono text-[10px] tracking-[0.12em] text-steel uppercase">Evidence</dt>
          <dd className="text-xs text-steel">
            {evidence} {evidence === 1 ? "post" : "posts"}
            {check === "matches" ? null : (
              <span className="text-amber-200">
                {" "}
                · the scores show {check === "overstated" ? "less" : "more"} than the Analyst
                claimed
              </span>
            )}
          </dd>
        </div>
      </dl>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <PlatformChips platforms={learning.appliesTo.platforms} compact />
          {learning.appliesTo.postTypes.map((type) => (
            <PostTypeChip key={type} type={type} />
          ))}
        </div>
        <AppliedState learning={learning} />
      </div>
    </article>
  );
}

function AppliedState({ learning }: { learning: LearningDto }) {
  const standing = learningStanding(learning);
  if (standing.kind === "team") {
    return (
      <span className="flex items-center gap-2 text-xs text-steel">
        <Badge tone="muted">For the team</Badge>
        {standing.note}
      </span>
    );
  }
  if (standing.kind === "waiting") {
    return (
      <span className="flex items-center gap-2 text-xs text-steel">
        <Badge tone="muted">Not applied yet</Badge>
        The next brief&apos;s Strategist sees it.
      </span>
    );
  }
  const campaign = learning.appliedInCampaign;
  return (
    <span className="flex flex-wrap items-center gap-2 text-xs text-steel">
      <Badge tone="positive" dot>
        Applied
      </Badge>
      {campaign ? (
        <>
          in
          <Link
            href={`/brief/${encodeURIComponent(campaign.id)}`}
            className="text-paper underline decoration-paper/30 underline-offset-4 transition-colors duration-200 hover:decoration-paper"
          >
            {campaign.name}
          </Link>
        </>
      ) : null}
      {learning.appliedAt ? (
        <time
          dateTime={learning.appliedAt}
          title={formatDateTime(learning.appliedAt)}
          className="font-mono text-[11px]"
        >
          {formatDate(learning.appliedAt)}
        </time>
      ) : null}
    </span>
  );
}

function RunAnalysisButton({ client }: { client: Pick<ClientDto, "id" | "name"> }) {
  const analyze = useAnalyzeClient(client.id);
  const toast = useToast();
  return (
    <Button
      size="sm"
      loading={analyze.isPending}
      title={`Run the weekly Analyst for ${client.name} now, on the week it would read on Monday`}
      onClick={() =>
        analyze.mutate(
          {},
          {
            onSuccess: (result) => toast.show(analysisNotice(result)),
            onError: (error) => toast.error("The analysis didn't run", errorMessage(error)),
          },
        )
      }
    >
      Run analysis now
    </Button>
  );
}
