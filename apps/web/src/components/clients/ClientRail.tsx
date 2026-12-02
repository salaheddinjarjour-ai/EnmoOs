"use client";

import { t } from "@/i18n";
import type { ClientListItem } from "@enmo/shared";
import { initials } from "@/components/shell/UserMenu";
import { cx } from "@/components/ui/cx";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";

/*
 * The client column shared by the client-first screens (EnmoLab, Brainstorm, Results): "All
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

/**
 * The clients as projects, a column beside the screen on a wide window. A narrow one has the same
 * choice in its header (shell/ProjectBar ClientPicker), so it isn't repeated here.
 */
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
    { id: null, name: t("All clients") },
    ...clients.map((client) => ({
      id: client.id,
      name: client.name,
      ...(countOf ? { count: countOf(client) } : {}),
    })),
  ];
  return (
    <nav aria-label={t("Clients")} className="min-w-0 max-lg:hidden">
      <p className="mb-2 px-2 text-xs font-medium text-steel">{t("Clients")}</p>
      {loading ? (
        <LoadingRegion label={t("Loading clients")}>
          <div className="flex flex-col gap-2">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="h-9 w-full rounded-lg" />
            ))}
          </div>
        </LoadingRegion>
      ) : (
        <ul className="flex flex-col gap-0.5">
          {items.map((item) => {
            const active = item.id === picked;
            return (
              <li key={item.id ?? "all"} className="shrink-0">
                <button
                  type="button"
                  aria-current={active ? "true" : undefined}
                  onClick={() => onPick(item.id)}
                  className={cx(
                    "flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-start text-[13px] transition-colors duration-200",
                    active
                      ? "bg-paper/[0.07] text-paper"
                      : "text-steel hover:bg-paper/[0.04] hover:text-paper",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    {item.id ? (
                      <span
                        aria-hidden
                        className="flex size-6 flex-none items-center justify-center rounded-md bg-paper/[0.08] text-[11px] font-semibold text-paper"
                      >
                        {initials(item.name)}
                      </span>
                    ) : null}
                    <span dir="auto" className="truncate text-app-start">
                      {item.name}
                    </span>
                  </span>
                  {item.count ? (
                    <span className="text-xs tabular-nums text-steel" title={item.count.label}>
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
