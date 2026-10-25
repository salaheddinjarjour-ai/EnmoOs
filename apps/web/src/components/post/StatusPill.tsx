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
  PLANNING: "In progress",
  PENDING_APPROVAL: "Waiting for approval",
  APPROVED: "Approved",
  SCHEDULED: "Scheduled",
  LIVE: "Live",
  LEARNED: "Results in",
};

export interface StatusPillProps {
  pill: StatusPillValue;
  /** Past human approval: green border. */
  approved?: boolean;
  /** The post failed at this stage. */
  failed?: boolean;
  className?: string;
}

export function StatusPill({ pill, approved = false, failed = false, className }: StatusPillProps) {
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
      {pill === "LIVE" && !failed ? (
        <span aria-hidden className="size-1.5 animate-agent-pulse rounded-full bg-enmo" />
      ) : null}
      {PILL_LABEL[pill]}
      {failed ? <span className="text-red-300/80"> · Failed</span> : null}
    </span>
  );
}

/** Pill for a post, placed by the shared board mapping (FAILED keeps its stage's pill). */
export function PostStatusPill({
  status,
  failedFrom,
  className,
}: {
  status: PostStatus;
  failedFrom?: ActivePostStatus | null;
  className?: string;
}) {
  const placement = postPlacement(status, failedFrom);
  return (
    <StatusPill
      pill={placement.pill}
      approved={placement.approved}
      failed={placement.failed}
      className={className}
    />
  );
}
