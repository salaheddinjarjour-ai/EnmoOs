"use client";

import { rich, t } from "@/i18n";
import {
  SCHEDULE_APPROVE_CAPABILITY,
  SCHEDULE_APPROVE_MAX,
  type PublishingReadiness,
  type ScheduleProposalDto,
} from "@enmo/shared";
import { PLATFORM_LABEL } from "@/i18n/shared";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { PlatformChips } from "@/components/post/PlatformChips";
import { DryRunTag, PublishMark } from "@/components/post/PublishStatus";
import { PageHeader } from "@/components/shell/PageHeader";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button, ButtonLink, buttonClasses } from "@/components/ui/Button";
import { UserText } from "@/components/ui/UserText";
import { cx } from "@/components/ui/cx";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormAlert } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { useCampaigns } from "@/hooks/useCampaigns";
import { useClients } from "@/hooks/useClients";
import {
  useApproveSchedule,
  useChangeSchedule,
  useSchedulePlan,
  type ChangeScheduleMutation,
} from "@/hooks/useSchedulePlan";
import { errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";
import { clientIdFromParams, withClient, withoutClient } from "@/lib/client-param";
import { useShownClient, useStaleClient } from "@/lib/current-client";
import { usePageTools } from "@/lib/page-tools";
import { EventThumb } from "./CalendarEvent";
import { ChangeTimeForm } from "./ChangeTimeForm";
import {
  accountCheck,
  accountsHref,
  approvable,
  approveAllLabel,
  approvedState,
  approveOutcome,
  approveFailure,
  approveSummary,
  APPROVED_NOTE,
  CAMPAIGN_PARAM,
  changeGoneNote,
  changeRefusedTitle,
  CHECKS_NOTE,
  clientApprovalCheck,
  confidenceLabel,
  decidedLine,
  modeLabel,
  planDescription,
  planHref,
  postCounts,
  proposalSource,
  proposalWhen,
  READ_ONLY_NOTE,
  scheduleSettingHref,
  settingOffNote,
  timezoneNote,
  TOO_SOON_NOTE,
  versionLabel,
  type CheckLine,
  type RowOutcome,
} from "./plan-model";

/*
 * The publishing plan (full experience plan, milestone 7), one client at a time like Results, or
 * one of its campaigns (`?campaign=`). Once a post's content is approved, the Publisher suggests a
 * time for each platform; here a manager approves each one (or all of them at once: each stands or
 * falls alone, and a refused one keeps the server's words) or changes it, which makes a new
 * version. A time too soon or already passed can only be changed. Approved times are listed
 * below. The checks say what still stands between the plan and real posts, read as it is now, and
 * that approving a time doesn't skip them; on a phone they come first, before anyone approves.
 * With the client's setting off, times are scheduled at once and the page says so. A row whose
 * form is open can leave the list (someone else changed or approved it, or its post changed): its
 * form goes with it, nothing stays locked, and the page says why.
 */

const CHECK_TONE: Readonly<Record<CheckLine["tone"], BadgeTone>> = {
  ok: "positive",
  attention: "warning",
  neutral: "muted",
};

const OUTCOME_CLASS: Readonly<Record<RowOutcome["tone"], string>> = {
  success: "text-enmo",
  info: "text-steel",
  error: "text-red-300",
};

/** The "Change time" button of a row, so the focus can go back to it. */
const changeButtonId = (proposalId: string) => `change-time-${proposalId}`;

export function PlanScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const toast = useToast();
  const clients = useClients();
  const canDecide = useCan(SCHEDULE_APPROVE_CAPABILITY);

  const roster = useMemo(() => clients.data ?? [], [clients.data]);
  const requested = clientIdFromParams(params);
  // As on Results: a client archived or gone since the link was made opens the first client's.
  const staleClient = useStaleClient(requested);
  const clientId = (staleClient ? null : requested) ?? roster[0]?.id ?? null;
  const client = roster.find((candidate) => candidate.id === clientId) ?? null;
  useEffect(() => {
    if (staleClient) {
      router.replace(`${pathname}${withoutClient(params.toString())}`, { scroll: false });
    }
  }, [staleClient, params, pathname, router]);
  useShownClient(requested === null ? clientId : null);

  const campaignId = params.get(CAMPAIGN_PARAM) || null;
  const campaigns = useCampaigns(clientId ? { clientId } : {});
  const plan = useSchedulePlan(
    client ? { clientId: client.id, ...(campaignId ? { campaignId } : {}) } : null,
  );
  const approve = useApproveSchedule();
  const change = useChangeSchedule();
  const [outcomes, setOutcomes] = useState<ReadonlyMap<string, RowOutcome>>(new Map());
  // Refusals of suggestions that are gone from the list since (a newer version replaced one, say):
  // their row can't carry the server's words any more, so they are said above the list.
  const [refusals, setRefusals] = useState<ReadonlyArray<{ id: string; text: string }>>([]);
  // The row whose form is open, and how it reads (for when it leaves the list with its form open).
  const [changing, setChanging] = useState<{ id: string; where: string } | null>(null);
  // Why a form closed by itself, said where the list starts; it takes the focus the form had.
  const [gone, setGone] = useState<string | null>(null);
  const goneNote = useRef<HTMLParagraphElement>(null);
  // The row whose "Change time" takes the focus back once its form is gone (it may be a new
  // version's row, which arrives with the next read).
  const focusChange = useRef<string | null>(null);

  // What was said about one client's (or campaign's) times is not said on another's.
  const scope = `${clientId ?? ""}|${campaignId ?? ""}`;
  const [shownScope, setShownScope] = useState(scope);
  if (scope !== shownScope) {
    setShownScope(scope);
    setOutcomes(new Map());
    setRefusals([]);
    setChanging(null);
    setGone(null);
  }
  useEffect(() => {
    focusChange.current = null;
  }, [scope]);

  const data = plan.data;
  const waiting = useMemo(() => data?.waiting ?? [], [data]);
  // The row being changed left the list (another manager changed or approved that time, or its
  // post changed): its form went with it, so nothing stays locked waiting for a Save or a Cancel
  // that can't come. While this page's own save is on the way, its answer decides instead. (A
  // switch to another client or campaign closes the form above, saying nothing.)
  if (
    changing !== null &&
    scope === shownScope &&
    data &&
    !change.isPending &&
    !waiting.some((proposal) => proposal.id === changing.id)
  ) {
    setChanging(null);
    setGone(changeGoneNote(changing.where));
  }
  useEffect(() => {
    if (gone === null) return;
    focusChange.current = null;
    // The focus was in the form that went: it lands on the note saying why, not on the page.
    const active = document.activeElement;
    if (active === null || active === document.body) goneNote.current?.focus();
  }, [gone]);
  useEffect(() => {
    if (focusChange.current === null) return;
    const button = document.getElementById(changeButtonId(focusChange.current));
    if (!button) return;
    button.focus();
    focusChange.current = null;
  }, [waiting]);
  /** Puts the focus on a row's "Change time" once it is drawn (now, or when the list is read). */
  function returnFocusTo(proposalId: string) {
    focusChange.current = proposalId;
    requestAnimationFrame(() => {
      const button = document.getElementById(changeButtonId(proposalId));
      if (!button) return;
      button.focus();
      focusChange.current = null;
    });
  }

  usePageTools([
    {
      id: "publishing-plan",
      label: t("Publishing plan"),
      icon: "schedule",
      href: planHref(requested, campaignId),
      active: true,
      count: waiting.length,
    },
  ]);

  function decide(ids: readonly string[]) {
    setGone(null);
    approve.mutate(ids, {
      onSuccess: ({ results }) => {
        setOutcomes((current) => {
          const next = new Map(current);
          for (const result of results) next.set(result.id, approveOutcome(result));
          return next;
        });
        setRefusals(
          results
            .filter((result) => result.outcome === "refused")
            .map((result) => ({
              id: result.id,
              text: result.proposal
                ? t(
                    "{ref} on {platform}, {proposalWhen} ({versionLabel}) wasn't approved: {message}",
                    {
                      ref: result.proposal.ref,
                      platform: PLATFORM_LABEL[result.proposal.platform],
                      proposalWhen: proposalWhen(result.proposal),
                      versionLabel: versionLabel(result.proposal.version).toLowerCase(),
                      message: result.message ?? t("no reason was given."),
                    },
                  )
                : t("A suggested time wasn't approved: {message}", {
                    message: result.message ?? t("no reason was given."),
                  }),
            })),
        );
        toast.show(approveSummary(results));
      },
      // The request as a whole failed. With no answer some may still have gone through; with the
      // API's refusal nothing did. The plan and the calendar are read again either way
      // (useApproveSchedule's onSettled).
      onError: (error) => {
        const failure = approveFailure(error);
        toast.error(failure.title, failure.description);
      },
    });
  }
  const deciding = approve.isPending ? new Set(approve.variables) : new Set<string>();
  const batch = approvable(waiting, SCHEDULE_APPROVE_MAX);
  // Nothing is approved while a time is being changed: its form is open, or saving.
  const locked = approve.isPending || changing !== null;

  function narrow(next: string) {
    router.replace(planHref(requested, next || null), { scroll: false });
  }

  if (clients.isPending) return <PlanSkeleton />;
  if (clients.isError && roster.length === 0) {
    return (
      <>
        <PageHeader title={t("Publishing plan")} />
        <div className="flex flex-col items-start gap-3">
          <FormAlert>{errorMessage(clients.error)}</FormAlert>
          <Button size="sm" onClick={() => void clients.refetch()}>
            {t("Try again")}
          </Button>
        </div>
      </>
    );
  }
  if (roster.length === 0) {
    return (
      <>
        <PageHeader title={t("Publishing plan")} />
        <EmptyState
          title={t("No clients yet.")}
          description={t(
            "The publishing plan shows when each client's approved posts go out. Add a client first.",
          )}
        />
      </>
    );
  }

  const campaign = data?.campaign ?? null;
  const settingOn = data?.readiness.scheduleApproval ?? true;

  return (
    <>
      <PageHeader
        eyebrow={
          <span className="max-lg:hidden">
            {campaign
              ? rich("{client} / Calendar / {campaign}", {
                  client: <UserText>{client?.name}</UserText>,
                  campaign: campaign.name,
                })
              : rich("{client} / Calendar", { client: <UserText>{client?.name}</UserText> })}
          </span>
        }
        title={t("Publishing plan")}
        description={planDescription(settingOn)}
        actions={
          <>
            <ButtonLink
              href={withClient("/calendar", requested)}
              variant="secondary"
              size="sm"
              className="max-lg:hidden"
            >
              {t("Calendar")}
            </ButtonLink>
            {/* One waiting time is approved on its own row: "Approve all" is for more than one. */}
            {canDecide && batch.length > 1 ? (
              <Button
                variant="primary"
                size="sm"
                loading={approve.isPending && (approve.variables?.length ?? 0) > 1}
                disabled={locked}
                onClick={() => decide(batch.map((proposal) => proposal.id))}
              >
                {approveAllLabel(batch.length)}
              </Button>
            ) : null}
          </>
        }
      />

      <div className="mb-5 flex flex-wrap items-end gap-x-4 gap-y-2 sm:mb-6">
        <Select
          label={t("Campaign")}
          value={campaignId ?? ""}
          onChange={(event) => narrow(event.target.value)}
          options={[
            { value: "", label: t("All campaigns") },
            ...(campaigns.data ?? []).map((item) => ({ value: item.id, label: item.name })),
          ]}
          className="w-72 max-w-full max-sm:w-full"
        />
        {data ? (
          <p className="text-xs text-steel sm:pb-2.5">{timezoneNote(data.readiness.timezone)}</p>
        ) : null}
      </div>

      {plan.isError && !data ? (
        <div className="flex flex-col items-start gap-3">
          <FormAlert>{errorMessage(plan.error)}</FormAlert>
          <Button size="sm" onClick={() => void plan.refetch()}>
            {t("Try again")}
          </Button>
        </div>
      ) : !data ? (
        <PlanSkeleton />
      ) : (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          {/* On a phone the checks come first: they are read before anyone approves. */}
          <div className="order-first lg:order-none lg:col-start-2 lg:row-start-1">
            <PublishingChecks readiness={data.readiness} />
          </div>
          <div className="flex min-w-0 flex-col gap-6 lg:col-start-1 lg:row-start-1">
            {!settingOn && client ? (
              <div
                role="note"
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line-strong bg-raised px-4 py-3"
              >
                <p className="min-w-0 text-sm leading-relaxed text-paper">
                  {settingOffNote(client.name, waiting.length)}
                </p>
                <Link
                  href={scheduleSettingHref(client.id)}
                  className={buttonClasses("secondary", "sm")}
                >
                  {t("Open the setting")}
                </Link>
              </div>
            ) : null}
            {!canDecide ? (
              <p role="note" className="text-sm text-steel">
                {READ_ONLY_NOTE}
              </p>
            ) : null}

            {refusals
              .filter((refusal) => !waiting.some((proposal) => proposal.id === refusal.id))
              .map((refusal) => (
                <FormAlert key={refusal.id}>{refusal.text}</FormAlert>
              ))}
            {gone ? (
              <p
                ref={goneNote}
                role="status"
                tabIndex={-1}
                className="rounded-xl border border-line-strong bg-raised px-4 py-3 text-sm leading-relaxed text-paper outline-none focus-visible:ring-2 focus-visible:ring-paper/40"
              >
                {gone}
              </p>
            ) : null}
            <Section
              id="waiting"
              title={t("Waiting for approval")}
              count={waiting.length}
              empty={
                settingOn
                  ? t(
                      "Nothing is waiting. Once a post's content is approved, the Publisher's times for it show up here.",
                    )
                  : t("Nothing waits here for this client: its times are scheduled at once.")
              }
            >
              {waiting.map((proposal) => (
                <ProposalRow
                  key={proposal.id}
                  proposal={proposal}
                  outcome={outcomes.get(proposal.id) ?? null}
                  canDecide={canDecide}
                  deciding={deciding.has(proposal.id)}
                  locked={locked}
                  changing={changing?.id === proposal.id}
                  change={change}
                  onApprove={() => decide([proposal.id])}
                  onChange={() => {
                    change.reset();
                    setGone(null);
                    setChanging({
                      id: proposal.id,
                      where: t("{ref} on {platform}, {proposalWhen}", {
                        ref: proposal.ref,
                        platform: PLATFORM_LABEL[proposal.platform],
                        proposalWhen: proposalWhen(proposal),
                      }),
                    });
                  }}
                  onChanged={(saved) => {
                    setChanging(null);
                    returnFocusTo(saved.id);
                    toast.success(
                      `${saved.ref} · ${PLATFORM_LABEL[saved.platform]}: ${versionLabel(saved.version).toLowerCase()}`,
                      t("{proposalWhen} ({timezone}), waiting for approval.", {
                        proposalWhen: proposalWhen(saved),
                        timezone: saved.timezone,
                      }),
                    );
                  }}
                  onRefusedUnseen={(error) =>
                    toast.error(
                      changeRefusedTitle(`${proposal.ref} · ${PLATFORM_LABEL[proposal.platform]}`),
                      errorMessage(error),
                    )
                  }
                  onCancelChange={() => {
                    setChanging(null);
                    returnFocusTo(proposal.id);
                  }}
                />
              ))}
            </Section>

            <Section
              id="approved"
              title={t("Approved")}
              count={data.approved.length}
              note={APPROVED_NOTE}
              empty={t("No approved times to come, and none went out in the last 7 days.")}
            >
              {data.approved.map((proposal) => (
                <ApprovedRow
                  key={proposal.id}
                  proposal={proposal}
                  outcome={outcomes.get(proposal.id) ?? null}
                  nowMs={plan.dataUpdatedAt}
                />
              ))}
            </Section>
          </div>
        </div>
      )}
    </>
  );
}

