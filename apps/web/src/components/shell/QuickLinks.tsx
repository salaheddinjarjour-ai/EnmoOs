"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "@/components/ui/cx";
import { formatNavCount } from "@/lib/nav";

/*
 * The top bar's middle (UI revision R2): the few places a day starts from, one click away, in the
 * room the mode chips used to take. Approvals carries the count of what waits on the viewer.
 */

const LINKS = [
  { href: "/brief", label: "New brief" },
  { href: "/lab", label: "ENMO Lab" },
  { href: "/approvals", label: "Approvals" },
  { href: "/calendar", label: "Calendar" },
] as const;

export function QuickLinks({ approvals }: { approvals: number }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Quick links" className="hidden items-center gap-1 md:flex">
      {LINKS.map((link) => {
        const active = pathname === link.href || pathname.startsWith(`${link.href}/`);
        const count = link.href === "/approvals" ? approvals : 0;
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={cx(
              "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition-colors duration-200",
              active
                ? "bg-paper/[0.08] text-paper"
                : "text-steel hover:bg-paper/[0.05] hover:text-paper",
            )}
          >
            {link.href === "/brief" ? (
              <span aria-hidden className="text-enmo">
                +
              </span>
            ) : null}
            {link.label}
            {count > 0 ? (
              <span className="rounded-full bg-enmo/15 px-1.5 py-px text-[11px] tabular-nums text-enmo">
                {formatNavCount(count)}
              </span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
