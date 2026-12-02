"use client";

import { t } from "@/i18n";
import type { Capability } from "@enmo/shared";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { cx } from "@/components/ui/cx";
import { ToolIcon } from "@/components/ui/NavIcon";
import { contextRail } from "@/lib/context-tools";
import { useCurrentClientId } from "@/lib/current-client";
import { formatNavCount } from "@/lib/nav";
import { usePageToolsValue } from "@/lib/page-tools";
import { HelpDialog } from "./HelpDialog";

/*
 * The tools that go with the main destination the person is on (lib/context-tools). On a wide
 * window they are the right rail: each an icon with its name under it, Help at the foot, in view
 * while the page scrolls. On a phone a rail would take a fifth of the width, so the same tools are
 * a row of tabs under the header (ContextStrip), and Help is in the bottom bar's More sheet.
 */

interface ContextRailProps {
  capabilities?: readonly Capability[];
  counts?: Readonly<Record<string, number>>;
}

export function ContextRail(props: ContextRailProps) {
  return (
    <Suspense fallback={null}>
      <Rail {...props} />
    </Suspense>
  );
}

/** The same tools on a phone: one row of tabs in the header. Nothing when there is only one. */
export function ContextStrip(props: ContextRailProps) {
  return (
    <Suspense fallback={null}>
      <Strip {...props} />
    </Suspense>
  );
}

function useRail({ capabilities, counts }: ContextRailProps) {
  const pathname = usePathname();
  const clientId = useCurrentClientId();
  const pageTools = usePageToolsValue();
  return contextRail({ pathname, clientId, capabilities, counts, pageTools });
}

function Strip(props: ContextRailProps) {
  const rail = useRail(props);
  const row = useRef<HTMLUListElement>(null);
  const activeId = rail?.tools.find((tool) => tool.active)?.id;

  // The row scrolls when the tools don't fit: keep the open one in view, without moving the page.
  useEffect(() => {
    const list = row.current;
    const active = list?.querySelector<HTMLElement>("[aria-current]");
    if (!list || !active || list.scrollWidth <= list.clientWidth) return;
    list.scrollTo({ left: active.offsetLeft - (list.clientWidth - active.offsetWidth) / 2 });
  }, [activeId]);

  if (!rail || rail.tools.length < 2) return null;
  return (
    // data-tool-strip: the header is this much taller, which --shell-top counts (globals.css).
    <nav aria-label={rail.heading} data-tool-strip className="-mx-4 sm:-mx-6">
      <ul
        ref={row}
        className="scrollbar-none relative flex h-11 items-stretch gap-1 overflow-x-auto overscroll-x-contain px-2 sm:px-4"
      >
        {rail.tools.map((tool) => {
          const badge = formatNavCount(tool.count);
          return (
            <li key={tool.id} className="flex shrink-0">
              <Link
                href={tool.href}
                aria-current={tool.active ? "page" : undefined}
                className={cx(
                  "relative flex items-center gap-1.5 px-2.5 text-sm font-semibold whitespace-nowrap transition-colors duration-200 ease-enmo focus-visible:-outline-offset-2",
                  tool.active
                    ? "text-enmo after:absolute after:inset-x-2.5 after:bottom-0 after:h-0.5 after:rounded-full after:bg-enmo"
                    : "text-steel",
                )}
              >
                {tool.label}
                {badge ? (
                  <>
                    <span
                      aria-hidden
                      className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-enmo px-1 text-[11px] font-semibold tabular-nums text-on-enmo"
                    >
                      {badge}
                    </span>
                    <span className="sr-only">
                      {t(", {count} waiting on you", { count: tool.count })}
                    </span>
                  </>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

const TOOL_CLASSES =
  "relative flex min-h-14 w-full flex-col items-center justify-center gap-1 rounded-xl px-0.5 py-1.5 text-center text-[11px] leading-tight font-semibold transition-colors duration-200 ease-enmo";

function Rail(props: ContextRailProps) {
  const rail = useRail(props);
  const [helpOpen, setHelpOpen] = useState(false);
  if (!rail) return null;

  return (
    <div className="sticky top-[var(--shell-top)] z-20 flex h-[calc(100dvh-var(--shell-top))] w-[4.75rem] shrink-0 scrollbar-none flex-col gap-1 overflow-y-auto border-s border-line bg-panel px-1.5 py-3">
      {/* Decorative: the nav below carries the same name. The text runs down the rail, in a
          span of its own so the line is as tall as its words and no taller. */}
      <p aria-hidden className="mb-1 flex shrink-0 justify-center">
        <span className="text-[10px] font-semibold tracking-[0.14em] text-steel uppercase [writing-mode:vertical-rl]">
          {rail.heading}
        </span>
      </p>
      <nav aria-label={rail.heading}>
        <ul className="flex flex-col gap-1">
          {rail.tools.map((tool) => {
            const badge = formatNavCount(tool.count);
            return (
              <li key={tool.id}>
                <Link
                  href={tool.href}
                  aria-current={tool.active ? "page" : undefined}
                  className={cx(
                    TOOL_CLASSES,
                    tool.active
                      ? "bg-enmo-soft text-enmo"
                      : "text-steel hover:bg-raised hover:text-paper",
                  )}
                >
                  <ToolIcon name={tool.icon} className="size-[18px]" />
                  <span className="max-w-full">{tool.label}</span>
                  {badge ? (
                    <>
                      <span
                        aria-hidden
                        className="absolute top-1 end-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-enmo px-1 text-[10px] font-semibold tabular-nums text-on-enmo"
                      >
                        {badge}
                      </span>
                      <span className="sr-only">
                        {t(", {count} waiting on you", { count: tool.count })}
                      </span>
                    </>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <button
        type="button"
        onClick={() => setHelpOpen(true)}
        className={cx(TOOL_CLASSES, "mt-auto text-steel hover:bg-raised hover:text-paper")}
      >
        <ToolIcon name="help" className="size-[18px]" />
        <span>{t("Help")}</span>
      </button>
      <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}
