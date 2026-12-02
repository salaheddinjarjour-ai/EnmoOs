"use client";

import { t } from "@/i18n";
import type { Capability } from "@enmo/shared";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { cx } from "@/components/ui/cx";
import { Dialog } from "@/components/ui/Dialog";
import { NavIcon, ToolIcon } from "@/components/ui/NavIcon";
import { useCurrentClientId } from "@/lib/current-client";
import {
  activeTab,
  formatNavCount,
  isNavItemActive,
  navHref,
  phoneNav,
  tabCount,
  type NavItem,
} from "@/lib/nav";
import { HelpDialog } from "./HelpDialog";

/*
 * The phone's primary navigation: a bar at the bottom of the window, where a thumb reaches, with
 * the first four destinations and More. More opens a sheet with every other place, the screens
 * about the workspace, and Help. The same model as the desktop tabs (lib/nav phoneNav), so a place
 * added there appears here too.
 *
 * The bar steps aside while the on-screen keyboard is up (globals.css, data-keyboard): the space
 * belongs to what is being typed.
 */

interface TabBarProps {
  capabilities?: readonly Capability[];
  counts?: Readonly<Record<string, number>>;
}

export function TabBar(props: TabBarProps) {
  return (
    <Suspense fallback={<Bar {...props} clientId={null} />}>
      <BarOnCurrentClient {...props} />
    </Suspense>
  );
}

function BarOnCurrentClient(props: TabBarProps) {
  const clientId = useCurrentClientId();
  return <Bar {...props} clientId={clientId} />;
}

/** Taller than any browser bar sliding in or out, shorter than every on-screen keyboard. */
const KEYBOARD_MIN_PX = 160;

/**
 * Marks <html data-keyboard> while the on-screen keyboard is up. No browser says so directly, but
 * the visible part of the window gets that much shorter than it was at the same width; iOS shrinks
 * only the visual viewport and Android the page too, so it is compared with the tallest seen.
 */
function useKeyboardMark() {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    let width = 0;
    let tallest = 0;
    const measure = () => {
      // Zoomed in, the visible part is small for another reason.
      if (viewport.scale > 1.05) return;
      if (Math.abs(viewport.width - width) > 1) {
        width = viewport.width;
        tallest = 0;
      }
      tallest = Math.max(tallest, viewport.height);
      root.toggleAttribute("data-keyboard", tallest - viewport.height > KEYBOARD_MIN_PX);
    };
    measure();
    viewport.addEventListener("resize", measure);
    return () => {
      viewport.removeEventListener("resize", measure);
      root.removeAttribute("data-keyboard");
    };
  }, []);
}

const ITEM =
  "relative flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] leading-none font-semibold transition-colors duration-150 ease-enmo focus-visible:-outline-offset-4";
/** The soft pill behind the icon of the place the person is on. */
const PILL =
  "flex h-7 w-13 items-center justify-center rounded-full transition-colors duration-200 ease-enmo";

function Count({ count }: { count: number }) {
  const badge = formatNavCount(count);
  if (!badge) return null;
  return (
    <>
      <span
        key={badge}
        aria-hidden
        className="absolute top-1 start-1/2 ms-1.5 inline-flex h-4 min-w-4 animate-badge-in items-center justify-center rounded-full bg-enmo px-1 text-[10px] font-semibold tabular-nums text-on-enmo ring-2 ring-panel"
      >
        {badge}
      </span>
      <span className="sr-only">{t(", {count} waiting on you", { count })}</span>
    </>
  );
}

function Bar({ capabilities, counts, clientId }: TabBarProps & { clientId: string | null }) {
  const pathname = usePathname();
  const current = activeTab(pathname);
  const { bar, places, workspace } = phoneNav(capabilities);
  useKeyboardMark();
  const [moreOpen, setMoreOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const inMore = current !== undefined && !bar.some(({ tab }) => tab.id === current);
  const moreCount = places.reduce((sum, { tab }) => sum + tabCount(tab.id, counts), 0);

  return (
    <>
      <nav
        aria-label={t("Primary##navigation")}
        data-tab-bar
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-panel pb-[var(--safe-bottom)] print:hidden"
      >
        <div className="mx-auto flex max-w-xl items-stretch px-1">
          {bar.map(({ tab, screen }) => {
            const active = current === tab.id;
            return (
              <Link
                key={tab.id}
                href={navHref(screen, clientId)}
                data-nav-href={screen.href}
                aria-current={
                  active ? (isNavItemActive(screen, pathname) ? "page" : "true") : undefined
                }
                className={cx(ITEM, active ? "text-enmo" : "text-steel")}
              >
                <span className={cx(PILL, active && "bg-enmo-soft")}>
                  <NavIcon name={screen.icon} className="size-5" />
                </span>
                <span>{tab.label}</span>
                <Count count={tabCount(tab.id, counts)} />
              </Link>
            );
          })}
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={moreOpen}
            aria-current={inMore ? "true" : undefined}
            onClick={() => setMoreOpen(true)}
            className={cx(ITEM, inMore ? "text-enmo" : "text-steel")}
          >
            <span className={cx(PILL, inMore && "bg-enmo-soft")}>
              <ToolIcon name="more" className="size-5" />
            </span>
            <span>{t("More")}</span>
            <Count count={moreCount} />
          </button>
        </div>
      </nav>

      <Dialog open={moreOpen} onClose={() => setMoreOpen(false)} title={t("More")}>
        <nav aria-label={t("More places")} className="flex flex-col gap-5">
          <ul className="grid grid-cols-2 gap-2">
            {places.map(({ tab, screen }) => (
              <li key={tab.id}>
                <Place
                  item={screen}
                  label={tab.label}
                  href={navHref(screen, clientId)}
                  active={isNavItemActive(screen, pathname)}
                  onNavigate={() => setMoreOpen(false)}
                />
              </li>
            ))}
          </ul>
          <div className="flex flex-col gap-2">
            <p className="px-1 text-xs font-medium text-steel">{t("Workspace")}</p>
            <ul className="grid grid-cols-2 gap-2">
              {workspace.map((item) => (
                <li key={item.href}>
                  <Place
                    item={item}
                    label={item.label}
                    href={item.href}
                    active={isNavItemActive(item, pathname)}
                    onNavigate={() => setMoreOpen(false)}
                  />
                </li>
              ))}
              <li>
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    setHelpOpen(true);
                  }}
                  className={cx(PLACE, "w-full border-line bg-raised text-paper")}
                >
                  <ToolIcon name="help" className="size-5 shrink-0 text-steel" />
                  {t("Help")}
                </button>
              </li>
            </ul>
          </div>
        </nav>
      </Dialog>
      <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
    </>
  );
}

const PLACE =
  "flex min-h-14 items-center gap-3 rounded-2xl border px-3.5 text-start text-[15px] font-medium transition-colors duration-150";

function Place({
  item,
  label,
  href,
  active,
  onNavigate,
}: {
  item: NavItem;
  label: string;
  href: string;
  active: boolean;
  onNavigate: () => void;
}) {
  return (
    <Link
      href={href}
      data-nav-href={item.href}
      aria-current={active ? "page" : undefined}
      onClick={onNavigate}
      className={cx(
        PLACE,
        active ? "border-enmo/30 bg-enmo-soft text-enmo" : "border-line bg-raised text-paper",
      )}
    >
      <NavIcon
        name={item.icon}
        className={cx("size-5 shrink-0", active ? "text-enmo" : "text-steel")}
      />
      {label}
    </Link>
  );
}
