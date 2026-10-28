import { cx } from "@/components/ui/cx";
import { Skeleton } from "@/components/ui/Skeleton";
import { formatDateTime } from "@/components/ui/time";
import type { VersionEntry } from "./studio-model";

/*
 * Versions: what happened to the deliverable, newest first: each agent's step, each request the
 * team or the client made, approval, going live. Read from the rows that already exist (the
 * campaign's tasks and the post), so there is nothing new to store.
 */

const DOT: Readonly<Record<VersionEntry["kind"], string>> = {
  asked: "bg-amber-300",
  done: "bg-steel",
  stuck: "bg-red-400",
  approved: "bg-enmo",
  live: "bg-enmo",
};

export function VersionsPanel({
  entries,
  loading,
}: {
  entries: readonly VersionEntry[];
  loading: boolean;
}) {
  if (loading && entries.length === 0) {
    return (
      <div aria-busy className="flex flex-col gap-3">
        <Skeleton className="h-4 w-3/4 rounded" />
        <Skeleton className="h-4 w-2/3 rounded" />
        <Skeleton className="h-4 w-1/2 rounded" />
      </div>
    );
  }
  if (entries.length === 0) {
    return (
      <p className="text-sm leading-relaxed text-steel">
        Nothing yet: this is the first version, and the team hasn&apos;t started on it.
      </p>
    );
  }
  return (
    <ol aria-label="Version log" className="flex flex-col">
      {entries.map((entry, index) => (
        <li key={entry.id} className="relative flex gap-3 pb-4">
          {index < entries.length - 1 ? (
            <span aria-hidden className="absolute top-3 left-[3px] bottom-0 w-px bg-line" />
          ) : null}
          <span
            aria-hidden
            className={cx("mt-1.5 size-[7px] shrink-0 rounded-full", DOT[entry.kind])}
          />
          <div className="flex min-w-0 flex-col gap-1">
            <p className="text-sm text-paper/90">{entry.title}</p>
            <p className="tabular-nums text-xs text-steel">{formatDateTime(entry.at)}</p>
            {entry.detail ? (
              <blockquote className="border-l-2 border-paper/20 pl-3 text-sm whitespace-pre-wrap text-paper/80">
                {entry.detail}
              </blockquote>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  );
}
