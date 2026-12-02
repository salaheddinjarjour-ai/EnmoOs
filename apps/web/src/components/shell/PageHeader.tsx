import type { ReactNode } from "react";
import { cx } from "@/components/ui/cx";
import { TodayEyebrow } from "./TodayEyebrow";

/**
 * Screen title block (style refresh): a small muted eyebrow line, the title large, an optional
 * one-line subtitle, and the actions at the right. Every screen shows it now that the top bar
 * carries the navigation and no longer names the screen. `hidden` marks the main screens that used
 * to hide it; they get today's date as their eyebrow when they pass none.
 *
 * On a phone it is compact, so the screen's own content starts near the top: no date (the phone
 * shows it), a smaller title with the main action beside it when both fit, the subtitle under them.
 */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  meta,
  className,
  hidden = false,
  wideActions = false,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /** Small line under the title (slugs, ids, timestamps). */
  meta?: ReactNode;
  className?: string;
  hidden?: boolean;
  /** More than one button: on a phone they go under the subtitle instead of beside the title. */
  wideActions?: boolean;
}) {
  return (
    <header
      className={cx(
        "mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 sm:mb-7",
        "lg:grid lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end lg:gap-x-6 lg:gap-y-1.5",
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 basis-40 flex-col gap-1.5">
        {eyebrow ? (
          <div className="text-xs font-medium text-steel">{eyebrow}</div>
        ) : hidden ? (
          <div className="max-sm:hidden">
            <TodayEyebrow />
          </div>
        ) : null}
        <h1 className="font-display text-2xl leading-tight font-semibold tracking-tight text-balance text-paper sm:text-[32px]">
          {title}
        </h1>
        {meta ? <div className="flex flex-wrap items-center gap-2">{meta}</div> : null}
      </div>
      {actions ? (
        <div
          className={cx(
            "flex max-w-full flex-wrap items-center gap-2 lg:col-start-2 lg:row-span-2 lg:row-start-1",
            wideActions && "max-sm:order-last max-sm:w-full",
          )}
        >
          {actions}
        </div>
      ) : null}
      {description ? (
        <p className="-mt-1 max-w-2xl basis-full text-sm leading-relaxed text-pretty text-steel lg:col-start-1 lg:mt-0">
          {description}
        </p>
      ) : null}
    </header>
  );
}
