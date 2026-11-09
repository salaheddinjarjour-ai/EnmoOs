"use client";

import type { Capability } from "@enmo/shared";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cx } from "@/components/ui/cx";
import { NavIcon } from "@/components/ui/NavIcon";
import { useCurrentClientId } from "@/lib/current-client";
import {
  activeTab,
  formatNavCount,
  isNavItemActive,
  MAIN_TABS,
  navHref,
  tabCount,
  tabItems,
  tabPrimary,
  type MainTab,
  type NavItem,
} from "@/lib/nav";

/*
 * Primary navigation: the eight main destinations, written out, in one horizontal row at every
 * width: Home, Brief, EnmoLab, Tasks, Calendar, Results, Clients, More. On a phone the row sits under the
 * mark and scrolls sideways; nothing hides behind a menu button. A destination's other screens are
 * its tools in the right rail (shell/ContextRail). "G then a letter" (useNavShortcuts, mounted by
 * the top bar) still opens every screen.
 *
 * The screens that work on one client open on the client the person is on (lib/current-client):
 * from Audit Co's calendar, EnmoLab opens on Audit Co. Reading the address needs a Suspense
 * boundary; until it resolves the tabs point at the bare screens.
 */

interface TopNavProps {
  capabilities?: readonly Capability[];
  /** Counts shown on tabs, keyed by the href of the screen they wait on. */
  counts?: Readonly<Record<string, number>>;
}

export function TopNav(props: TopNavProps) {
  return (
    <Suspense fallback={<Tabs {...props} clientId={null} />}>
      <TabsOnCurrentClient {...props} />
    </Suspense>
  );
}

function TabsOnCurrentClient(props: TopNavProps) {
  const clientId = useCurrentClientId();
  return <Tabs {...props} clientId={clientId} />;
}

const TAB_CLASSES =
  // The ring is drawn inside the tab: the row scrolls sideways on a phone and would clip one
  // drawn around it.
  "relative inline-flex h-11 shrink-0 items-center gap-1.5 px-3 text-sm font-semibold whitespace-nowrap transition-colors duration-200 ease-enmo focus-visible:-outline-offset-2 lg:h-16 lg:px-3.5";
const TAB_ACTIVE =
  "text-enmo after:absolute after:inset-x-2.5 after:bottom-0 after:h-0.5 after:rounded-full after:bg-enmo";
const TAB_IDLE = "text-steel hover:text-paper";

function Tabs({ capabilities, counts, clientId }: TopNavProps & { clientId: string | null }) {
  const pathname = usePathname();
  const current = activeTab(pathname);
  const nav = useRef<HTMLElement>(null);

  // On a phone the row scrolls: keep the tab the person is on in view.
  useEffect(() => {
    const active = nav.current?.querySelector<HTMLElement>("[aria-current]");
    if (!active || !nav.current) return;
    if (nav.current.scrollWidth <= nav.current.clientWidth) return;
    active.scrollIntoView({ block: "nearest", inline: "center" });
  }, [current]);

  return (
    <nav
      ref={nav}
      aria-label="Primary"
      className="order-3 -mx-4 flex min-w-0 grow basis-full items-stretch overflow-x-auto border-t border-line px-1 [scrollbar-width:none] sm:-mx-6 sm:px-3 lg:order-none lg:mx-0 lg:grow-0 lg:basis-auto lg:overflow-visible lg:border-t-0 lg:px-0 [&::-webkit-scrollbar]:hidden"
    >
      {MAIN_TABS.map((tab) => {
        const primary = tabPrimary(tab.id);
        if (!primary) {
          const items = tabItems(tab.id, capabilities);
          return items.length > 0 ? (
            <MoreMenu
              key={tab.id}
              tab={tab}
              items={items}
              clientId={clientId}
              pathname={pathname}
              active={current === tab.id}
            />
          ) : null;
        }
        const active = current === tab.id;
        const count = tabCount(tab.id, counts);
        const badge = formatNavCount(count);
        return (
          <Link
            key={tab.id}
            href={navHref(primary, clientId)}
            data-nav-href={primary.href}
            // "page" on the tab's own screen; "true" on one of its tools (Approvals under EnmoLab).
            aria-current={
              active ? (isNavItemActive(primary, pathname) ? "page" : "true") : undefined
            }
            className={cx(TAB_CLASSES, active ? TAB_ACTIVE : TAB_IDLE)}
          >
            <span>{tab.label}</span>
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
          </Link>
        );
      })}
    </nav>
  );
}

const MENU_WIDTH = 208;
const MENU_MARGIN = 8;

/**
 * More: the screens about the workspace itself (The Team, Developer, Admin). The list is placed
 * against the window, not the row, because the row scrolls sideways on a phone and would clip it.
 */
function MoreMenu({
  tab,
  items,
  clientId,
  pathname,
  active,
}: {
  tab: MainTab;
  items: readonly NavItem[];
  clientId: string | null;
  pathname: string;
  active: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ top: number; left: number } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const position = () => {
      const rect = button.current?.getBoundingClientRect();
      if (!rect) return;
      const left = Math.max(
        MENU_MARGIN,
        Math.min(rect.left, window.innerWidth - MENU_WIDTH - MENU_MARGIN),
      );
      setPlace({ top: rect.bottom + 6, left });
    };
    position();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
    };
  }, [open]);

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
    <div
      ref={root}
      className="flex shrink-0"
      onBlur={(event) => {
        if (!root.current?.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-current={active ? "true" : undefined}
        onClick={() => setOpen((current) => !current)}
        className={cx(TAB_CLASSES, "gap-1", active ? TAB_ACTIVE : TAB_IDLE)}
      >
        {tab.label}
        <span aria-hidden className="text-[10px]">
          ▾
        </span>
      </button>
      {open && place ? (
        <ul
          style={{ top: place.top, left: place.left, width: MENU_WIDTH }}
          className="fixed z-50 flex flex-col gap-0.5 rounded-xl border border-line bg-panel p-1 shadow-lg"
        >
          {items.map((item) => (
            <li key={item.href}>
              <Link
                href={navHref(item, clientId)}
                data-nav-href={item.href}
                aria-current={isNavItemActive(item, pathname) ? "page" : undefined}
                onClick={() => setOpen(false)}
                className="flex min-h-11 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-paper hover:bg-raised"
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
