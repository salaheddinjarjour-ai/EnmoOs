import { cx } from "@/components/ui/cx";
import { STATE_MARK, type CalendarState } from "./calendar-model";

/*
 * The mark a calendar state draws (calendar-model STATE_MARK), on a chip and on its legend sample
 * alike, and the colour of the state's word on a chip. A dot or a ring for most states; a clock
 * for Scheduled and a crossed-out circle for Not posted (test), so those two read apart at a
 * glance even in a month cell. `data-mark` names it, so a test can tell a chip's mark from its
 * sample's.
 */

/** The colour of a state's word on a chip. */
export const STATE_WORD: Readonly<Record<CalendarState, string>> = {
  planned: "text-steel",
  suggested: "text-amber-200",
  scheduled: "text-steel",
  working: "text-paper/85",
  live: "text-paper",
  "not-posted": "text-steel",
  failed: "text-red-300",
  cancelled: "text-steel",
};

export function CalendarStateMark({
  state,
  className,
}: {
  state: CalendarState;
  className?: string;
}) {
  const mark = STATE_MARK[state];
  if (mark === null) return null;
  switch (mark.shape) {
    case "dot":
    case "ring":
      return (
        <span
          aria-hidden
          data-mark={state}
          className={cx(
            "block size-1.5 shrink-0 rounded-full",
            mark.shape === "ring" && "border",
            mark.tone,
            className,
          )}
        />
      );
    case "clock":
    case "crossed":
      return (
        <svg
          aria-hidden
          data-mark={state}
          viewBox="0 0 12 12"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={cx("block size-2.5 shrink-0", mark.tone, className)}
        >
          <circle cx="6" cy="6" r="4.75" />
          {mark.shape === "clock" ? (
            // The hands at a quarter past: a time is set.
            <path d="M6 3.25V6h2.25" />
          ) : (
            // Crossed out: the time came, and nothing was posted.
            <path d="M2.6 9.4 9.4 2.6" />
          )}
        </svg>
      );
  }
}
