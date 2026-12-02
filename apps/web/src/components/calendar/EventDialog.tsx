"use client";

import { rich, t, tMessage } from "@/i18n";
import {
  SCHEDULE_APPROVE_CAPABILITY,
  type CalendarGhostItem,
  type CalendarItemDto,
  type CalendarJobItem,
  type CalendarProposalItem,
} from "@enmo/shared";
import { PLATFORM_LABEL } from "@/i18n/shared";
import Link from "next/link";
import { useState, type FormEvent, type ReactNode } from "react";
import { PostTypeChip } from "@/components/post/PlatformChips";
import { DryRunTag, PublishMark } from "@/components/post/PublishStatus";
import { PostStatusPill } from "@/components/post/StatusPill";
import { Button, buttonClasses } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Name } from "@/components/ui/Name";
import { formatDateTime } from "@/components/ui/time";
import { useToast } from "@/components/ui/Toast";
import { UserText } from "@/components/ui/UserText";
import {
  useCancelPublishJob,
  useRetryPublishJob,
  useSchedulePublishJob,
} from "@/hooks/usePublishJobs";
import type { ChangeScheduleMutation } from "@/hooks/useSchedulePlan";
import { errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";
import {
  eventStatus,
  eventTime,
  formatDayTimeIn,
  formatShortDay,
  ghostNote,
  isCancellable,
  isGhostSchedulable,
  isReschedulable,
  isRetryable,
  liveUrlOf,
  SLOT_SOURCE_LABEL,
  slotReasonText,
} from "./calendar-model";
import { EventThumb } from "./CalendarEvent";
import { ChangeTimeForm } from "./ChangeTimeForm";
import {
  changeRefusedTitle,
  CONFIDENCE_LABEL,
  newVersionTitle,
  planHref,
  proposalSource,
  versionLabel,
} from "./plan-model";
import { formatTimeIn } from "./zoned-time";
import { zoneName } from "@/lib/zone-name";

/*
 * One calendar item in full: when it goes out (client time, and the viewer's), who picked the slot
 * and why, the live link or the last error, and what can be done with it: Move to date (the
 * keyboard's drag), retry a failed publish, cancel one that hasn't started or that failed, or
 * open the post. A ghost explains why nothing is scheduled there (ghostNote); on an approved post
 * a manager can put that platform on a day ("Schedule on date"). A time the Publisher suggested
 * (milestone 7) says when, from where and with how much history behind it; a manager may change it
 * here (a new version), and approves it in the publishing plan, where the checks are. The change's
 * save (`change`) belongs to the calendar, which stays: if the dialog closes while it saves (the
 * time left the calendar, or the person closed it), the answer still arrives as a toast.
 */

export function EventDialog({
  item,
  today,
  viewerZone,
  change,
  onClose,
  onCloseItem,
  onMove,
  onOpenPost,
}: {
  item: CalendarItemDto | null;
  today: string;
  viewerZone: string;
  /** useChangeSchedule(), held by the calendar so its answer outlives the dialog. */
  change: ChangeScheduleMutation;
  onClose: () => void;
  /** Closes the dialog if it still shows that item (not one opened since). */
  onCloseItem: (itemId: string) => void;
  onMove: (item: CalendarJobItem, date: string) => void;
  onOpenPost: (postId: string) => void;
}) {
  return (
    <Dialog
      open={item !== null}
      onClose={onClose}
      title={
        item ? (
          <>
            <Name>{item.clientName}</Name> · {PLATFORM_LABEL[item.platform]}
          </>
        ) : (
          ""
        )
      }
      description={item ? <UserText>{item.title}</UserText> : undefined}
    >
      {item ? (
        <div className="flex gap-5">
          <EventThumb url={item.thumbUrl} platform={item.platform} className="w-20 rounded-md" />
          <div className="flex min-w-0 flex-1 flex-col gap-4">
            {item.kind === "job" ? (
              <JobDetails
                key={`${item.id}:${item.status}:${item.date}`}
                item={item}
                today={today}
                viewerZone={viewerZone}
                onClose={onClose}
                onMove={onMove}
              />
            ) : item.kind === "proposal" ? (
              <ProposalDetails
                key={`${item.id}:${item.version}`}
                item={item}
                viewerZone={viewerZone}
                change={change}
                onCloseItem={onCloseItem}
              />
            ) : (
              <GhostDetails key={item.id} item={item} today={today} onClose={onClose} />
            )}
            <div className="flex flex-wrap gap-2 border-t border-line pt-4">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  onClose();
                  onOpenPost(item.postId);
                }}
              >
                {t("Open post")}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </Dialog>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    // On a phone the label sits above its value: beside the preview a label column leaves the value
    // too narrow for a status pill.
    <div className="grid grid-cols-1 gap-1 sm:grid-cols-[5.5rem_1fr] sm:items-baseline sm:gap-3">
      <dt className="text-xs text-steel font-medium">{label}</dt>
      <dd className="min-w-0 text-sm text-paper/90">{children}</dd>
    </div>
  );
}

function ProposalDetails({
  item,
  viewerZone,
  change,
  onCloseItem,
}: {
  item: CalendarProposalItem;
  viewerZone: string;
  change: ChangeScheduleMutation;
  onCloseItem: (itemId: string) => void;
}) {
  const toast = useToast();
  const canDecide = useCan(SCHEDULE_APPROVE_CAPABILITY);
  const [changing, setChanging] = useState(false);
  const time = eventTime(item.slotStart, item.timezone, viewerZone);
  const platform = PLATFORM_LABEL[item.platform];

  return (
    <>
      <dl className="flex flex-col gap-2.5">
        <Fact label={t("Status")}>
          <span className="flex flex-wrap items-center gap-2">
            <PublishMark status={eventStatus(item)} />
            <span className="text-xs text-steel">{versionLabel(item.version)}</span>
          </span>
        </Fact>
        <Fact label={t("Suggested")}>
          <span className="flex flex-col">
            <span>
              {formatDayTimeIn(item.slotStart, item.timezone)}{" "}
              <span className="tabular-nums text-xs text-steel">{zoneName(item.timezone)}</span>
            </span>
            {time.viewer ? (
              <span className="text-xs text-steel">
                {t("{time} your time ({timezone})", {
                  time: time.viewer,
                  timezone: zoneName(viewerZone),
                })}
              </span>
            ) : null}
          </span>
        </Fact>
        <Fact label={t("Why")}>
          <span className="flex flex-col">
            <span>{proposalSource({ source: item.slotSource, createdBy: item.createdBy })}</span>
            {item.reason ? (
              <span className="text-xs leading-relaxed text-steel">
                <UserText>{slotReasonText(item.slotSource, item.reason)}</UserText>
              </span>
            ) : null}
          </span>
        </Fact>
        <Fact label={t("Backed by")}>
          <span className="flex flex-col">
            <span>
              {item.confidence ? CONFIDENCE_LABEL[item.confidence] : t("A person chose it")}
            </span>
            {item.confidenceNote ? (
              <span className="text-xs leading-relaxed text-steel">
                {tMessage(item.confidenceNote)}
              </span>
            ) : null}
          </span>
        </Fact>
      </dl>
      <p className="text-sm leading-relaxed text-steel">
        {rich(
          "Nothing is scheduled on {platform} until a manager approves this time in the publishing plan, beside the checks that still stand before it.",
          { platform },
        )}
      </p>

      {canDecide && changing ? (
        <ChangeTimeForm
          change={change}
          proposalId={item.id}
          date={item.date}
          time={formatTimeIn(item.slotStart, item.timezone)}
          timezone={item.timezone}
          onCancel={() => setChanging(false)}
          onSaved={(saved) => {
            toast.success(
              newVersionTitle(item.clientName, item.platform, saved.version),
              t("{time} ({timezone}), waiting for approval.", {
                time: formatDayTimeIn(saved.slotStart, saved.timezone),
                timezone: zoneName(saved.timezone),
              }),
            );
            onCloseItem(item.id);
          }}
          onRefusedUnseen={(error) =>
            toast.error(
              changeRefusedTitle(t("{a} · {b}", { a: item.clientName, b: platform })),
              errorMessage(error),
            )
          }
        />
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Link
          href={planHref(item.clientId, item.campaignId)}
          onClick={() => onCloseItem(item.id)}
          className={buttonClasses("primary", "sm")}
        >
          {t("Open the publishing plan")}
        </Link>
        {canDecide && !changing ? (
          <Button
            size="sm"
            onClick={() => {
              change.reset();
              setChanging(true);
            }}
          >
            {t("Change time")}
          </Button>
        ) : null}
      </div>
      {canDecide ? null : (
        <p className="text-xs leading-relaxed text-steel">
          {t("A manager approves publishing times.")}
        </p>
      )}
    </>
  );
}

function GhostDetails({
  item,
  today,
  onClose,
}: {
  item: CalendarGhostItem;
  today: string;
  onClose: () => void;
}) {
  const toast = useToast();
  const canSchedule = useCan("publish.reschedule") && isGhostSchedulable(item);
  const schedule = useSchedulePublishJob();
  // The planned day when it's still ahead, otherwise today.
  const [date, setDate] = useState(item.date < today ? today : item.date);
  const platform = PLATFORM_LABEL[item.platform];

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!date) return;
    schedule.mutate(
      { postId: item.postId, platform: item.platform, date },
      {
        onSuccess: (job) => {
          toast.success(
            t("Scheduled on {platform}", { platform }),
            `${formatDayTimeIn(job.scheduledFor, job.timezone)} (${zoneName(job.timezone)}).`,
          );
          onClose();
        },
      },
    );
  }

  return (
    <>
      <dl className="flex flex-col gap-2.5">
        <Fact label={t("Status")}>
          <span className="flex flex-wrap items-center gap-2">
            <PublishMark status={eventStatus(item)} />
            <PostStatusPill status={item.postStatus} />
          </span>
        </Fact>
        <Fact label={t("Planned")}>
          <span className="flex flex-wrap items-center gap-2">
            {formatShortDay(item.date)}
            <PostTypeChip type={item.postType} />
          </span>
        </Fact>
      </dl>
      <p className="text-sm leading-relaxed text-steel">{ghostNote(item)}</p>
      {canSchedule ? (
        <form onSubmit={submit} className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end gap-2">
            <Input
              label={t("Schedule on date")}
              type="date"
              value={date}
              min={today}
              required
              onChange={(event) => setDate(event.target.value)}
              hint={t(
                "The optimizer picks the best free hour that day, even outside the campaign window.",
              )}
              className="w-52"
            />
            <Button type="submit" size="md" variant="primary" loading={schedule.isPending}>
              {t("Schedule")}
            </Button>
          </div>
          {schedule.isError ? <FormAlert>{errorMessage(schedule.error)}</FormAlert> : null}
        </form>
      ) : null}
    </>
  );
}

function JobDetails({
  item,
  today,
  viewerZone,
  onClose,
  onMove,
}: {
  item: CalendarJobItem;
  today: string;
  viewerZone: string;
  onClose: () => void;
  onMove: (item: CalendarJobItem, date: string) => void;
}) {
  const toast = useToast();
  const canMove = useCan("publish.reschedule") && isReschedulable(item);
  const canRetry = useCan("publish.retry") && isRetryable(item);
  const canCancel = useCan("publish.cancel") && isCancellable(item);
  const retry = useRetryPublishJob();
  const cancel = useCancelPublishJob();
  const [date, setDate] = useState(item.date);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const time = eventTime(item.scheduledFor, item.timezone, viewerZone);
  const liveUrl = liveUrlOf(item);
  const platform = PLATFORM_LABEL[item.platform];

  function move(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!date || date === item.date) return;
    onClose();
    onMove(item, date);
  }

  return (
    <>
      <dl className="flex flex-col gap-2.5">
        <Fact label={t("Status")}>
          <span className="flex flex-wrap items-center gap-2">
            <PublishMark status={eventStatus(item)} />
            {item.dryRun ? <DryRunTag long /> : null}
          </span>
        </Fact>
        <Fact label={t("Goes out")}>
          <span className="flex flex-col">
            <span>
              {formatDayTimeIn(item.scheduledFor, item.timezone)}{" "}
              <span className="tabular-nums text-xs text-steel">{zoneName(item.timezone)}</span>
            </span>
            {time.viewer ? (
              <span className="text-xs text-steel">
                {t("{time} your time ({timezone})", {
                  time: time.viewer,
                  timezone: zoneName(viewerZone),
                })}
              </span>
            ) : null}
          </span>
        </Fact>
        <Fact label={t("Slot")}>
          <span className="flex flex-col">
            <span>{SLOT_SOURCE_LABEL[item.slotSource]}</span>
            {item.slotReason ? (
              <span className="text-xs leading-relaxed text-steel">
                <UserText>{slotReasonText(item.slotSource, item.slotReason)}</UserText>
              </span>
            ) : null}
          </span>
        </Fact>
        {item.publishedAt ? (
          <Fact label={t("Published")}>{formatDateTime(item.publishedAt)}</Fact>
        ) : null}
      </dl>

      {item.dryRun ? (
        <p className="text-xs leading-relaxed text-steel">
          {rich(
            "Test only: this is checked like a real post, and the link is a dryrun.enmo.marketing address. Nothing is posted to {platform}.",
            { platform },
          )}
        </p>
      ) : null}
      {item.status === "FAILED" && item.lastError ? (
        <FormAlert>{tMessage(item.lastError)}</FormAlert>
      ) : null}

      {liveUrl ? (
        <a
          href={liveUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonClasses("primary", "sm", "self-start")}
        >
          {t("View live post")}
          <span aria-hidden>↗</span>
        </a>
      ) : null}

      {canMove ? (
        <form onSubmit={move} className="flex flex-wrap items-end gap-2">
          <Input
            label={t("Move to date")}
            type="date"
            value={date}
            min={today}
            required
            onChange={(event) => setDate(event.target.value)}
            hint={t("The optimizer picks the best free hour that day.")}
            className="w-52"
          />
          <Button type="submit" size="md" disabled={!date || date === item.date}>
            {t("Move")}
          </Button>
        </form>
      ) : null}

      {canRetry || canCancel ? (
        <div className="flex flex-wrap gap-2">
          {canRetry ? (
            <Button
              size="sm"
              variant="primary"
              loading={retry.isPending}
              onClick={() =>
                retry.mutate(item.id, {
                  onSuccess: () => {
                    toast.success(
                      t("Publishing to {platform} again", { platform }),
                      t("Queued now."),
                    );
                    onClose();
                  },
                  onError: (error) => toast.error(t("Couldn't retry"), errorMessage(error)),
                })
              }
            >
              {t("Retry publish")}
            </Button>
          ) : null}
          {canCancel ? (
            <Button size="sm" variant="danger" onClick={() => setConfirmingCancel(true)}>
              {t("Cancel publish")}
            </Button>
          ) : null}
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmingCancel}
        onClose={() => setConfirmingCancel(false)}
        title={t("Cancel publishing to {platform}?", { platform })}
        description={
          <>
            {rich(
              "{client}'s post won't go out on {platform}. While none of the post is out, editing it and approving it again schedules it anew.",
              { client: <Name>{item.clientName}</Name>, platform },
            )}
          </>
        }
        confirmLabel={t("Cancel publish##confirm")}
        pending={cancel.isPending}
        error={cancel.isError ? errorMessage(cancel.error) : null}
        onConfirm={() =>
          cancel.mutate(item.id, {
            onSuccess: () => {
              setConfirmingCancel(false);
              toast.success(t("Publishing to {platform} cancelled", { platform }));
              onClose();
            },
          })
        }
      />
    </>
  );
}
