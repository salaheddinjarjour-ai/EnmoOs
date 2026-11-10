"use client";

import type { Capability } from "@enmo/shared";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useState } from "react";
import { cx } from "@/components/ui/cx";
import { ToolIcon } from "@/components/ui/NavIcon";
import { contextRail } from "@/lib/context-tools";
import { useCurrentClientId } from "@/lib/current-client";
import { formatNavCount } from "@/lib/nav";
import { usePageToolsValue } from "@/lib/page-tools";
import { HelpDialog } from "./HelpDialog";

/*
 * The right rail: the tools that go with the main destination the person is on (lib/context-tools),
 * each an icon with its name under it, and Help at the foot. It stays in view while the page
 * scrolls. On a phone it is the same rail, narrower; every tool keeps its name and a 44px target.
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

const TOOL_CLASSES =
  "relative flex min-h-12 w-full flex-col items-center justify-center gap-1 rounded-xl px-0.5 py-1.5 text-center text-[10px] leading-tight font-semibold transition-colors duration-200 ease-enmo lg:min-h-14 lg:text-[11px]";

function Rail({ capabilities, counts }: ContextRailProps) {
  const pathname = usePathname();
  const clientId = useCurrentClientId();
  const pageTools = usePageToolsValue();
  const [helpOpen, setHelpOpen] = useState(false);
  const rail = contextRail({ pathname, clientId, capabilities, counts, pageTools });
  if (!rail) return null;

  return (
    <div className="sticky top-[var(--shell-top)] z-20 flex h-[calc(100dvh-var(--shell-top))] w-[4.25rem] shrink-0 flex-col gap-1 overflow-y-auto border-l border-line bg-panel px-1 py-2 [scrollbar-width:none] lg:w-[4.75rem] lg:px-1.5 lg:py-3 [&::-webkit-scrollbar]:hidden">
      {/* Decorative: the nav below carries the same name. The text runs down the rail, in a
          span of its own so the line is as tall as its words and no taller. */}
      <p aria-hidden className="mb-1 hidden shrink-0 justify-center lg:flex">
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
                        className="absolute top-1 right-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-enmo px-1 text-[10px] font-semibold tabular-nums text-on-enmo"
                      >
                        {badge}
                      </span>
                      <span className="sr-only">{`, ${tool.count} waiting on you`}</span>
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
        <span>Help</span>
      </button>
      <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}
