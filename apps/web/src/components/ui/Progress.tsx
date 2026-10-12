import { cx } from "./cx";

/*
 * A thin progress bar. "hero" is the 6px bar on the hero surface (white track, mint fill, from the
 * surface's own variables); "card" is the 4px bar for rows on a card (a hairline track, green fill).
 * Decorative unless `meter` is given, which makes it a labelled role="meter" for assistive tech:
 * use that when the bar is the only place its number appears.
 */

export interface ProgressProps {
  /** Fraction filled, 0 to 1; anything outside is clamped. */
  value: number;
  variant?: "card" | "hero";
  /** Overrides the fill colour, e.g. amber or red when a limit is close. */
  fillClassName?: string;
  meter?: { label: string; now: number; max: number; text: string };
  className?: string;
}

export function Progress({
  value,
  variant = "card",
  fillClassName,
  meter,
  className,
}: ProgressProps) {
  const fraction = Number.isFinite(value) ? Math.min(Math.max(value, 0), 1) : 0;
  const hero = variant === "hero";
  return (
    <span
      {...(meter
        ? {
            role: "meter",
            "aria-label": meter.label,
            "aria-valuemin": 0,
            "aria-valuemax": meter.max,
            "aria-valuenow": meter.now,
            "aria-valuetext": meter.text,
          }
        : { "aria-hidden": true })}
      className={cx(
        "flex w-full overflow-hidden rounded-full",
        hero ? "h-1.5 bg-(--hero-track)" : "h-1 bg-paper/[0.08]",
        className,
      )}
    >
      <span
        className={cx(
          "h-full rounded-full transition-[width] duration-300 ease-enmo",
          fillClassName ?? (hero ? "bg-(--hero-fill)" : "bg-enmo"),
        )}
        style={{ width: `${fraction * 100}%` }}
      />
    </span>
  );
}
