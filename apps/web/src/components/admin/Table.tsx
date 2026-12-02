import type { ReactNode, TdHTMLAttributes } from "react";
import { cx } from "@/components/ui/cx";

/*
 * Minimal data-table styling shared by the admin tables. Below 640px the table stacks: each row
 * is a card and each cell a "label · value" line (the label from `Td`'s `label`, drawn with
 * ::before), so nothing sits off the side of a phone and the page never scrolls sideways.
 */

export function TableSection({
  title,
  description,
  children,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="font-display text-lg font-semibold tracking-tight text-paper">{title}</h2>
        {description ? <p className="text-sm text-steel">{description}</p> : null}
      </div>
      <div className="overflow-x-auto rounded-xl border border-line bg-panel">{children}</div>
    </section>
  );
}

/** The table itself: columns from 640px, stacked cards below. */
export const TABLE_CLASS = "w-full text-sm max-sm:block sm:min-w-[46rem]";
/** Column headings: the cards carry each cell's label instead. */
export const THEAD_CLASS = "max-sm:hidden";
export const TBODY_CLASS = "max-sm:block";

export function Th({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <th
      scope="col"
      className={cx(
        "border-b border-line px-4 py-3 text-start text-xs font-normal text-steel",
        className,
      )}
    >
      {children}
    </th>
  );
}

export function Td({
  className,
  label,
  ...props
}: TdHTMLAttributes<HTMLTableCellElement> & {
  /** The column's name, shown before the value when the table is stacked on a phone. */
  label?: string;
}) {
  return (
    <td
      data-label={label}
      className={cx(
        "px-4 py-3.5 align-middle",
        "max-sm:flex max-sm:min-h-9 max-sm:items-center max-sm:justify-between max-sm:gap-4 max-sm:py-1.5",
        label &&
          "max-sm:before:shrink-0 max-sm:before:text-xs max-sm:before:text-steel max-sm:before:content-[attr(data-label)]",
        className,
      )}
      {...props}
    />
  );
}

/** Body row with a divider, none after the last one (tables collapse borders); a card on a phone. */
export const ROW_CLASS =
  "border-b border-line transition-colors duration-200 last:border-b-0 hover:bg-paper/[0.02] max-sm:block max-sm:py-2.5";