function PlanSkeleton() {
  return (
    <LoadingRegion label={t("Loading the publishing plan")}>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex flex-col gap-3">
          {Array.from({ length: 3 }, (_, index) => (
            <Skeleton key={index} className="h-28 w-full rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
    </LoadingRegion>
  );
}

function Section({
  id,
  title,
  count,
  note,
  empty,
  children,
}: {
  id: string;
  title: string;
  count: number;
  /** One line under the title saying what the list holds. */
  note?: string;
  empty: string;
  children: ReactNode;
}) {
  const headingId = `plan-${id}`;
  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col rounded-2xl border border-line bg-panel"
    >
      <div className="flex flex-col gap-1 border-b border-line px-5 py-4">
        <h2
          id={headingId}
          className="flex items-baseline gap-2.5 font-display text-lg font-semibold tracking-tight text-paper"
        >
          {title}
          <span className="tabular-nums text-sm font-normal text-steel">{count}</span>
        </h2>
        {note ? <p className="text-xs leading-relaxed text-steel">{note}</p> : null}
      </div>
      {count === 0 ? (
        <p className="px-5 py-5 text-sm leading-relaxed text-steel">{empty}</p>
      ) : (
        <ol aria-label={title} className="flex flex-col divide-y divide-line">
          {children}
        </ol>
      )}
    </section>
  );
}

function PostLine({ proposal }: { proposal: ScheduleProposalDto }) {
  return (
    <div className="flex min-w-0 items-start gap-3">
      <EventThumb url={proposal.thumbUrl} platform={proposal.platform} className="w-9 rounded" />
      <div className="flex min-w-0 flex-col gap-1">
        <p className="font-display text-base font-semibold tracking-tight text-paper tabular-nums">
          {proposalWhen(proposal)}
        </p>
        <p className="min-w-0 text-sm text-paper/90">
          <span className="tabular-nums text-steel">{proposal.ref}</span>
          <span aria-hidden className="text-steel">
            {" · "}
          </span>
          <Link
            href={`/brief/${encodeURIComponent(proposal.campaign.id)}`}
            dir="auto"
            className="underline decoration-paper/20 underline-offset-4 hover:decoration-paper/60"
          >
            {proposal.title}
          </Link>
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <PlatformChips platforms={[proposal.platform]} />
          <span className="text-xs text-steel">
            <UserText>{proposal.campaign.name}</UserText>
          </span>
        </div>
      </div>
    </div>
  );
}

function ProposalRow({
  proposal,
  outcome,
  canDecide,
  deciding,
  locked,
  changing,
  change,
  onApprove,
  onChange,
  onChanged,
  onRefusedUnseen,
  onCancelChange,
}: {
  proposal: ScheduleProposalDto;
  outcome: RowOutcome | null;
  canDecide: boolean;
  deciding: boolean;
  locked: boolean;
  changing: boolean;
  change: ChangeScheduleMutation;
  onApprove: () => void;
  onChange: () => void;
  onChanged: (saved: ScheduleProposalDto) => void;
  onRefusedUnseen: (error: unknown) => void;
  onCancelChange: () => void;
}) {
  const confidence = confidenceLabel(proposal);
  const where = t("{ref} on {platform}", {
    ref: proposal.ref,
    platform: PLATFORM_LABEL[proposal.platform],
  });
  return (
    <li
      aria-label={`${where}, ${proposalWhen(proposal)}`}
      className="flex flex-col gap-3 px-5 py-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PostLine proposal={proposal} />
        <span className="flex flex-wrap items-center gap-2">
          <PublishMark status={{ label: "Suggested", tone: "suggested" }} />
          <Badge tone="muted">{versionLabel(proposal.version)}</Badge>
        </span>
      </div>
      {proposal.tooSoon ? (
        <p role="note" className="text-sm leading-relaxed text-amber-200">
          {TOO_SOON_NOTE}
        </p>
      ) : null}
      <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-xs font-medium text-steel">{t("Why this time")}</dt>
          <dd className="text-paper/90">{proposalSource(proposal)}</dd>
          {proposal.reason ? (
            <dd className="text-xs leading-relaxed text-steel">{proposal.reason}</dd>
          ) : null}
        </div>
        <div className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-xs font-medium text-steel">{t("How sure")}</dt>
          <dd className="text-paper/90">
            {confidence ? (
              <Badge tone={proposal.confidence === "LOW" ? "warning" : "neutral"}>
                {confidence}
              </Badge>
            ) : (
              t("A person chose it")
            )}
          </dd>
          {proposal.confidenceNote ? (
            <dd className="text-xs leading-relaxed text-steel">{proposal.confidenceNote}</dd>
          ) : null}
        </div>
      </dl>
      {outcome ? (
        <p role="status" className={cx("text-sm", OUTCOME_CLASS[outcome.tone])}>
          {outcome.text}
        </p>
      ) : null}
      {canDecide && changing ? (
        <ChangeTimeForm
          change={change}
          proposalId={proposal.id}
          date={proposal.localDate}
          time={proposal.localTime}
          timezone={proposal.timezone}
          onSaved={onChanged}
          onRefusedUnseen={onRefusedUnseen}
          onCancel={onCancelChange}
        />
      ) : canDecide ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="primary"
            loading={deciding}
            disabled={locked || proposal.tooSoon}
            onClick={onApprove}
            aria-label={t("Approve {where} at {proposalWhen}", {
              where,
              proposalWhen: proposalWhen(proposal),
            })}
            title={proposal.tooSoon ? TOO_SOON_NOTE : undefined}
          >
            {t("Approve")}
          </Button>
          <Button
            id={changeButtonId(proposal.id)}
            size="sm"
            variant={proposal.tooSoon ? "primary" : "secondary"}
            onClick={onChange}
            disabled={locked}
          >
            {t("Change time")}
          </Button>
        </div>
      ) : null}
    </li>
  );
}

function ApprovedRow({
  proposal,
  outcome,
  nowMs,
}: {
  proposal: ScheduleProposalDto;
  outcome: RowOutcome | null;
  nowMs: number;
}) {
  const state = approvedState(proposal, nowMs);
  return (
    <li
      aria-label={t("{ref} on {platform}, {proposalWhen}", {
        ref: proposal.ref,
        platform: PLATFORM_LABEL[proposal.platform],
        proposalWhen: proposalWhen(proposal),
      })}
      className="flex flex-col gap-2 px-5 py-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PostLine proposal={proposal} />
        <span className="flex flex-wrap items-center gap-2">
          <PublishMark status={state.mark} />
          {state.test ? <DryRunTag /> : null}
          <Badge tone="muted">{versionLabel(proposal.version)}</Badge>
        </span>
      </div>
      <p className="text-xs leading-relaxed text-steel">
        {decidedLine(proposal)}
        {state.note ? ` · ${state.note}` : null}
      </p>
      {outcome ? (
        <p role="status" className={cx("text-sm", OUTCOME_CLASS[outcome.tone])}>
          {outcome.text}
        </p>
      ) : null}
    </li>
  );
}

function PublishingChecks({ readiness }: { readiness: PublishingReadiness }) {
  const approval = clientApprovalCheck(readiness);
  return (
    <aside
      aria-labelledby="publishing-checks"
      className="flex flex-col gap-5 rounded-2xl border border-line bg-panel p-5"
    >
      <h2
        id="publishing-checks"
        className="font-display text-lg font-semibold tracking-tight text-paper"
      >
        {t("Publishing checks")}
      </h2>

      <dl className="grid grid-cols-2 gap-2">
        {postCounts(readiness).map((row) => (
          <div key={row.label} className="rounded-xl border border-line px-3 py-2.5">
            <dt className="text-xs text-steel">{row.label}</dt>
            <dd className="font-display text-xl font-semibold tabular-nums text-paper">
              {row.value}
            </dd>
          </div>
        ))}
      </dl>

      <CheckRow title={t("Client approval")} line={approval} />

      <div className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold text-paper">{t("Accounts")}</h3>
        {readiness.accounts.length === 0 ? (
          <p className="text-sm text-steel">{t("No platform is in this plan yet.")}</p>
        ) : (
          <ul aria-label={t("Publishing accounts")} className="flex flex-col gap-3">
            {readiness.accounts.map((check) => {
              const line = accountCheck(check);
              return (
                <li key={check.platform} className="flex flex-col gap-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-sm text-paper">{PLATFORM_LABEL[check.platform]}</span>
                    <Badge tone={CHECK_TONE[line.tone]}>{line.badge}</Badge>
                    <Badge tone={check.mode === "live" ? "neutral" : "muted"}>
                      {modeLabel(check)}
                    </Badge>
                  </span>
                  <span className="text-xs leading-relaxed text-steel">{line.note}</span>
                </li>
              );
            })}
          </ul>
        )}
        <Link
          href={accountsHref(readiness.client.id)}
          className="w-fit text-sm text-paper underline decoration-paper/30 underline-offset-4 hover:decoration-paper"
        >
          {t("The client's accounts")}
        </Link>
      </div>

      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-semibold text-paper">{t("Time zone")}</h3>
        <p className="text-sm text-steel">{timezoneNote(readiness.timezone)}</p>
      </div>

      <p className="rounded-xl border border-amber-400/20 bg-amber-400/10 px-3 py-2.5 text-xs leading-relaxed text-amber-200">
        {CHECKS_NOTE}
      </p>
    </aside>
  );
}

function CheckRow({ title, line }: { title: string; line: CheckLine }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-paper">{title}</h3>
        <Badge tone={CHECK_TONE[line.tone]}>{line.badge}</Badge>
      </span>
      <p className="text-xs leading-relaxed text-steel">{line.note}</p>
    </div>
  );
}
