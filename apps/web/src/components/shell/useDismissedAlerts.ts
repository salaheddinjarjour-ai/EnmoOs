"use client";

import type { AlertDto } from "@enmo/shared";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import {
  DISMISSED_ALERTS_KEY,
  dismissalKey,
  dismissedAlertsKey,
  parseDismissed,
  prunedDismissed,
  withDismissed,
} from "./bell-model";

/*
 * The alerts the signed-in person dismissed from the bell in this browser (bell-model.ts): a small
 * list in localStorage under their own key, following other tabs through the storage event, and
 * pruned to the open alerts on every fetch, so an alert that goes and comes back shows again.
 * Storage can be missing or throw (private windows, blocked site data); a dismissal then lasts for
 * this page's lifetime.
 */

const listeners = new Set<() => void>();
const fallback = new Map<string, ReadonlySet<string>>();
let cached: { storageKey: string; raw: string | null; keys: ReadonlySet<string> } | null = null;
const EMPTY: ReadonlySet<string> = new Set();

function readStored(storageKey: string): ReadonlySet<string> {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(storageKey);
  } catch {
    raw = null;
  }
  // The same Set for the same stored text, so useSyncExternalStore sees a stable snapshot.
  if (!cached || cached.storageKey !== storageKey || cached.raw !== raw) {
    cached = { storageKey, raw, keys: new Set(parseDismissed(raw)) };
  }
  return cached.keys;
}

const snapshotOf = (storageKey: string): ReadonlySet<string> =>
  fallback.get(storageKey) ?? readStored(storageKey);
const getServerSnapshot = (): ReadonlySet<string> => EMPTY;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (!event.key?.startsWith(DISMISSED_ALERTS_KEY)) return;
    fallback.delete(event.key);
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function write(storageKey: string, keys: string[]): void {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(keys));
    fallback.delete(storageKey);
  } catch {
    fallback.set(storageKey, new Set(keys));
  }
  for (const listener of listeners) listener();
}

/**
 * `userId`'s dismissals in this browser; `open` is the API's open alerts as last fetched (undefined
 * until they are), against which the list is pruned.
 */
export function useDismissedAlerts(
  userId: string,
  open: readonly AlertDto[] | undefined,
): {
  dismissed: ReadonlySet<string>;
  /** Hides this occurrence of the alert in this browser, for this person. */
  dismiss: (alert: AlertDto) => void;
} {
  const storageKey = dismissedAlertsKey(userId);
  const getSnapshot = useCallback(() => snapshotOf(storageKey), [storageKey]);
  const dismissed = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  // Each fetch forgets the dismissals of alerts that are no longer open.
  useEffect(() => {
    if (!open) return;
    const pruned = prunedDismissed([...snapshotOf(storageKey)], open);
    if (pruned) write(storageKey, pruned);
  }, [open, storageKey]);

  const dismiss = useCallback(
    (alert: AlertDto) => {
      write(
        storageKey,
        withDismissed([...snapshotOf(storageKey)], dismissalKey(alert), open ?? [alert]),
      );
    },
    [open, storageKey],
  );
  return { dismissed, dismiss };
}
