"use client";

import { t } from "@/i18n";
import { useId, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { FormAlert } from "@/components/ui/Field";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { errorMessage } from "@/lib/api";

/* The few pieces the campaign's Plan, Agents and Activity views share. */

/** A view's title under the campaign's header, with a short note beside it. */
export function ViewTitle({
  id,
  title,
  note,
  children,
}: {
  id: string;
  title: ReactNode;
  /** A badge or a line beside the title. */
  note?: ReactNode;
  /** The sentence under the title. */
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2
          id={id}
          className="font-display text-xl font-semibold tracking-tight text-paper sm:text-2xl"
        >
          {title}
        </h2>
        {note}
      </div>
      {children ? <p className="max-w-2xl text-sm leading-relaxed text-steel">{children}</p> : null}
    </div>
  );
}

const NOTE_TONE = {
  neutral: "border-line bg-raised text-paper",
  positive: "border-enmo/20 bg-enmo-soft text-enmo",
  warning: "border-amber-400/20 bg-amber-400/12 text-amber-200",
} as const;

/** A badge's colours on a line that may wrap: a note too long for a pill on a phone. */
export function Note({
  tone = "neutral",
  children,
}: {
  tone?: keyof typeof NOTE_TONE;
  children: ReactNode;
}) {
  return (
    <p
      className={cx(
        "max-w-full rounded-xl border px-3 py-1.5 text-xs leading-snug font-medium",
        NOTE_TONE[tone],
      )}
    >
      {children}
    </p>
  );
}

/** A titled card. */
export function Panel({
  title,
  aside,
  className,
  children,
}: {
  title: ReactNode;
  aside?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className={cx(
        "flex min-w-0 flex-col gap-3 rounded-2xl border border-line bg-panel px-4 py-4 card-shadow sm:px-5",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <h3 id={id} className="font-display text-base font-semibold tracking-tight text-paper">
          {title}
        </h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** A plain "nothing here" card: what is missing, and why, in a sentence. */
export function Nothing({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-2xl border border-dashed border-line-strong px-5 py-8 text-center">
      <p className="font-display text-base font-semibold tracking-tight text-paper">{title}</p>
      {children ? (
        <p className="mx-auto max-w-md text-sm leading-relaxed text-steel">{children}</p>
      ) : null}
    </div>
  );
}

export function ViewLoading({ label }: { label: string }) {
  return (
    <LoadingRegion label={label}>
      <div className="flex flex-col gap-4">
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-40 w-full rounded-2xl" />
        <Skeleton className="h-28 w-full rounded-2xl" />
      </div>
    </LoadingRegion>
  );
}

export function ViewFailed({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-start gap-4">
      <FormAlert>{errorMessage(error)}</FormAlert>
      <Button size="sm" onClick={onRetry}>
        {t("Try again")}
      </Button>
    </div>
  );
}
