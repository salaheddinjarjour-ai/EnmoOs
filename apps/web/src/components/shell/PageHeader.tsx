import type { ReactNode } from "react";
import { cx } from "@/components/ui/cx";
import { TodayEyebrow } from "./TodayEyebrow";

/**
 * Screen title block (style refresh): a small muted eyebrow line, the title large, an optional
 * one-line subtitle, and the actions at the right. Every screen shows it now that the top bar
 * carries the navigation and no longer names the screen. `hidden` marks the main screens that used
 * to hide it; they get today's date as their eyebrow when they pass none.
 */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  meta,
  className,
  hidden = false,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /** Small line under the title (slugs, ids, timestamps). */
  meta?: ReactNode;
  className?: string;
  hidden?: boolean;
}) {
  return (
    <header
      className={cx("mb-7 flex flex-wrap items-end justify-between gap-x-6 gap-y-4", className)}
    >
      <div className="flex min-w-0 flex-col gap-1.5">
        {eyebrow ? (
          <div className="text-xs font-medium text-steel">{eyebrow}</div>
        ) : hidden ? (
          <TodayEyebrow />
        ) : null}
        <h1 className="font-display text-[28px] leading-tight font-semibold tracking-tight text-balance text-paper sm:text-[32px]">
          {title}
        </h1>
        {meta ? <div className="flex flex-wrap items-center gap-2">{meta}</div> : null}
        {description ? (
          <p className="max-w-2xl text-sm leading-relaxed text-pretty text-steel">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}
