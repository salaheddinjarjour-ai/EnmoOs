"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { isArabic } from "@/i18n";
import { cx } from "./cx";

/*
 * Pill tabs: the selected one is a raised, bordered pill. WAI-ARIA tabs (automatic activation):
 * arrow keys, Home and End move between tabs, and every
 * panel is labelled by its tab. With `keepMounted`, inactive panels stay in the DOM (hidden) so
 * unsaved drafts survive switching tabs. A row wider than its box scrolls sideways: the cut edge
 * fades so it reads as "more this way", and the active tab is scrolled into view.
 */

export interface TabItem {
  id: string;
  label: ReactNode;
  /** Small trailing marker, e.g. a count or an "unsaved" dot. */
  badge?: ReactNode;
  content: ReactNode;
  /**
   * Off the row on a narrow window, where the header's tool tabs lead to it instead (a client's
   * settings: the header picks the group, this row only the tabs of that group).
   */
  hiddenWhenNarrow?: boolean;
}

export interface TabsProps {
  /** Accessible name of the tab list. */
  label: string;
  items: readonly TabItem[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (id: string) => void;
  keepMounted?: boolean;
  className?: string;
  listClassName?: string;
  panelClassName?: string;
}

/** How much of a cut edge fades, and how much room the active tab keeps from an edge. */
const EDGE_PX = 28;

/** The mask that fades whichever edges hide more tabs. */
function edgeMask(cut: { start: boolean; end: boolean }): string | undefined {
  if (!cut.start && !cut.end) return undefined;
  const from = cut.start ? `transparent, black ${EDGE_PX}px` : "black";
  const to = cut.end ? `black calc(100% - ${EDGE_PX}px), transparent` : "black";
  return `linear-gradient(to ${isArabic() ? "left" : "right"}, ${from}, ${to})`;
}

export function Tabs({
  label,
  items,
  value,
  defaultValue,
  onValueChange,
  keepMounted = false,
  className,
  listClassName,
  panelClassName,
}: TabsProps) {
  const baseId = useId();
  const [uncontrolled, setUncontrolled] = useState(defaultValue ?? items[0]?.id ?? "");
  const requested = value ?? uncontrolled;
  const active = items.some((item) => item.id === requested) ? requested : (items[0]?.id ?? "");
  const listRef = useRef<HTMLDivElement>(null);
  const [cut, setCut] = useState({ start: false, end: false });

  const tabId = (id: string) => `${baseId}-tab-${id}`;
  const panelId = (id: string) => `${baseId}-panel-${id}`;

  // Which edges hide tabs, kept current as the row scrolls or the box resizes.
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const measure = () => {
      // Right to left, scrollLeft runs from 0 at the first tab down to minus the overflow.
      const from = Math.abs(list.scrollLeft);
      const start = from > 1;
      const end = from + list.clientWidth < list.scrollWidth - 1;
      setCut((current) =>
        current.start === start && current.end === end ? current : { start, end },
      );
    };
    measure();
    list.addEventListener("scroll", measure, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(list);
    return () => {
      list.removeEventListener("scroll", measure);
      observer?.disconnect();
    };
  }, [items.length]);

  // The active tab comes into view sideways (the page itself never moves) when it changes.
  useEffect(() => {
    const list = listRef.current;
    const tab = document.getElementById(tabId(active));
    if (!list || !tab || list.scrollWidth <= list.clientWidth) return;
    // The browser stops at either end of the row by itself, in both directions.
    const left = tab.offsetLeft;
    const right = left + tab.offsetWidth;
    if (left < list.scrollLeft + EDGE_PX) {
      list.scrollTo({ left: left - EDGE_PX, behavior: "smooth" });
    } else if (right > list.scrollLeft + list.clientWidth - EDGE_PX) {
      list.scrollTo({ left: right - list.clientWidth + EDGE_PX, behavior: "smooth" });
    }
    // tabId only depends on baseId, which never changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  function select(id: string) {
    if (value === undefined) setUncontrolled(id);
    onValueChange?.(id);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = items.findIndex((item) => item.id === active);
    const last = items.length - 1;
    // The arrow that points at the next tab: left, when the row runs right to left.
    const [forward, back] = isArabic()
      ? (["ArrowLeft", "ArrowRight"] as const)
      : (["ArrowRight", "ArrowLeft"] as const);
    const target = {
      [forward]: index >= last ? 0 : index + 1,
      [back]: index <= 0 ? last : index - 1,
      Home: 0,
      End: last,
    }[event.key];
    const next = target === undefined ? undefined : items[target];
    if (!next) return;
    event.preventDefault();
    select(next.id);
    document.getElementById(tabId(next.id))?.focus();
  }

  const mask = edgeMask(cut);
  // One tab left on the row is no choice: a narrow window then shows none.
  const alone =
    items.filter((item) => !item.hiddenWhenNarrow || item.id === active).length < 2 &&
    items.length > 1;

  return (
    <div className={cx("flex flex-col", className)}>
      <div
        ref={listRef}
        role="tablist"
        aria-label={label}
        onKeyDown={onKeyDown}
        style={mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined}
        className={cx(
          "relative flex scrollbar-none items-center gap-1.5 overflow-x-auto overscroll-x-contain border-b border-line py-2 max-sm:-mx-4 max-sm:gap-1 max-sm:px-4",
          alone && "max-lg:hidden",
          listClassName,
        )}
      >
        {items.map((item) => {
          const selected = item.id === active;
          return (
            <button
              key={item.id}
              id={tabId(item.id)}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={panelId(item.id)}
              tabIndex={selected ? 0 : -1}
              onClick={() => select(item.id)}
              className={cx(
                item.hiddenWhenNarrow && !selected && "max-lg:hidden",
                "relative flex h-9 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors duration-200 ease-enmo pointer-coarse:h-10 max-sm:px-3.5",
                selected
                  ? "border-line-strong bg-raised text-paper"
                  : "border-transparent text-steel hover:bg-raised hover:text-paper",
              )}
            >
              {item.label}
              {item.badge}
            </button>
          );
        })}
      </div>
      {items.map((item) => {
        const selected = item.id === active;
        if (!selected && !keepMounted) return null;
        return (
          <div
            key={item.id}
            id={panelId(item.id)}
            role="tabpanel"
            aria-labelledby={tabId(item.id)}
            hidden={!selected}
            tabIndex={0}
            className={cx(
              "rounded-xl pt-5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-enmo sm:pt-8",
              alone && "max-lg:pt-0",
              panelClassName,
            )}
          >
            {item.content}
          </div>
        );
      })}
    </div>
  );
}
