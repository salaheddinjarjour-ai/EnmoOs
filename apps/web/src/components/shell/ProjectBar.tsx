"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useId } from "react";
import { useClients } from "@/hooks/useClients";
import { clientSwitchHref, needsClient, showsClientBar } from "@/lib/context-tools";
import { useCurrentClientId, useShownClientId } from "@/lib/current-client";
import { activeNavItem } from "@/lib/nav";
import { initials } from "./UserMenu";

/*
 * The client bar under the top bar: which client the person is working for, and the one place to
 * change it. It is on every screen that works on a client (Home, Brief, EnmoLab, Calendar,
 * Results and their tools) and on the client's own pages. Picking another client keeps the screen
 * and swaps the client (lib/context-tools clientSwitchHref); "All clients" clears it.
 *
 * The picker is the browser's own <select>, laid over the name: a phone gets its native wheel, a
 * keyboard gets type-ahead, and a screen reader gets a labelled combobox, with nothing to build.
 */

export function ProjectBar() {
  return (
    <Suspense fallback={null}>
      <Bar />
    </Suspense>
  );
}

const ALL = "";

function Bar() {
  const pathname = usePathname();
  const router = useRouter();
  const search = useSearchParams();
  const chosenId = useCurrentClientId();
  // The client the screen shows when none was chosen (Results' first client): named here, not
  // carried to other screens.
  const shownId = useShownClientId();
  const clientId = chosenId ?? shownId;
  const clients = useClients();
  const selectId = useId();

  if (!showsClientBar(pathname)) return null;

  const screen = activeNavItem(pathname);
  const options = clients.data ?? [];
  const current = options.find((client) => client.id === clientId);
  const oneClientOnly = needsClient(pathname);
  const name = current?.name ?? (clientId && clients.isLoading ? "…" : "All clients");

  return (
    <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line bg-panel px-4 py-1.5 sm:px-6 xl:px-8">
      <div className="flex min-w-0 items-center gap-2.5">
        <label htmlFor={selectId} className="sr-only">
          Client
        </label>
        <div className="relative flex min-h-11 min-w-0 items-center gap-2.5 rounded-xl py-1 pr-2 pl-1 transition-colors hover:bg-raised has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-enmo">
          <span
            aria-hidden
            className="grid size-8 flex-none place-items-center rounded-full bg-enmo-soft text-xs font-semibold text-enmo"
          >
            {current ? initials(current.name) || "·" : "All"}
          </span>
          <span
            dir="auto"
            className="min-w-0 truncate font-display text-[15px] font-semibold text-paper text-left"
          >
            {name}
          </span>
          <span aria-hidden className="text-[10px] text-steel">
            ▾
          </span>
          <select
            id={selectId}
            value={current ? current.id : ALL}
            onChange={(event) => {
              const picked = event.target.value || null;
              // Let go of the picker: the keyboard goes back to the page ("G then a letter", "?"),
              // and further arrow keys can't walk through the clients one navigation at a time.
              event.target.blur();
              router.push(clientSwitchHref(pathname, picked, search));
            }}
            className="absolute inset-0 size-full cursor-pointer appearance-none opacity-0"
          >
            {oneClientOnly && current ? null : <option value={ALL}>All clients</option>}
            {options.map((client) => (
              <option key={client.id} value={client.id}>
                {client.name}
              </option>
            ))}
          </select>
        </div>
        {screen ? (
          <span className="flex min-w-0 items-center gap-2.5 text-sm text-steel">
            <span aria-hidden>/</span>
            <span className="truncate font-medium">{screen.label}</span>
          </span>
        ) : null}
      </div>
      {current ? (
        <span className="hidden text-xs font-medium text-steel sm:block">{current.timezone}</span>
      ) : null}
    </div>
  );
}
