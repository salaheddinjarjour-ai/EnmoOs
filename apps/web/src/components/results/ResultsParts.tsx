import { t } from "@/i18n";
import type { ResultsFigures } from "@enmo/shared";
import { Fragment, useId, type ReactNode } from "react";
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

/*
 * A breakdown: one row per platform (or post type) with its four figures. On a phone the name takes
 * a row of its own above the figures, so they fit a 390px screen. Every figure cell names its
 * headers outright (`headers`): its column, and the row's name in both layouts (the one not shown
 * is hidden from screen readers), so a figure is read with what it belongs to either way.
 */
type FigureColumn = "posts" | "views" | "rate" | "usual";

export function Breakdown({ title, rows }: { title: string; rows: readonly BreakdownRow[] }) {
  const base = useId();
  const columnId = (column: FigureColumn) => `${base}-${column}`;
  return (
    <section aria-label={title} className="min-w-0 rounded-xl border border-line bg-panel/40">
      <h2 className="border-b border-line px-4 py-3 font-display text-base font-medium text-paper">
        {title}
      </h2>
      {/* No minimum width: on a phone every column has to fit the card, so the figure a client
          came for ("Against usual") is never hidden off to the side. There the name and its note
          take a line of their own above the four figures, which then fit a 390px screen. */}
      <div className="overflow-x-auto">
        <table className="w-full text-start text-sm">
          <thead className="text-xs text-steel">
            <tr>
              <th className="hidden px-3 py-2 font-medium sm:table-cell sm:px-4">{"\u00a0"}</th>
              <th id={columnId("posts")} className="px-1.5 py-2 text-end font-medium sm:px-2">
                {t("Posts")}
              </th>
              <th id={columnId("views")} className="px-1.5 py-2 text-end font-medium sm:px-2">
                {t("Views")}
              </th>
              <th id={columnId("rate")} className="px-1.5 py-2 text-end font-medium sm:px-2">
                {t("Rate")}
              </th>
              <th id={columnId("usual")} className="px-3 py-2 text-end font-medium sm:px-4">
                {t("Against usual")}
              </th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {rows.map((row, index) => {
              const name = (
                <>
                  {row.label}
                  {row.note ? <span className="block text-xs text-steel">{row.note}</span> : null}
                </>
              );
              const phoneName = `${base}-name-${index}-phone`;
              const wideName = `${base}-name-${index}`;
              const headers = (column: FigureColumn) =>
                `${columnId(column)} ${wideName} ${phoneName}`;
              return (
                <Fragment key={row.key}>
                  <tr className="border-t border-line sm:hidden">
                    <th
                      id={phoneName}
                      colSpan={4}
                      className="px-3 pt-2.5 text-start font-normal text-paper"
                    >
                      {name}
                    </th>
                  </tr>
                  <tr className="border-line sm:border-t">
                    <th
                      id={wideName}
                      scope="row"
                      className="hidden px-3 py-2.5 text-start font-normal text-paper sm:table-cell sm:px-4"
                    >
                      {name}
                    </th>
                    <td
                      headers={headers("posts")}
                      className="px-1.5 pt-1 pb-2.5 text-end text-paper/80 sm:px-2 sm:py-2.5"
                    >
                      {row.figures.variants}
                    </td>
                    <td
                      headers={headers("views")}
                      className="px-1.5 pt-1 pb-2.5 text-end text-paper/80 sm:px-2 sm:py-2.5"
                    >
                      {formatMeasured(row.figures.views, row.figures)}
                    </td>
                    <td
                      headers={headers("rate")}
                      className="px-1.5 pt-1 pb-2.5 text-end text-paper/80 sm:px-2 sm:py-2.5"
                    >
                      {formatRate(row.figures.engagementRate)}
                    </td>
                    <td
                      headers={headers("usual")}
                      className="px-3 pt-1 pb-2.5 text-end text-paper sm:px-4 sm:py-2.5"
                    >
                      {formatVsUsual(row.figures.vsBaseline)}
                    </td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
