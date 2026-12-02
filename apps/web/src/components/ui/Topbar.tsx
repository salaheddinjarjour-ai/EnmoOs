"use client";

import { t } from "@/i18n";
import type { Capability } from "@enmo/shared";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { Logo } from "@/components/brand/Logo";
import { ContextStrip } from "@/components/shell/ContextRail";
import { ClientPicker } from "@/components/shell/ProjectBar";
import { ThemeToggle } from "@/components/shell/ThemeToggle";
import { TopNav } from "@/components/shell/TopNav";
import { UserMenu } from "@/components/shell/UserMenu";
import { useNavShortcuts } from "@/components/shell/useNavShortcuts";
import { showsClientBar } from "@/lib/context-tools";
import { visibleNavItems } from "@/lib/nav";
import { cx } from "./cx";

/*
 * The authenticated shell's one top bar. From 1024px it is one row: the ENMO OS mark, the main
 * destinations (shell/TopNav), then the appearance switch, the search, the bell and the account
 * menu. Narrower (`compact`), the destinations are the bar at the bottom of the window
 * (shell/TabBar), so this row holds the client picker, or the mark on a screen that isn't about one
 * client, and the buttons; under it, the open destination's tools as tabs. Its height is
 * --shell-top (globals.css), which the right rail and the sticky bars inside the screens hang from.
 * It also owns the "G then a letter" keys.
 */
export function Topbar({
  capabilities,
  counts,
  compact = false,
  children,
}: {
  capabilities?: readonly Capability[];
  counts?: Readonly<Record<string, number>>;
  /** The phone's header: no destinations, the client picker in the row. */
  compact?: boolean;
  /** Before the account menu (the search and the bell). */
  children?: ReactNode;
}) {
  useNavShortcuts({ items: visibleNavItems(capabilities) });

  const pathname = usePathname();

  if (compact) {
    return (
      <header className="sticky top-0 z-30 border-b border-line bg-panel px-4 pt-[var(--safe-top)] sm:px-6 print:hidden">
        <div className="flex h-14 items-center justify-between gap-2">
          {showsClientBar(pathname) ? (
            <div className="-ms-1 flex min-w-0 items-center">
              <Suspense fallback={null}>
                <ClientPicker />
              </Suspense>
            </div>
          ) : (
            <HomeLink />
          )}
          <div className="-me-1 flex flex-none items-center gap-0.5">
            {children}
            <UserMenu compact />
          </div>
        </div>
        <ContextStrip capabilities={capabilities} counts={counts} />
      </header>
    );
  }

  return (
    <header className="sticky top-0 z-30 flex items-center gap-x-4 border-b border-line bg-void/85 px-6 backdrop-blur-md xl:px-8 print:hidden">
      <HomeLink className="me-1 xl:me-3" />
      <TopNav capabilities={capabilities} counts={counts} />
      <div className="ms-auto flex h-16 items-center gap-1">
        <ThemeToggle />
        {children}
        <UserMenu />
      </div>
    </header>
  );
}

function HomeLink({ className }: { className?: string }) {
  return (
    <Link
      href="/home"
      aria-label={t("ENMO OS home")}
      className={cx("flex h-14 shrink-0 items-center gap-2.5 text-paper lg:h-16", className)}
    >
      <Logo className="text-[17px]" />
      <span className="rounded-md border border-line-strong bg-raised px-1.5 py-[3px] text-xs leading-none tabular-nums text-steel">
        {t("OS")}
      </span>
    </Link>
  );
}
