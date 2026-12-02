import { t } from "@/i18n";
import { DryRunTag } from "@/components/post/PublishStatus";
import { cx } from "@/components/ui/cx";
import { useScrollsSideways } from "@/hooks/useScrollsSideways";
import { CALENDAR_LEGEND, STATE_SURFACE } from "./calendar-model";
import { CalendarStateMark } from "./CalendarStateMark";

/*
 * What each look on the calendar means (milestone 7): a small sample of each chip beside its name,
 * with what it means on hover and for screen readers. A sample draws its state with the chip's own
 * surface and mark (STATE_SURFACE, CalendarStateMark), so the month shows exactly what the legend
 * does: dashed and empty (planned), dashed amber with a ring (suggested), solid with a clock
 * (scheduled), a green dot (live), a crossed-out circle on a raised ground (not posted), a red dot
 * (failed), and the "Test" tag every test run wears. Each sample carries its state in `data-state`,
 * as each chip does.
 */

export function CalendarLegend({ className }: { className?: string }) {
  const [row, scrolls] = useScrollsSideways<HTMLUListElement>();
  return (
    <ul
      ref={row}
      tabIndex={scrolls ? 0 : undefined}
      aria-label={t("What the calendar shows")}
      // One line on a phone, swiped sideways, so the month still starts near the top.
      className={cx("relative chip-row gap-x-4 gap-y-2 max-sm:whitespace-nowrap", className)}
    >
      {CALENDAR_LEGEND.map((entry) => (
        <li key={entry.id} title={entry.note} className="flex items-center gap-1.5">
          {entry.id === "test-tag" ? (
            <DryRunTag />
          ) : (
            <span
              aria-hidden
              data-state={entry.id}
              className={cx(
                "inline-flex h-4 w-6 items-center justify-center rounded border",
                STATE_SURFACE[entry.id],
              )}
            >
              <CalendarStateMark state={entry.id} />
            </span>
          )}
          <span className="text-xs text-paper/85">
            {entry.id === "test-tag" ? entry.note : entry.label}
          </span>
          {entry.id === "test-tag" ? null : <span className="sr-only">: {entry.note}</span>}
        </li>
      ))}
    </ul>
  );
}
