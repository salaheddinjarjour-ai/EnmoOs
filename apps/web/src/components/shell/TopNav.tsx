"use client";

import type { Capability } from "@enmo/shared";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { cx } from "@/components/ui/cx";
import { NavIcon } from "@/components/ui/NavIcon";
import { useCurrentClientId } from "@/lib/current-client";
import {
  formatNavCount,
  isNavItemActive,
  NAV_CHORD_LEADER,
  navHref,
  visibleNavItems,
  type NavItem,
} from "@/lib/nav";

/*
 * Primary navigation: five places with their names always written out from 1024px up, and the rest
 * under More. Between 768 and 1023px only the current screen keeps its name, and below 768px the
 * drawer (ui/Sidebar) takes over. Admin lives in the account menu, not here. "G then a letter"
 * shortcuts (useNavShortcuts, mounted by the top bar) still open every screen.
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
  const visible = visibleNavItems(capabilities).filter((item) => item.placement !== "menu");
  const items = visible.filter((item) => item.section !== "library");
  const more = visible.filter((item) => item.section === "library");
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
            <span className={active ? undefined : "max-lg:sr-only"}>{item.label}</span>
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
              className="lg:hidden pointer-events-none absolute top-full left-1/2 z-50 mt-2 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-line-strong bg-panel px-2.5 py-1.5 text-[12.5px] font-medium whitespace-nowrap text-paper opacity-0 shadow-[0_12px_32px_-12px_rgb(7_10_8/0.5)] transition-opacity duration-200 group-hover/pill:opacity-100 group-hover/pill:delay-500 group-focus-visible/pill:opacity-100"
            >
              {active ? null : <span>{item.label}</span>}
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
      {more.length > 0 ? <MoreMenu items={more} clientId={clientId} pathname={pathname} /> : null}
    </nav>
  );
}

/** The screens most people never need, one click away and out of the way. */
function MoreMenu({
  items,
  clientId,
  pathname,
}: {
  items: readonly NavItem[];
  clientId: string | null;
  pathname: string;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const active = items.find((item) => isNavItemActive(item, pathname));

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={root} className="relative shrink-0">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className={cx(
          "inline-flex h-9 items-center gap-1 rounded-full border px-3 text-[13px] font-medium transition-colors duration-200",
          active
            ? "border-line-strong bg-raised text-paper"
            : "border-transparent text-steel hover:bg-raised hover:text-paper",
        )}
      >
        {active?.label ?? "More"}
        <span aria-hidden className="text-[10px]">
          ▾
        </span>
      </button>
      {open ? (
        <ul className="absolute top-full left-0 z-50 mt-2 flex w-48 flex-col gap-0.5 rounded-xl border border-line bg-panel p-1 shadow-lg">
          {items.map((item) => (
            <li key={item.href}>
              <Link
                href={navHref(item, clientId)}
                data-nav-href={item.href}
                aria-current={isNavItemActive(item, pathname) ? "page" : undefined}
                onClick={() => setOpen(false)}
                className="flex items-center gap-2 rounded-lg px-3 py-2 text-[13px] font-medium text-paper hover:bg-raised"
              >
                <NavIcon name={item.icon} className="size-4" />
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
