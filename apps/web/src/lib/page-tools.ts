"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { PageTool } from "./context-tools";

/*
 * The tools the open page adds to the right rail (lib/context-tools). A page that shows one thing
 * with parts of its own (a campaign thread: its plan, its agents; a client: its sources, its
 * brand) says so here, the way a page says which client it is on (lib/current-client). The rail
 * reads them; nothing is remembered once the page is gone.
 */

const NONE: readonly PageTool[] = [];
const listeners = new Set<() => void>();
let current: readonly PageTool[] = NONE;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getTools = (): readonly PageTool[] => current;
const getServerTools = (): readonly PageTool[] => NONE;

function setTools(next: readonly PageTool[]): void {
  if (current === next) return;
  current = next;
  for (const listener of listeners) listener();
}

/**
 * Lists `tools` in the rail while the calling page is mounted. Pass a stable value or not: the
 * list is compared by content, so a fresh array with the same tools changes nothing.
 */
export function usePageTools(tools: readonly PageTool[]): void {
  const key = JSON.stringify(tools);
  useEffect(() => {
    const parsed = JSON.parse(key) as PageTool[];
    const mine = parsed.length > 0 ? parsed : NONE;
    setTools(mine);
    // Clear only what this page listed: the next page may already have listed its own.
    return () => {
      if (current === mine) setTools(NONE);
    };
  }, [key]);
}

/** The open page's tools, for the rail. */
export function usePageToolsValue(): readonly PageTool[] {
  return useSyncExternalStore(subscribe, getTools, getServerTools);
}
