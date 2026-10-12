import type { ReactNode } from "react";
import { cx } from "./cx";

/*
 * Small tinted label for roles, states and modes: a soft background of the tone, text in the tone.
 * "positive" is the only green tone and is meant for success / live / connected states; "muted" is
 * an outline; everything else stays neutral.
 */

export type BadgeTone = "neutral" | "muted" | "positive" | "warning" | "negative";

const TONES: Record<BadgeTone, string> = {
  neutral: "border-line bg-raised text-paper",
  muted: "border-line-strong text-steel",
  positive: "border-enmo/20 bg-enmo-soft text-enmo",
  warning: "border-amber-400/20 bg-amber-400/12 text-amber-200",
  negative: "border-red-400/20 bg-red-500/12 text-red-300",
};

export function Badge({
  tone = "neutral",
  dot = false,
  title,
  className,
  children,
}: {
  tone?: BadgeTone;
  dot?: boolean;
  title?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      title={title}
      className={cx(
        "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs leading-none font-medium",
        TONES[tone],
        className,
      )}
    >
      {dot ? <span aria-hidden className="size-1.5 rounded-full bg-current" /> : null}
      {children}
    </span>
  );
}
