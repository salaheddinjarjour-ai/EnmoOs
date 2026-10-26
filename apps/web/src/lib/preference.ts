"use client";

import { useCallback, useSyncExternalStore } from "react";

/*
 * Per-browser view preferences (the sidebar rail, the folded pipeline, the calendar's view):
 * a small choice kept in localStorage that follows other tabs through the storage event. Storage
 * can be missing or throw (private windows, blocked site data); the choice then lasts for this
 * page's lifetime.
 */

export interface Preference<T extends string> {
  /** The stored choice, or the default; the default on the server. */
  use: () => readonly [T, (next: T) => void];
}

export function definePreference<T extends string>(
  key: string,
  values: readonly T[],
  initial: T,
): Preference<T> {
  const listeners = new Set<() => void>();
  let fallback: T | null = null;

  function readStored(): T {
    try {
      const stored = window.localStorage.getItem(key);
      return values.find((value) => value === stored) ?? initial;
    } catch {
      return initial;
    }
  }

  const getSnapshot = (): T => fallback ?? readStored();
  const getServerSnapshot = (): T => initial;

  function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    const onStorage = (event: StorageEvent) => {
      if (event.key !== key) return;
      fallback = null;
      listener();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", onStorage);
    };
  }

  function write(next: T): void {
    try {
      window.localStorage.setItem(key, next);
      fallback = null;
    } catch {
      fallback = next;
    }
    for (const listener of listeners) listener();
  }

  return {
    use() {
      const value = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
      const set = useCallback((next: T) => write(next), []);
      return [value, set] as const;
    },
  };
}
