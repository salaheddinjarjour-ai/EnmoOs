"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { useClients } from "@/hooks/useClients";
import { activeClientId, clientIdFromParams, clientIdFromPathname } from "./client-param";

/*
 * The client the person is on right now (final review X-1), for the navigation to carry along:
 * the one the address names (`?client=`, or the older `?clientId=`), the one whose own page is
 * open (`/clients/<id>`), or the one a screen has told us about because its address can't (a
 * campaign thread at `/brief/<campaignId>`: the thread's client, once loaded). Nothing is
 * remembered across screens on purpose: a screen showing every client hands on no client, so
 * "All clients" stays a real choice. Only an active client is handed on (activeClientId): one
 * archived or gone since the address was made would open the next screen filtered to nothing.
 */

const listeners = new Set<() => void>();
let pageClient: string | null = null;
/** The active clients as last loaded, for currentClientIdNow; null until they are. */
let activeClients: readonly { id: string }[] | null = null;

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

/**
 * The current client's id, or null when the screen is about every client (or none). Reads the
 * address with useSearchParams, so the caller sits under a Suspense boundary (as every screen
 * that reads its address does).
 */
export function useCurrentClientId(): string | null {
  const pathname = usePathname();
  const params = useSearchParams();
  const announced = useSyncExternalStore(subscribe, getPageClient, getServerPageClient);
  const clients = useClients();
  useEffect(() => {
    activeClients = clients.data ?? null;
  }, [clients.data]);
  return activeClientId(
    clientIdFromParams(params) ?? clientIdFromPathname(pathname) ?? announced,
    clients.data,
  );
}

/** The same, read once from the window inside an event handler (the keyboard chords). */
export function currentClientIdNow(): string | null {
  if (typeof window === "undefined") return activeClientId(pageClient, activeClients);
  return activeClientId(
    clientIdFromParams(new URLSearchParams(window.location.search)) ??
      clientIdFromPathname(window.location.pathname) ??
      pageClient,
    activeClients,
  );
}
