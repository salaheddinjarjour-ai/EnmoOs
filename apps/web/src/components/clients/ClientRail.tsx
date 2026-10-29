"use client";

import type { ClientListItem } from "@enmo/shared";
import { initials } from "@/components/shell/UserMenu";
import { cx } from "@/components/ui/cx";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";

/*
 * The client column shared by the client-first screens (ENMO Lab, Brainstorm, Results): "All
 * clients", then each client. `picked` is the client id in the screen's address, or null for all.
 * A screen may put a number beside each client, and then it counts what that screen holds for the
 * client (the Lab: its takes and footage files), named on hover; a screen with nothing to count
 * (Brainstorm) leaves it out, so no number is read as a count of something else.
 */

/** The number beside a client, and what it counts ("3 takes and 20 footage files"). */
export interface RailCount {
  value: number;
  label: string;
}

/** The clients as projects: a column on wide screens, a scrolling row of chips on phones. */
export function ClientRail({
  clients,
  loading,
  picked,
  onPick,
  countOf,
}: {
  clients: readonly ClientListItem[];
  loading: boolean;
  picked: string | null;
  onPick: (clientId: string | null) => void;
  countOf?: (client: ClientListItem) => RailCount;
}) {
  const items: Array<{ id: string | null; name: string; count?: RailCount }> = [
    { id: null, name: "All clients" },
    ...clients.map((client) => ({
      id: client.id,
      name: client.name,
      ...(countOf ? { count: countOf(client) } : {}),
    })),
  ];
  return (
    <nav aria-label="Clients" className="min-w-0">
      <p className="mb-2 hidden px-2 text-xs font-medium text-steel lg:block">Clients</p>
      {loading ? (
        <LoadingRegion label="Loading clients">
          <div className="flex gap-2 lg:flex-col">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="h-9 w-32 rounded-lg lg:w-full" />
            ))}
          </div>
        </LoadingRegion>
      ) : (
        <ul className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 lg:mx-0 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:px-0">
          {items.map((item) => {
            const active = item.id === picked;
            return (
              <li key={item.id ?? "all"} className="shrink-0">
                <button
                  type="button"
                  aria-current={active ? "true" : undefined}
                  onClick={() => onPick(item.id)}
                  className={cx(
                    "flex w-full items-center justify-between gap-3 rounded-full border px-3.5 py-1.5 text-left text-[13px] transition-colors duration-200 lg:rounded-lg lg:border-transparent lg:px-2.5 lg:py-2",
                    active
                      ? "border-paper/30 bg-paper/[0.07] text-paper"
                      : "border-line text-steel hover:bg-paper/[0.04] hover:text-paper",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    {item.id ? (
                      <span
                        aria-hidden
                        className="hidden size-6 flex-none items-center justify-center rounded-md bg-paper/[0.08] text-[11px] font-semibold text-paper lg:flex"
                      >
                        {initials(item.name)}
                      </span>
                    ) : null}
                    <span className="truncate">{item.name}</span>
                  </span>
                  {item.count ? (
                    <span
                      className="hidden text-xs tabular-nums text-steel lg:inline"
                      title={item.count.label}
                    >
                      {item.count.value}
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </nav>
  );
}
