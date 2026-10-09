"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { UserMenu } from "@/components/shell/UserMenu";
import { activeNavItem } from "@/lib/nav";
import { SIDEBAR_ID } from "./Sidebar";

/*
 * Top bar of the authenticated shell (UI revision R2): where you are on the left (the sidebar's
 * current screen, and below lg the button that opens the sidebar), the quick links in the middle,
 * then the bell and the account menu. The runtime modes it used to carry as chips (test agents,
 * dry run, …) live on Command Center's System card now, so the bar stays calm.
 */
export function Topbar({
  center,
  children,
  onOpenNav,
  navOpen = false,
}: {
  /** The middle of the bar (the quick links). */
  center?: ReactNode;
  /** Before the account menu (the bell). */
  children?: ReactNode;
  onOpenNav?: () => void;
  navOpen?: boolean;
}) {
  const screen = activeNavItem(usePathname());
  const menuRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(navOpen);

  // Closing the drawer hands focus back to the button that opened it.
  useEffect(() => {
    if (wasOpen.current && !navOpen) menuRef.current?.focus({ preventScroll: true });
    wasOpen.current = navOpen;
  }, [navOpen]);

  return (
    <header className="sticky top-0 z-20 grid h-16 grid-cols-[1fr_auto_1fr] items-center gap-4 border-b border-line bg-void/80 px-4 backdrop-blur-md sm:px-6 lg:px-10">
      <div className="flex min-w-0 items-center gap-3">
        {onOpenNav ? (
          <button
            ref={menuRef}
            type="button"
            onClick={onOpenNav}
            aria-label="Open menu"
            aria-expanded={navOpen}
            aria-controls={SIDEBAR_ID}
            className="-ml-1.5 flex size-9 flex-none items-center justify-center rounded-lg text-paper/70 transition-colors hover:bg-paper/[0.05] hover:text-paper lg:hidden"
          >
            <svg
              aria-hidden
              viewBox="0 0 16 16"
              className="size-[18px]"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.5}
              strokeLinecap="round"
            >
              <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h7" />
            </svg>
          </button>
        ) : null}
        {screen ? (
          <span
            key={screen.href}
            className="animate-fade-in truncate text-[15px] font-medium tracking-[-0.006em] text-paper"
          >
            {screen.label}
          </span>
        ) : null}
      </div>
      <div className="flex justify-center">{center}</div>
      <div className="flex items-center justify-end gap-2">
        {children}
        <UserMenu />
      </div>
    </header>
  );
}
