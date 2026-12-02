import { t } from "@/i18n";
import { cx } from "@/components/ui/cx";
import { diffLines, diffSummary } from "./diff";

/*
 * What changed in a rewritten note: the lines side by side with the ones that stayed, added lines
 * in green, removed ones struck through. Every line is rendered as text (no HTML from the note).
 */

export function LineDiff({
  before,
  after,
  className,
}: {
  before: string;
  after: string;
  className?: string;
}) {
  const lines = diffLines(before, after);
  const summary = diffSummary(lines);
  return (
    <div className={cx("flex flex-col gap-1.5", className)}>
      {summary ? <p className="text-xs tabular-nums text-steel">{summary}</p> : null}
      <ul className="flex flex-col gap-1 text-sm leading-relaxed">
        {lines.map((line, index) => (
          <li
            key={`${index}-${line.kind}`}
            className={cx(
              "flex gap-2 rounded-md px-2 py-0.5",
              line.kind === "added" && "bg-enmo-soft text-paper",
              line.kind === "removed" && "text-steel line-through decoration-red-400/60",
              line.kind === "same" && "text-steel",
            )}
          >
            <span aria-hidden className="w-3 shrink-0 font-mono text-xs">
              {line.kind === "added" ? "+" : line.kind === "removed" ? "−" : ""}
            </span>
            <span className="sr-only">
              {line.kind === "added" ? t("Added: ") : line.kind === "removed" ? t("Removed: ") : ""}
            </span>
            <span dir="auto" className="min-w-0 text-app-start">
              {line.text.replace(/^- /, "")}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
