"use client";

import type { AlertDto } from "@enmo/shared";
import { useCallback, useSyncExternalStore } from "react";
import { DISMISSED_ALERTS_KEY, parseDismissed, withDismissed } from "./bell-model";

/*
 * The alerts dismissed from the bell in this browser (bell-model.ts): a small list in localStorage
 * that follows other tabs through the storage event. Storage can be missing or throw (private
 * windows, blocked site data); a dismissal then lasts for this page's lifetime.
 */

const listeners = new Set<() => void>();
let fallback: ReadonlySet<string> | null = null;
let cached: { raw: string | null; ids: ReadonlySet<string> } | null = null;
const EMPTY: ReadonlySet<string> = new Set();

function readStored(): ReadonlySet<string> {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(DISMISSED_ALERTS_KEY);
  } catch {
    raw = null;
  }
  // The same Set for the same stored text, so useSyncExternalStore sees a stable snapshot.
  if (!cached || cached.raw !== raw) cached = { raw, ids: new Set(parseDismissed(raw)) };
  return cached.ids;
}

const getSnapshot = (): ReadonlySet<string> => fallback ?? readStored();
const getServerSnapshot = (): ReadonlySet<string> => EMPTY;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== DISMISSED_ALERTS_KEY) return;
    fallback = null;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function write(ids: string[]): void {
  try {
    window.localStorage.setItem(DISMISSED_ALERTS_KEY, JSON.stringify(ids));
    fallback = null;
  } catch {
    fallback = new Set(ids);
  }
  for (const listener of listeners) listener();
}

export function useDismissedAlerts(): {
  dismissed: ReadonlySet<string>;
  /** Hides the alert in this browser; `open` is the list as it stands, to forget spent dismissals. */
  dismiss: (id: string, open: readonly Pick<AlertDto, "id">[]) => void;
} {
  const dismissed = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const dismiss = useCallback((id: string, open: readonly Pick<AlertDto, "id">[]) => {
    write(withDismissed([...getSnapshot()], id, open));
  }, []);
  return { dismissed, dismiss };
}
