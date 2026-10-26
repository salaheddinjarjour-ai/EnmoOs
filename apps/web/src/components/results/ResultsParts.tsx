import type { ResultsFigures } from "@enmo/shared";
import type { ReactNode } from "react";
import { formatMeasured, formatRate, formatVsUsual } from "./results-model";

/* The figures both the team's Results screen and the client's report page draw (Phase 2, unit E). */

export function Tile({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note?: string | null;
}) {
  return (
    <div className="rounded-xl border border-line bg-panel/40 px-4 py-3.5">
      <p className="text-xs font-medium text-steel">{label}</p>
      <p className="mt-1 font-display text-2xl font-medium tracking-tight text-paper tabular-nums">
        {value}
      </p>
      {note ? <p className="mt-0.5 text-xs text-steel">{note}</p> : null}
    </div>
  );
}

export interface BreakdownRow {
  key: string;
  label: ReactNode;
  note: string | null;
  figures: ResultsFigures;
}

export function Breakdown({ title, rows }: { title: string; rows: readonly BreakdownRow[] }) {
  return (
    <section aria-label={title} className="min-w-0 rounded-xl border border-line bg-panel/40">
      <h2 className="border-b border-line px-4 py-3 font-display text-base font-medium text-paper">
        {title}
      </h2>
      {/* No minimum width: on a phone every column has to fit the card, so the figure a client
          came for ("Against usual") is never hidden off to the side. */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-steel">
            <tr>
              <th className="px-3 py-2 font-medium sm:px-4">&nbsp;</th>
              <th className="px-1.5 py-2 text-right font-medium sm:px-2">Posts</th>
              <th className="px-1.5 py-2 text-right font-medium sm:px-2">Views</th>
              <th className="px-1.5 py-2 text-right font-medium sm:px-2">Rate</th>
              <th className="px-3 py-2 text-right font-medium sm:px-4">Against usual</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {rows.map((row) => (
              <tr key={row.key} className="border-t border-line">
                <td className="px-3 py-2.5 text-paper sm:px-4">
                  {row.label}
                  {row.note ? <span className="block text-xs text-steel">{row.note}</span> : null}
                </td>
                <td className="px-1.5 py-2.5 text-right text-paper/80 sm:px-2">
                  {row.figures.variants}
                </td>
                <td className="px-1.5 py-2.5 text-right text-paper/80 sm:px-2">
                  {formatMeasured(row.figures.views, row.figures)}
                </td>
                <td className="px-1.5 py-2.5 text-right text-paper/80 sm:px-2">
                  {formatRate(row.figures.engagementRate)}
                </td>
                <td className="px-3 py-2.5 text-right text-paper sm:px-4">
                  {formatVsUsual(row.figures.vsBaseline)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
