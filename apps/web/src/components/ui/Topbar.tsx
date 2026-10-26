"use client";

import type { Capability } from "@enmo/shared";
import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import { Logo, LogoMark } from "@/components/brand/Logo";
import { ThemeToggle } from "@/components/shell/ThemeToggle";
import { TopNav } from "@/components/shell/TopNav";
import { UserMenu } from "@/components/shell/UserMenu";
import { useNavShortcuts } from "@/components/shell/useNavShortcuts";
import { visibleNavItems } from "@/lib/nav";
import { SIDEBAR_ID } from "./Sidebar";

/*
 * The authenticated shell's one top bar (style refresh): the ENMO OS mark at the left, the primary
 * pill navigation (from 768px; below that the menu button opens the drawer), then the appearance
 * switch, the bell and the account menu at the right. It also owns the "G then a letter" keys, so
 * they work whether the pills or the drawer are showing.
 */
export function Topbar({
  capabilities,
  counts,
  children,
  onOpenNav,
  onCloseNav,
  navOpen = false,
}: {
  capabilities?: readonly Capability[];
  counts?: Readonly<Record<string, number>>;
  /** Before the account menu (the bell). */
  children?: ReactNode;
  onOpenNav?: () => void;
  onCloseNav?: () => void;
  navOpen?: boolean;
}) {
  const menuRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(navOpen);
  useNavShortcuts({ items: visibleNavItems(capabilities), onNavigate: onCloseNav });

  // Closing the drawer hands focus back to the button that opened it.
  useEffect(() => {
    if (wasOpen.current && !navOpen) menuRef.current?.focus({ preventScroll: true });
    wasOpen.current = navOpen;
  }, [navOpen]);

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-void/85 px-4 backdrop-blur-md sm:px-6 xl:px-8">
      {onOpenNav ? (
        <button
          ref={menuRef}
          type="button"
          onClick={onOpenNav}
          aria-label="Open menu"
          aria-expanded={navOpen}
          aria-controls={SIDEBAR_ID}
          className="-ml-1.5 flex size-9 flex-none items-center justify-center rounded-xl text-paper/70 transition-colors hover:bg-raised hover:text-paper md:hidden"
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
      <Link
        href="/command"
        aria-label="ENMO OS home"
        className="mr-1 flex shrink-0 items-center text-paper xl:mr-3"
      >
        <span className="flex items-center gap-2.5 max-lg:hidden">
          <Logo className="text-[17px]" />
          <span className="rounded-md border border-line-strong bg-raised px-1.5 py-[3px] text-xs leading-none tabular-nums text-steel">
            OS
          </span>
        </span>
        <LogoMark className="text-[18px] lg:hidden" />
      </Link>
      <TopNav capabilities={capabilities} counts={counts} />
      <div className="ml-auto flex items-center gap-1">
        <ThemeToggle />
        {children}
        <UserMenu />
      </div>
    </header>
  );
}
