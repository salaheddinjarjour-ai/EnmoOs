"use client";

import type { Capability } from "@enmo/shared";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useId, useRef } from "react";
import { Logo } from "@/components/brand/Logo";
import { useCurrentClientId } from "@/lib/current-client";
import { formatNavCount, isNavItemActive, navHref, navSections } from "@/lib/nav";
import { cx } from "./cx";
import { Glyph, NavIcon } from "./NavIcon";

export const SIDEBAR_ID = "primary-sidebar";

export interface SidebarProps {
  /** The session's capabilities (from GET /auth/me); undefined while loading hides gated items. */
  capabilities?: readonly Capability[];
  /** Counts shown on items, keyed by href (e.g. approvals waiting on the viewer). */
  counts?: Readonly<Record<string, number>>;
  mobileOpen?: boolean;
  onMobileClose?: () => void;
}

/*
 * The phone menu (style refresh): from 768px the primary navigation is the pill row in the top
 * bar, so this is only the drawer that the top bar's menu button opens below that width. The same
 * screens, grouped as before, with Integrations and Admin under System. Like the pills, its links
 * open the one-client screens on the client the person is on (lib/current-client).
 */
export function Sidebar({ capabilities, counts, mobileOpen = false, onMobileClose }: SidebarProps) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!mobileOpen) return;
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onMobileClose?.();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen, onMobileClose]);

  const links = { capabilities, counts, onMobileClose };

  return (
    <>
      <div
        aria-hidden
        onClick={onMobileClose}
        className={cx(
          "fixed inset-0 z-40 bg-void/70 backdrop-blur-[2px] transition-opacity duration-300 md:hidden",
          mobileOpen ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      />
      <aside
        id={SIDEBAR_ID}
        className={cx(
          "fixed inset-y-0 left-0 z-50 flex h-dvh w-72 max-w-[85vw] flex-col border-r border-line bg-panel md:hidden",
          "transition-[translate,visibility] duration-300 ease-enmo",
          mobileOpen
            ? "translate-x-0 shadow-[24px_0_80px_-24px_rgb(7_10_8/0.6)]"
            : "invisible -translate-x-full",
        )}
      >
        <div className="flex h-16 shrink-0 items-center justify-between border-b border-line pr-3 pl-5">
          <Link
            href="/command"
            aria-label="ENMO OS home"
            onClick={onMobileClose}
            className="flex items-center gap-2.5 text-paper"
          >
            <Logo className="text-[17px]" />
            <span className="rounded-md border border-line-strong bg-raised px-1.5 py-[3px] text-xs leading-none tabular-nums text-steel">
              OS
            </span>
          </Link>
          <button
            ref={closeRef}
            type="button"
            onClick={onMobileClose}
            aria-label="Close menu"
            className="flex size-9 items-center justify-center rounded-xl text-paper/75 transition-colors hover:bg-raised hover:text-paper"
          >
            <Glyph d="M4 4l8 8M12 4l-8 8" />
          </button>
        </div>
        <nav aria-label="Primary" className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
          {/* Reading the address needs a Suspense boundary; until then the links are bare. */}
          <Suspense fallback={<DrawerLinks {...links} clientId={null} />}>
            <DrawerLinksOnCurrentClient {...links} />
          </Suspense>
        </nav>
      </aside>
    </>
  );
}

interface DrawerLinksProps {
  capabilities?: readonly Capability[];
  counts?: Readonly<Record<string, number>>;
  onMobileClose?: () => void;
}

function DrawerLinksOnCurrentClient(props: DrawerLinksProps) {
  const clientId = useCurrentClientId();
  return <DrawerLinks {...props} clientId={clientId} />;
}

function DrawerLinks({
  capabilities,
  counts,
  onMobileClose,
  clientId,
}: DrawerLinksProps & { clientId: string | null }) {
  const pathname = usePathname();
  const sections = navSections(capabilities);
  return sections.map((section, sectionIndex) => (
    <NavGroup key={section.id} label={section.label} first={sectionIndex === 0}>
      {section.items.map((item) => {
        const active = isNavItemActive(item, pathname);
        const count = counts?.[item.href] ?? 0;
        const badge = formatNavCount(count);
        return (
          <li key={item.href}>
            <Link
              href={navHref(item, clientId)}
              aria-current={active ? "page" : undefined}
              onClick={onMobileClose}
              className={cx(
                "flex h-11 items-center gap-3 rounded-xl border px-3.5 text-[14.5px] font-medium",
                active
                  ? "border-line-strong bg-raised text-paper"
                  : "border-transparent text-steel hover:bg-raised hover:text-paper",
              )}
            >
              <NavIcon name={item.icon} />
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {badge ? (
                <>
                  <span
                    aria-hidden
                    className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-enmo-soft px-1.5 text-xs font-semibold tabular-nums text-enmo"
                  >
                    {badge}
                  </span>
                  <span className="sr-only">{`, ${count} waiting on you`}</span>
                </>
              ) : null}
            </Link>
          </li>
        );
      })}
    </NavGroup>
  ));
}

function NavGroup({
  label,
  first,
  children,
}: {
  label: string;
  first: boolean;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className={first ? "pt-4" : "pt-5"}>
      <p id={id} className="px-3.5 pb-1.5 text-xs font-medium text-steel">
        {label}
      </p>
      <ul className="flex flex-col gap-0.5">{children}</ul>
    </div>
  );
}
