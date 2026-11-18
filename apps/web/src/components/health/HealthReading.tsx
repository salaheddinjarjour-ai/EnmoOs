import { Badge } from "@/components/ui/Badge";
import { cx } from "@/components/ui/cx";
import type { HealthReading as Reading } from "./health-model";

/*
 * What a playbook says about something that stopped: its words, then whether pressing Retry can
 * work and what Retry costs. Drawn the same on Developer's Health tab and on a campaign's stopped
 * step, so both say the same thing about the same stop. Every sentence is the API's; nothing is
 * added here.
 */
export function HealthReading({ reading, className }: { reading: Reading; className?: string }) {
  if (reading.explanation === null && reading.verdict === null) return null;
  return (
    <div className={cx("flex flex-col gap-2", className)}>
      {reading.explanation ? (
        <p className="text-sm leading-relaxed text-paper/80">{reading.explanation}</p>
      ) : null}
      {reading.verdict ? (
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs leading-relaxed text-steel">
          <Badge tone={reading.verdict.tone}>{reading.verdict.label}</Badge>
          {reading.retryNote ? <span className="min-w-0">{reading.retryNote}</span> : null}
        </p>
      ) : null}
    </div>
  );
}
