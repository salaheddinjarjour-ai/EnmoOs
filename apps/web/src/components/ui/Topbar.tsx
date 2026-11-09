"use client";

import type { Capability } from "@enmo/shared";
import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand/Logo";
import { ThemeToggle } from "@/components/shell/ThemeToggle";
import { TopNav } from "@/components/shell/TopNav";
import { UserMenu } from "@/components/shell/UserMenu";
import { useNavShortcuts } from "@/components/shell/useNavShortcuts";
import { visibleNavItems } from "@/lib/nav";

/*
 * The authenticated shell's one top bar: the ENMO OS mark at the left, the eight main destinations
 * (shell/TopNav), then the appearance switch, the bell and the account menu at the right. From
 * 1024px it is one row; below that the destinations wrap onto a second row that scrolls sideways,
 * so they are always in view with their names. Its height is --shell-top (globals.css), which the
 * right rail and the sticky bars inside the screens hang from. It also owns the "G then a letter"
 * keys.
 */
export function Topbar({
  capabilities,
  counts,
  children,
}: {
  capabilities?: readonly Capability[];
  counts?: Readonly<Record<string, number>>;
  /** Before the account menu (the search and the bell). */
  children?: ReactNode;
}) {
  useNavShortcuts({ items: visibleNavItems(capabilities) });

  return (
    <header className="sticky top-0 z-30 flex flex-wrap items-center gap-x-3 border-b border-line bg-void/85 px-4 backdrop-blur-md sm:px-6 lg:flex-nowrap lg:gap-x-4 xl:px-8">
      <Link
        href="/home"
        aria-label="ENMO OS home"
        className="mr-1 flex h-14 shrink-0 items-center gap-2.5 text-paper lg:h-16 xl:mr-3"
      >
        <Logo className="text-[17px]" />
        {/* Left out on the narrowest phones, so the first row never wraps into a third. */}
        <span className="rounded-md border border-line-strong bg-raised px-1.5 py-[3px] text-xs leading-none tabular-nums text-steel max-[359px]:hidden">
          OS
        </span>
      </Link>
      <TopNav capabilities={capabilities} counts={counts} />
      <div className="ml-auto flex h-14 items-center gap-1 lg:h-16">
        <ThemeToggle />
        {children}
        <UserMenu />
      </div>
    </header>
  );
}
