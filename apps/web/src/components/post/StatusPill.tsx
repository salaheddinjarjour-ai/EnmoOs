import { t } from "@/i18n";
import {
  postPlacement,
  type ActivePostStatus,
  type PostStatus,
  type StatusPill as StatusPillValue,
} from "@enmo/shared";
import { cx } from "@/components/ui/cx";

/*
 * Status pills (MASTER_PLAN §04): rounded, one of the board's stages (PLANNING · PENDING_APPROVAL ·
 * APPROVED · SCHEDULED · LIVE · LEARNED), said in plain words. Anything past human approval gets
 * the green border; LIVE carries the pulsing live dot.
 */

const PILL_LABEL: Readonly<Record<StatusPillValue, string>> = {
  PLANNING: t("In progress"),
  PENDING_APPROVAL: t("Waiting for approval"),
  APPROVED: t("Approved"),
  SCHEDULED: t("Scheduled"),
  LIVE: t("Live"),
  LEARNED: t("Results in"),
};

export interface StatusPillProps {
  pill: StatusPillValue;
  /** Past human approval: green border. */
  approved?: boolean;
  /** The post failed at this stage. */
  failed?: boolean;
  /** Its publishing was only simulated: a stage past publishing must not read as if it went out. */
  notPosted?: boolean;
  className?: string;
}

export function StatusPill({
  pill,
  approved = false,
  failed = false,
  notPosted = false,
  className,
}: StatusPillProps) {
  const simulated = notPosted && (pill === "LIVE" || pill === "LEARNED");
  return (
    <span
      className={cx(
        "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs leading-none font-medium whitespace-nowrap",
        failed
          ? "border-red-400/40 text-red-300"
          : approved
            ? "border-enmo/70 text-paper"
            : "border-line text-steel",
        className,
      )}
    >
      {pill === "LIVE" && !failed && !simulated ? (
        <span aria-hidden className="size-1.5 animate-agent-pulse rounded-full bg-enmo" />
      ) : null}
      {simulated ? t("Not posted (test)") : PILL_LABEL[pill]}
      {failed ? <span className="text-red-300/80"> {t("· Failed")}</span> : null}
    </span>
  );
}

/** Pill for a post, placed by the shared board mapping (FAILED keeps its stage's pill). */
export function PostStatusPill({
  status,
  failedFrom,
  notPosted,
  className,
}: {
  status: PostStatus;
  failedFrom?: ActivePostStatus | null;
  notPosted?: boolean;
  className?: string;
}) {
  const placement = postPlacement(status, failedFrom);
  return (
    <StatusPill
      pill={placement.pill}
      approved={placement.approved}
      failed={placement.failed}
      notPosted={notPosted}
      className={className}
    />
  );
}
