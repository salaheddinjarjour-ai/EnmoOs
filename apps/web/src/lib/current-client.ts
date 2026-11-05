"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useClients } from "@/hooks/useClients";
import { clientCheck, clientIdFromParams, clientIdFromPathname } from "./client-param";

/*
 * The client the person is on right now (final review X-1), for the navigation to carry along:
 * the one the address names (`?client=`, or the older `?clientId=`), the one whose own page is
 * open (`/clients/<id>`), or the one a screen has told us about because its address can't (a
 * campaign thread at `/brief/<campaignId>`: the thread's client, once loaded). Nothing is
 * remembered across screens on purpose: a screen showing every client hands on no client, so
 * "All clients" stays a real choice. Only an active client is handed on (useStaleClient): one
 * archived or gone since the address was made would open the next screen filtered to nothing.
 */

const listeners = new Set<() => void>();
let pageClient: string | null = null;
/** Clients the clients list, fetched again for them, showed archived or gone (for currentClientIdNow). */
const staleClients = new Set<string>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getPageClient = (): string | null => pageClient;
const getServerPageClient = (): null => null;

function setPageClient(next: string | null): void {
  if (pageClient === next) return;
  pageClient = next;
  for (const listener of listeners) listener();
}

/**
 * A screen whose client isn't in its address says which one it is on (null when it has none or
 * it is unmounting). The thread's sidebar does this for `/brief/<campaignId>`.
 */
export function usePageClient(clientId: string | null | undefined): void {
  useEffect(() => {
    setPageClient(clientId ?? null);
    return () => setPageClient(null);
  }, [clientId]);
}

/*
 * A client a screen shows though nobody chose it: Results always shows one client, so with none
 * named it shows the first; Brief works on the only client when there is just one. The client bar
 * names that client, so the page and the bar agree, but it is not handed on to other screens:
 * opening Results must not turn the Calendar into one client's calendar.
 */
let shownClient: string | null = null;
const getShownClient = (): string | null => shownClient;

function setShownClient(next: string | null): void {
  if (shownClient === next) return;
  shownClient = next;
  for (const listener of listeners) listener();
}

/** A screen says which client it is showing by default (null when none, or on unmount). */
export function useShownClient(clientId: string | null | undefined): void {
  useEffect(() => {
    setShownClient(clientId ?? null);
    return () => setShownClient(null);
  }, [clientId]);
}

/** The client the open screen shows by default, for the client bar only. */
export function useShownClientId(): string | null {
  return useSyncExternalStore(subscribe, getShownClient, getServerPageClient);
}

/**
 * Whether the client an address names is archived or gone (clientCheck): missing from the cached
 * clients list, the list is fetched again once, and only a client the fresh list lacks too is
 * stale. False while that is being checked, so a client made a moment ago keeps its filter.
 */
export function useStaleClient(requested: string | null): boolean {
  const clients = useClients();
  const [recheckedFor, setRecheckedFor] = useState<string | null>(null);
  const check = clientCheck(requested, clients.data, recheckedFor);
  const { refetch } = clients;
  useEffect(() => {
    if (check !== "recheck" || requested === null) return;
    let live = true;
    void refetch({ cancelRefetch: false }).then(() => {
      if (live) setRecheckedFor(requested);
    });
    return () => {
      live = false;
    };
  }, [check, requested, refetch]);
  const stale = check === "drop";
  useEffect(() => {
    if (stale && requested !== null) staleClients.add(requested);
  }, [stale, requested]);
  return stale;
}

/**
 * The current client's id, or null when the screen is about every client (or none). Reads the
 * address with useSearchParams, so the caller sits under a Suspense boundary (as every screen
 * that reads its address does).
 */
export function useCurrentClientId(): string | null {
  const pathname = usePathname();
  const params = useSearchParams();
  const announced = useSyncExternalStore(subscribe, getPageClient, getServerPageClient);
  const named = clientIdFromParams(params) ?? clientIdFromPathname(pathname) ?? announced;
  return useStaleClient(named) ? null : named;
}

/** The same, read once from the window inside an event handler (the keyboard chords). */
export function currentClientIdNow(): string | null {
  const named =
    typeof window === "undefined"
      ? pageClient
      : (clientIdFromParams(new URLSearchParams(window.location.search)) ??
        clientIdFromPathname(window.location.pathname) ??
        pageClient);
  return named !== null && staleClients.has(named) ? null : named;
}
