import type { ReactNode } from "react";
import { cx } from "@/components/ui/cx";

/**
 * Screen title block: eyebrow, display headline, optional description and actions.
 *
 * `hidden` is for the sidebar's own screens, whose name the top bar already shows (UI revision
 * R1): the title stays as the page's one h1 for screen readers, nothing else of the block shows,
 * and any actions keep a slim row of their own.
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
  if (hidden) {
    return (
      <header className={cx(actions ? "mb-6 flex justify-end gap-2" : "contents", className)}>
        <h1 className="sr-only">{title}</h1>
        {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
      </header>
    );
  }
  return (
    <header className={cx("mb-10 flex flex-wrap items-end justify-between gap-6", className)}>
      <div className="flex min-w-0 flex-col gap-3">
        {eyebrow ? <div className="text-xs text-steel font-medium">{eyebrow}</div> : null}
        <h1 className="font-display text-4xl font-medium tracking-tight text-balance text-paper">
          {title}
        </h1>
        {meta ? <div className="flex flex-wrap items-center gap-2">{meta}</div> : null}
        {description ? (
          <p className="max-w-2xl text-[15px] leading-relaxed text-pretty text-steel">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </header>
  );
}
