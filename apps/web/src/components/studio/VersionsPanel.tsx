import { t } from "@/i18n";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { Skeleton } from "@/components/ui/Skeleton";
import { formatDateTime } from "@/components/ui/time";
import type { VersionEntry } from "./studio-model";

/*
 * Versions: what happened to the deliverable, newest first: each agent's step, each request the
 * team or the client made, each cut saved from the Studio (with Restore, which saves that version
 * again as the newest), approval, going live. Read from the rows that already exist (the
 * campaign's tasks, the post and its variants' recorded cuts), so there is nothing new to store.
 */

const DOT: Readonly<Record<VersionEntry["kind"], string>> = {
  asked: "bg-amber-300",
  done: "bg-steel",
  stuck: "bg-red-400",
  approved: "bg-enmo",
  live: "bg-enmo",
  cut: "bg-paper",
};

export function VersionsPanel({
  entries,
  loading,
  canRestore = false,
  restoring = false,
  onRestore,
}: {
  entries: readonly VersionEntry[];
  loading: boolean;
  /** Whether a recorded cut may be restored now (the post is editable and nothing is unsaved). */
  canRestore?: boolean;
  restoring?: boolean;
  onRestore?: (versionId: string) => void;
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
        {t("Nothing yet: this is the first version, and the team hasn't started on it.")}
      </p>
    );
  }
  return (
    <ol aria-label={t("Version log")} className="flex flex-col">
      {entries.map((entry, index) => (
        <li key={entry.id} className="relative flex gap-3 pb-4">
          {index < entries.length - 1 ? (
            <span aria-hidden className="absolute top-3 start-[3px] bottom-0 w-px bg-line" />
          ) : null}
          <span
            aria-hidden
            className={cx("mt-1.5 size-[7px] shrink-0 rounded-full", DOT[entry.kind])}
          />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm text-paper/90">
                {entry.cut ? (
                  <span className="me-1.5 rounded bg-paper/[0.08] px-1.5 py-0.5 text-xs font-semibold tabular-nums">
                    v{entry.cut.version}
                  </span>
                ) : null}
                {entry.title}
              </p>
              {entry.cut ? (
                entry.cut.current ? (
                  <span className="shrink-0 rounded-full bg-enmo-soft px-2 py-0.5 text-xs font-medium text-enmo">
                    {t("Current##version")}
                  </span>
                ) : onRestore ? (
                  <Button
                    size="sm"
                    disabled={!canRestore}
                    loading={restoring}
                    onClick={() => onRestore(entry.cut!.id)}
                    aria-label={t("Restore version {version}", { version: entry.cut.version })}
                  >
                    {t("Restore")}
                  </Button>
                ) : null
              ) : null}
            </div>
            <p className="tabular-nums text-xs text-steel">{formatDateTime(entry.at)}</p>
            {entry.detail ? (
              <blockquote
                dir="auto"
                className="border-s-2 border-paper/20 ps-3 text-sm whitespace-pre-wrap text-paper/80"
              >
                {entry.detail}
              </blockquote>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  );
}
