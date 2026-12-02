"use client";

import { rich, t } from "@/i18n";
import { type Confidence, type LearningDto } from "@enmo/shared";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo } from "react";
import { conditionLabel, learningStanding } from "@/components/dashboard/learning-model";
import { formatWeek } from "@/components/dashboard/growth-model";
import { PageHeader } from "@/components/shell/PageHeader";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { UserText } from "@/components/ui/UserText";
import { cx } from "@/components/ui/cx";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormAlert } from "@/components/ui/Field";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { useClients } from "@/hooks/useClients";
import { useLearnings } from "@/hooks/useDashboard";
import { errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";
import { clientIdFromParams, withClient, withoutClient } from "@/lib/client-param";
import { useShownClient, useStaleClient } from "@/lib/current-client";
import { usePageTools } from "@/lib/page-tools";
import {
  evidenceCount,
  evidenceLink,
  insightsHref,
  measuredFact,
  newBriefHref,
  testEvidenceNote,
} from "./insights-model";

/*
 * What we learned (full experience plan, milestone 7), a Results tool: one client's learnings,
 * newest first. Each one says the measured fact first (the lift the scores show, beside the one
 * the Analyst claimed), then what it suggests and how sure it is, the posts it rests on (each a
 * link to its campaign; the live post only where it was really published; "test numbers" where it
 * never was), and whether a Strategist has applied it. "Use in a new Brief" opens the Brief with
 * the suggestion in its composer: nothing is sent until someone sends it.
 */

const CONFIDENCE_TONE: Readonly<Record<Confidence, BadgeTone>> = {
  HIGH: "neutral",
  MEDIUM: "muted",
  LOW: "warning",
};

const CONFIDENCE_WORD: Readonly<Record<Confidence, string>> = {
  HIGH: t("High confidence"),
  MEDIUM: t("Medium confidence"),
  LOW: t("Low confidence"),
};

export function InsightsScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const clients = useClients();
  const canBrief = useCan("campaigns.create");

  const roster = useMemo(() => clients.data ?? [], [clients.data]);
  const requested = clientIdFromParams(params);
  const staleClient = useStaleClient(requested);
  const clientId = (staleClient ? null : requested) ?? roster[0]?.id ?? null;
  const client = roster.find((candidate) => candidate.id === clientId) ?? null;
  useEffect(() => {
    if (staleClient) {
      router.replace(`${pathname}${withoutClient(params.toString())}`, { scroll: false });
    }
  }, [staleClient, params, pathname, router]);
  useShownClient(requested === null ? clientId : null);
  usePageTools([
    {
      id: "insights",
      label: t("What we learned"),
      icon: "insights",
      href: insightsHref(requested),
      active: true,
    },
  ]);

  const learnings = useLearnings(client ? { clientId: client.id } : {});
  const items = client ? (learnings.data?.pages.flatMap((page) => page.items) ?? []) : [];

  if (clients.isPending) return <InsightsSkeleton />;
  if (roster.length === 0 || !client) {
    return (
      <>
        <PageHeader title={t("What we learned")} />
        <EmptyState
          title={t("No clients yet.")}
          description={t(
            "The Analyst learns from each client's published posts. Add a client and publish for it first.",
          )}
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow={
          <span className="max-lg:hidden">
            {rich("{client} / Results", { client: <UserText>{client.name}</UserText> })}
          </span>
        }
        title={t("What we learned")}
        description={t(
          "What the Analyst measured in this client's posts, what it suggests trying next, and the posts it rests on. The suggestions are yours to use or leave.",
        )}
        actions={
          <ButtonLink
            href={withClient("/results", requested)}
            variant="secondary"
            size="sm"
            className="max-lg:hidden"
          >
            {t("Metrics")}
          </ButtonLink>
        }
      />

      {learnings.isPending ? (
        <InsightsSkeleton />
      ) : learnings.isError ? (
        <div className="flex flex-col items-start gap-3">
          <FormAlert>{errorMessage(learnings.error)}</FormAlert>
          <Button size="sm" onClick={() => void learnings.refetch()}>
            {t("Try again")}
          </Button>
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          title={
            <>
              {rich("Nothing learned for {client} yet.", {
                client: <UserText>{client.name}</UserText>,
              })}
            </>
          }
          description={t(
            "Every Monday the Analyst reads the week's scored posts and writes down what worked, with the posts it is based on. Posts are scored a day or more after they go live.",
          )}
          action={
            <ButtonLink href={withClient("/results", requested)} variant="secondary">
              {t("See the numbers so far")}
            </ButtonLink>
          }
        />
      ) : (
        <div
          className={cx(
            "flex flex-col gap-5 transition-opacity duration-200",
            learnings.isPlaceholderData && "opacity-60",
          )}
        >
          <ol aria-label={t("Learnings, newest first")} className="flex flex-col gap-5">
            {items.map((learning) => (
              <li key={learning.id}>
                <LearningCard
                  learning={learning}
                  clientId={client.id}
                  timeZone={client.timezone}
                  canBrief={canBrief}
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
              {t("Show older learnings")}
            </Button>
          ) : null}
        </div>
      )}
    </>
  );
}

function InsightsSkeleton() {
  return (
    <LoadingRegion label={t("Loading what we learned")}>
      <div className="flex flex-col gap-4">
        <Skeleton className="h-56 w-full rounded-2xl" />
        <Skeleton className="h-56 w-full rounded-2xl" />
      </div>
    </LoadingRegion>
  );
}

function LearningCard({
  learning,
  clientId,
  timeZone,
  canBrief,
}: {
  learning: LearningDto;
  clientId: string;
  /** The client's zone: a post's day is the client's day. */
  timeZone: string;
  canBrief: boolean;
}) {
  const fact = measuredFact(learning);
  const testNote = testEvidenceNote(learning.evidence);
  const standing = learningStanding(learning);
  const headingId = `learning-${learning.id}`;
  return (
    <article
      aria-labelledby={headingId}
      className="flex flex-col gap-5 rounded-2xl border border-line bg-panel p-5"
    >
      <div className="flex flex-col gap-2">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-steel">
          <span>{conditionLabel(learning)}</span>
          <span aria-hidden>·</span>
          <span>
            {learning.weekOf
              ? t("Week of {week}", { week: formatWeek(learning.weekOf) })
              : t("No report")}
          </span>
          <Badge tone={CONFIDENCE_TONE[learning.confidence]} className="ms-auto">
            {CONFIDENCE_WORD[learning.confidence]}
          </Badge>
        </p>
        <h2
          id={headingId}
          className="font-display text-lg font-semibold tracking-tight text-pretty text-paper"
        >
          {learning.takeaway}
        </h2>
      </div>

      <section aria-label={t("What was measured")} className="flex flex-col gap-2">
        <h3 className="text-xs font-semibold tracking-wide text-steel uppercase">
          {t("Measured")}
        </h3>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-[auto_auto_1fr]">
          <div className="flex flex-col gap-0.5">
            <dt className="text-xs text-steel">{t("The scores show")}</dt>
            <dd className="font-display text-xl font-semibold tabular-nums text-paper">
              {fact.measured}
            </dd>
          </div>
          <div className="flex flex-col gap-0.5">
            <dt className="text-xs text-steel">{t("The Analyst claimed")}</dt>
            <dd className="font-display text-xl tabular-nums text-paper/70">{fact.claimed}</dd>
          </div>
          <div className="col-span-2 flex flex-col justify-end gap-0.5 sm:col-span-1">
            <dt className="sr-only">{t("How they compare")}</dt>
            <dd className={cx("text-xs", fact.gap ? "text-amber-200" : "text-steel")}>
              {fact.gap ?? t("The scores bear the claim out.")}
            </dd>
          </div>
        </dl>
      </section>

      <section aria-label={t("What it suggests")} className="flex flex-col gap-2">
        <h3 className="text-xs font-semibold tracking-wide text-steel uppercase">
          {t("Suggestion")}
        </h3>
        <blockquote className="rounded-xl border-s-2 border-enmo/50 bg-raised/60 px-4 py-3 text-sm leading-relaxed text-paper">
          {learning.recommendation}
        </blockquote>
      </section>

      <section aria-label={t("The posts it rests on")} className="flex flex-col gap-2">
        <h3 className="text-xs font-semibold tracking-wide text-steel uppercase">
          {rich("Evidence · {evidenceCount}", { evidenceCount: evidenceCount(learning.evidence) })}
        </h3>
        {learning.evidence.length === 0 ? (
          <p className="text-sm text-steel">
            {t("The posts it was based on are no longer there.")}
          </p>
        ) : (
          <ul aria-label={t("Evidence posts")} className="flex flex-col divide-y divide-line">
            {learning.evidence.map((post) => {
              const link = evidenceLink(post, timeZone);
              return (
                <li
                  key={link.key}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2"
                >
                  <span className="flex min-w-0 flex-col">
                    <Link
                      href={link.href}
                      dir="auto"
                      className="truncate text-sm text-paper underline decoration-paper/20 underline-offset-4 hover:decoration-paper/60 text-app-start"
                    >
                      {link.label}
                    </Link>
                    <span className="truncate text-xs text-steel">{link.campaign}</span>
                  </span>
                  <span className="flex flex-none items-center gap-2 text-xs">
                    {link.test ? (
                      <Badge tone="warning">{link.note}</Badge>
                    ) : (
                      <span className="text-steel">{link.note}</span>
                    )}
                    {link.liveUrl ? (
                      <a
                        href={link.liveUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-paper underline decoration-paper/30 underline-offset-4 hover:decoration-paper"
                      >
                        {t("Live post")}
                        <span aria-hidden> ↗</span>
                      </a>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {testNote ? (
          <p role="note" className="text-xs leading-relaxed text-amber-200">
            {testNote}
          </p>
        ) : null}
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <p className="flex flex-wrap items-center gap-2 text-xs text-steel">
          {standing.kind === "applied" ? (
            <>
              <Badge tone="positive" dot>
                {t("Applied")}
              </Badge>
              {learning.appliedInCampaign ? (
                <>
                  {rich("in{link}", {
                    link: (
                      <Link
                        href={`/brief/${encodeURIComponent(learning.appliedInCampaign.id)}`}
                        className="text-paper underline decoration-paper/30 underline-offset-4 hover:decoration-paper"
                      >
                        <UserText>{learning.appliedInCampaign.name}</UserText>
                      </Link>
                    ),
                  })}
                </>
              ) : null}
            </>
          ) : standing.kind === "waiting" ? (
            <>
              {rich("<badge>Not applied yet</badge>The next brief's Strategist sees it.", {
                badge: (text) => <Badge tone="muted">{text}</Badge>,
              })}
            </>
          ) : (
            <>
              <Badge tone="muted">{t("Not applied")}</Badge>
              {standing.note}
            </>
          )}
        </p>
        {canBrief ? (
          <ButtonLink
            href={newBriefHref(clientId, learning.recommendation)}
            variant="primary"
            size="sm"
          >
            {t("Use in a new Brief")}
          </ButtonLink>
        ) : null}
      </div>
    </article>
  );
}
