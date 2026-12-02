"use client";

import { t } from "@/i18n";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { Dialog } from "@/components/ui/Dialog";
import { useClients } from "@/hooks/useClients";
import { useSession } from "@/lib/auth";
import { useCurrentClientId } from "@/lib/current-client";
import { isTypingTarget, visibleNavItems } from "@/lib/nav";
import { moveHighlight, paletteEntries, paletteResults, type PaletteEntry } from "@/lib/palette";
import { ShortcutsDialog } from "./ShortcutsDialog";

/*
 * Jump to a client or a screen from the keyboard (operator review, 25 Oct). Someone running many
 * clients switches context dozens of times a day; the screens have had "G then a letter" since the
 * style refresh, but a client could only be found in whichever list the open screen happened to
 * show. Ctrl+K (⌘K) opens this; "?" opens the list of every shortcut, because the chords were
 * only ever shown in a pill's tooltip, which is to say almost never.
 *
 * The ranking and the address each row opens are in lib/palette.ts, where they are unit-tested.
 * The search box mounts only while the palette is open (Dialog mounts its content then), so every
 * opening starts empty and the clients are fetched only when someone actually searches.
 */

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat || event.isComposing) return;
    // Our own dialogs are <dialog open>, so this also stops a second one opening over the first.
    if (document.querySelector("dialog[open]")) return;
    // event.code as well as event.key: with an Arabic layout the K key reports "ن".
    if (
      (event.metaKey || event.ctrlKey) &&
      !event.altKey &&
      (event.key.toLowerCase() === "k" || event.code === "KeyK")
    ) {
      event.preventDefault();
      setOpen(true);
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if ((event.key === "?" || event.key === "؟") && !isTypingTarget(event.target)) {
      event.preventDefault();
      setHelpOpen(true);
    }
  });

  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t("Jump to a client or a screen")}
        title={t("Jump to a client or a screen (Ctrl K)")}
        className="flex size-9 flex-none items-center justify-center rounded-xl pointer-coarse:size-11 text-paper/70 transition-colors hover:bg-raised hover:text-paper"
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
          <circle cx="7" cy="7" r="4.25" />
          <path d="m10.2 10.2 3.3 3.3" />
        </svg>
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        size="md"
        title={t("Jump to")}
        description={t("A client opens on the screen you are on. Type a name, then Enter.")}
      >
        <Suspense fallback={null}>
          <PaletteBody onClose={() => setOpen(false)} />
        </Suspense>
      </Dialog>
      <ShortcutsDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
    </>
  );
}

function PaletteBody({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const clientId = useCurrentClientId();
  const { capabilities } = useSession();
  const clients = useClients();
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = "command-palette-results";

  const entries = useMemo(
    () =>
      paletteEntries({
        clients: clients.data ?? [],
        items: visibleNavItems(capabilities),
        pathname,
        clientId,
      }),
    [clients.data, capabilities, pathname, clientId],
  );
  const results = useMemo(() => paletteResults(query, entries), [query, entries]);
  // The clients can refetch and shrink under an arrowed-down highlight: keep it on a row.
  const active = Math.min(highlight, Math.max(0, results.length - 1));

  // The box takes the caret as it opens; the native dialog would otherwise focus the close button.
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const choose = (entry: PaletteEntry | undefined) => {
    if (!entry) return;
    onClose();
    router.push(entry.href);
  };

  return (
    <>
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-expanded={results.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={results[active] ? `palette-${results[active].id}` : undefined}
        placeholder={t("Search clients and screens")}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setHighlight(0);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setHighlight((current) =>
              moveHighlight(current, event.key === "ArrowDown" ? 1 : -1, results.length),
            );
            return;
          }
          if (event.key === "Enter") {
            event.preventDefault();
            choose(results[active]);
          }
        }}
        className="w-full rounded-xl border border-line-strong bg-raised px-3.5 py-2.5 text-sm text-paper placeholder:text-steel focus:border-enmo focus:outline-none"
      />
      {results.length === 0 ? (
        <p className="px-1 py-6 text-center text-sm text-steel">
          {clients.isLoading
            ? t("Loading the clients…")
            : t("Nothing matches “{query}”.", { query })}
        </p>
      ) : (
        <ul id={listId} role="listbox" aria-label={t("Clients and screens")} className="mt-2">
          {results.map((entry, index) => (
            <li
              key={entry.id}
              id={`palette-${entry.id}`}
              role="option"
              aria-selected={index === active}
            >
              <button
                type="button"
                tabIndex={-1}
                onMouseEnter={() => setHighlight(index)}
                onClick={() => choose(entry)}
                className={`flex w-full items-center justify-between gap-4 rounded-lg px-3 py-2 text-start transition-colors ${
                  index === active ? "bg-raised text-paper" : "text-paper/80 hover:bg-raised"
                }`}
              >
                <span className="min-w-0 truncate text-sm font-medium text-app-start" dir="auto">
                  {entry.label}
                </span>
                <span className="flex-none text-xs whitespace-nowrap text-steel">{entry.hint}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
