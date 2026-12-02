import { t } from "@/i18n";
import type { PostPlatformPublishDto, PublishStatus } from "@enmo/shared";
import { formatDayTimeIn } from "@/components/calendar/zoned-time";

/*
 * How a post's publishing reads (PostDto.publishing, one entry per platform): the word for each
 * job state, and the line a card or the drawer shows per platform. A PUBLISHED job reads Live
 * (MASTER_PLAN §04 pills). The words are sentence case like the status pills beside them (final
 * review X-4: a card read "Scheduled · SCHEDULED · DRY RUN"). Pure, so it is unit-tested.
 */

export type PublishTone =
  | "planned"
  /** A time the Publisher suggested, not approved yet (milestone 7): never "scheduled". */
  | "suggested"
  | "waiting"
  | "working"
  | "live"
  | "failed"
  | "cancelled";

export interface PublishMarkStatus {
  /** The state as a word, in the pills' sentence case. */
  label: string;
  tone: PublishTone;
}

export function publishMark(status: PublishStatus): PublishMarkStatus {
  switch (status) {
    case "SCHEDULED":
      return { label: t("Scheduled"), tone: "waiting" };
    case "QUEUED":
      return { label: t("Queued"), tone: "working" };
    case "PUBLISHING":
      return { label: t("Publishing##state"), tone: "working" };
    case "PUBLISHED":
      return { label: t("Live"), tone: "live" };
    case "FAILED":
      return { label: t("Failed##publishing"), tone: "failed" };
    case "CANCELLED":
      return { label: t("Cancelled"), tone: "cancelled" };
  }
}

/** Every publish job of the post is a dry run: it was checked and simulated, and posted nowhere. */
export function onlyDryRun(entries: readonly PostPlatformPublishDto[]): boolean {
  const jobs = entries.filter((entry) => entry.status !== null);
  return jobs.length > 0 && jobs.every((entry) => entry.dryRun === true);
}

/** Whether any platform of the post has a publish job, or a time waiting for approval, yet. */
export function hasPublishing(entries: readonly PostPlatformPublishDto[]): boolean {
  return entries.some((entry) => entry.status !== null || entry.suggestedFor !== null);
}

export interface PublishLine {
  mark: PublishMarkStatus;
  /** When it goes (or went) out, in `timeZone`: "Thu 1 Oct, 19:00". */
  when: string | null;
  liveUrl: string | null;
  dryRun: boolean;
  error: string | null;
}

export function publishLine(entry: PostPlatformPublishDto, timeZone: string): PublishLine {
  // A time waiting for a manager in the publishing plan (milestone 7) is suggested, not scheduled;
  // it replaces a cancelled job's word, since it says what happens next.
  if (entry.suggestedFor !== null && (entry.status === null || entry.status === "CANCELLED")) {
    return {
      mark: { label: t("Time suggested"), tone: "suggested" },
      when: formatDayTimeIn(entry.suggestedFor, timeZone),
      liveUrl: null,
      dryRun: false,
      error: null,
    };
  }
  if (entry.status === null) {
    return {
      mark: { label: t("Not scheduled"), tone: "planned" },
      when: null,
      liveUrl: null,
      dryRun: false,
      error: null,
    };
  }
  const at = entry.status === "PUBLISHED" ? entry.publishedAt : entry.scheduledFor;
  return {
    mark:
      entry.status === "PUBLISHED" && entry.dryRun === true
        ? { label: t("Not posted (test)"), tone: "waiting" }
        : publishMark(entry.status),
    when: at && entry.status !== "CANCELLED" ? formatDayTimeIn(at, timeZone) : null,
    // A dry run's link goes nowhere: nothing was posted.
    liveUrl: entry.status === "PUBLISHED" && entry.dryRun !== true ? entry.liveUrl : null,
    dryRun: entry.dryRun === true,
    error: entry.status === "FAILED" ? entry.lastError : null,
  };
}
