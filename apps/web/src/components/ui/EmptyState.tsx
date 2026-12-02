import type { ReactNode } from "react";
import { cx } from "./cx";

/*
 * Cinematic, never apologetic (MASTER_PLAN §04). One green call to action at most: pass it as
 * `action`; anything secondary goes in `children` and stays neutral.
 */

export interface EmptyStateProps {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  /** Decorative lead-in above the title (e.g. the idle Arsenal). */
  visual?: ReactNode;
  children?: ReactNode;
  className?: string;
  headingLevel?: "h1" | "h2" | "h3";
}

export function EmptyState({
  eyebrow,
  title,
  description,
  action,
  visual,
  children,
  className,
  headingLevel: Heading = "h2",
}: EmptyStateProps) {
  return (
    <section
      className={cx(
        "relative isolate flex flex-col items-center overflow-hidden rounded-2xl border border-line bg-panel/40 px-5 py-12 text-center card-shadow sm:px-8 sm:py-20",
        className,
      )}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 -top-40 -z-10 mx-auto h-80 max-w-2xl rounded-full bg-[radial-gradient(closest-side,var(--color-enmo-soft),transparent)]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-12 bottom-0 -z-10 h-px bg-linear-to-r from-transparent via-enmo/30 to-transparent"
      />
      {visual ? <div className="mb-10">{visual}</div> : null}
      {eyebrow ? <p className="mb-4 text-xs text-steel font-medium">{eyebrow}</p> : null}
      <Heading className="max-w-2xl font-display text-2xl font-semibold tracking-tight text-balance text-paper sm:text-4xl">
        {title}
      </Heading>
      {description ? (
        <p className="mt-3 max-w-xl text-[15px] sm:mt-4 leading-relaxed text-pretty text-steel">
          {description}
        </p>
      ) : null}
      {action ? <div className="mt-6 sm:mt-9">{action}</div> : null}
      {children ? <div className="mt-5 text-sm text-steel">{children}</div> : null}
    </section>
  );
}
