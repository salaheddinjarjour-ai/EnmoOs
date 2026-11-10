"use client";

import { useCallback, useSyncExternalStore } from "react";

/*
 * Whether a campaign's conversation is folded on its page, remembered per campaign in this
 * browser. Open unless the person folded it. Storage can be missing or throw (private windows,
 * blocked site data): the choice then lasts for this page's lifetime. On the server, and until a
 * choice is read, the conversation is open.
 */

export type Fold = "open" | "folded";

const PREFIX = "enmo.campaign.conversation.";

export function foldKey(campaignId: string): string {
  return `${PREFIX}${campaignId}`;
}

/** What a stored value means: only an explicit "folded" folds the conversation. */
export function foldOf(stored: string | null | undefined): Fold {
  return stored === "folded" ? "folded" : "open";
}

const listeners = new Set<() => void>();
/** Choices storage refused to keep, by key. */
const unsaved = new Map<string, Fold>();

function read(key: string): Fold {
  const mine = unsaved.get(key);
  if (mine) return mine;
  try {
    return foldOf(window.localStorage.getItem(key));
  } catch {
    return "open";
  }
}

function write(key: string, fold: Fold): void {
  try {
    window.localStorage.setItem(key, fold);
    unsaved.delete(key);
  } catch {
    unsaved.set(key, fold);
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // Another tab folding the same conversation.
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key.startsWith(PREFIX)) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

const serverFold = (): Fold => "open";

/** `[open, setOpen]` for one campaign's conversation. */
export function useConversationFold(
  campaignId: string,
): readonly [boolean, (open: boolean) => void] {
  const key = foldKey(campaignId);
  const fold = useSyncExternalStore(subscribe, () => read(key), serverFold);
  const setOpen = useCallback((open: boolean) => write(key, open ? "open" : "folded"), [key]);
  return [fold === "open", setOpen] as const;
}
