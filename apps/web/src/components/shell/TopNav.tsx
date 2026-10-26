"use client";

import type { Capability } from "@enmo/shared";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { cx } from "@/components/ui/cx";
import { NavIcon } from "@/components/ui/NavIcon";
import { useCurrentClientId } from "@/lib/current-client";
import {
  formatNavCount,
  isNavItemActive,
  NAV_CHORD_LEADER,
  navHref,
  visibleNavItems,
} from "@/lib/nav";

/*
 * Primary navigation (style refresh): pill tabs in the top bar from 768px up. From 1600px they show
 * icon and label; between 768 and 1599px only the icon (the label stays as the accessible name and
 * appears as a tooltip), except the current screen, which keeps its label. (At 1280 the nine labelled
 * pills ran under the bell and the account menu, and at 1440 the ten did.) Below 768px the drawer
 * (ui/Sidebar) takes over. Admin lives in the account menu, not here. "G then a
 * letter" shortcuts (useNavShortcuts, mounted by the top bar) still open every screen.
 *
 * The screens that work on one client open on the client the person is on (lib/current-client):
 * from Audit Co's calendar, Approvals opens on Audit Co. Reading the address needs a Suspense
 * boundary; until it resolves the pills point at the bare screens.
 */

interface TopNavProps {
  capabilities?: readonly Capability[];
  /** Counts shown on items, keyed by href (e.g. approvals waiting on the viewer). */
  counts?: Readonly<Record<string, number>>;
}

export function TopNav(props: TopNavProps) {
  return (
    <Suspense fallback={<Pills {...props} clientId={null} />}>
      <PillsOnCurrentClient {...props} />
    </Suspense>
  );
}

function PillsOnCurrentClient(props: TopNavProps) {
  const clientId = useCurrentClientId();
  return <Pills {...props} clientId={clientId} />;
}

function Pills({
  capabilities,
  counts,
  clientId,
}: TopNavProps & {
  clientId: string | null;
}) {
  const pathname = usePathname();
  const items = visibleNavItems(capabilities).filter((item) => item.placement !== "menu");
  return (
    <nav aria-label="Primary" className="hidden min-w-0 items-center gap-0.5 md:flex">
      {items.map((item) => {
        const active = isNavItemActive(item, pathname);
        const count = counts?.[item.href] ?? 0;
        const badge = formatNavCount(count);
        return (
          <Link
            key={item.href}
            href={navHref(item, clientId)}
            data-nav-href={item.href}
            aria-current={active ? "page" : undefined}
            className={cx(
              "group/pill relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[13px] font-medium whitespace-nowrap transition-colors duration-200 ease-enmo",
              active
                ? "border-line-strong bg-raised text-paper"
                : "border-transparent text-steel hover:bg-raised hover:text-paper",
            )}
          >
            <NavIcon name={item.icon} className="size-4" />
            <span className={active ? undefined : "max-[1599px]:sr-only"}>{item.label}</span>
            {badge ? (
              <>
                <span
                  key={badge}
                  aria-hidden
                  className="inline-flex h-5 min-w-5 animate-badge-in items-center justify-center rounded-full bg-enmo-soft px-1.5 text-xs font-semibold tabular-nums text-enmo"
                >
                  {badge}
                </span>
                <span className="sr-only">{`, ${count} waiting on you`}</span>
              </>
            ) : null}
            <span
              aria-hidden
              className="pointer-events-none absolute top-full left-1/2 z-50 mt-2 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-line-strong bg-panel px-2.5 py-1.5 text-[12.5px] font-medium whitespace-nowrap text-paper opacity-0 shadow-[0_12px_32px_-12px_rgb(7_10_8/0.5)] transition-opacity duration-200 group-hover/pill:opacity-100 group-hover/pill:delay-500 group-focus-visible/pill:opacity-100"
            >
              {active ? null : <span className="min-[1600px]:hidden">{item.label}</span>}
              <span className="flex items-center gap-0.5">
                {[NAV_CHORD_LEADER, item.shortcut].map((key, index) => (
                  <kbd
                    key={`${key}-${index}`}
                    className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-md border border-line-strong bg-raised px-1 text-xs leading-none font-medium text-steel"
                  >
                    {key}
                  </kbd>
                ))}
              </span>
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
