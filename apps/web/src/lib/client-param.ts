/*
 * The current client in the address (final review X-1, X-5). Every screen that works on one client
 * names it the same way, `?client=<id>`, and the navigation carries it from screen to screen. The
 * older `?clientId=` is still read, so links written before the change (bookmarks, the API's
 * alerts, tests) keep working.
 */

export const CLIENT_PARAM = "client";
export const LEGACY_CLIENT_PARAM = "clientId";

/** The client an address names: `?client=` first, the older `?clientId=` as an alias; blank is none. */
export function clientIdFromParams(params: { get(name: string): string | null }): string | null {
  return params.get(CLIENT_PARAM) || params.get(LEGACY_CLIENT_PARAM) || null;
}

/**
 * The client an address names, when it is one of the active clients (`active`, the clients list;
 * null or undefined while it loads, when the address is taken at its word). A client archived or
 * gone since the link was made (an old bookmark, a page of an archived client) names none: the
 * navigation doesn't carry it on, and a screen shows every client (or its first) instead of an
 * empty page filtered to it.
 */
export function activeClientId(
  requested: string | null,
  active: readonly { id: string }[] | null | undefined,
): string | null {
  if (!requested || !active) return requested;
  return active.some((client) => client.id === requested) ? requested : null;
}

/**
 * What to make of the client an address names, against the clients list (cached for a while, so a
 * client made a moment ago elsewhere may not be on it yet): "keep" it (none named, the list still
 * loading, or the client is on it), "recheck" (missing: fetch the list again once), or "drop"
 * (missing from the list fetched again for it, `recheckedFor`: archived or gone).
 */
export function clientCheck(
  requested: string | null,
  active: readonly { id: string }[] | null | undefined,
  recheckedFor: string | null,
): "keep" | "recheck" | "drop" {
  if (requested === null || activeClientId(requested, active) !== null) return "keep";
  return recheckedFor === requested ? "drop" : "recheck";
}

/** A search (without its "?") less the client it names under either name: "?rest", or "". */
export function withoutClient(search: string): string {
  const params = new URLSearchParams(search);
  params.delete(CLIENT_PARAM);
  params.delete(LEGACY_CLIENT_PARAM);
  const rest = params.toString();
  return rest ? `?${rest}` : "";
}

/** The client whose own page a pathname is (`/clients/<id>` and its tabs), else null. */
export function clientIdFromPathname(pathname: string): string | null {
  const match = /^\/clients\/([^/?#]+)/.exec(pathname);
  // /clients/new is the create-a-client page, not a client.
  if (!match?.[1] || match[1] === "new") return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

/** `?client=<id>`, or "" for no client: the search of a screen's address. */
export function clientSearch(clientId: string | null | undefined): string {
  return clientId ? `?${CLIENT_PARAM}=${encodeURIComponent(clientId)}` : "";
}

/**
 * `href` with the client carried along as `?client=`: added to its search, replacing a client it
 * already names under either name. With no client, `href` as it was.
 */
export function withClient(href: string, clientId: string | null | undefined): string {
  if (!clientId) return href;
  const hashAt = href.indexOf("#");
  const hash = hashAt === -1 ? "" : href.slice(hashAt);
  const beforeHash = hashAt === -1 ? href : href.slice(0, hashAt);
  const queryAt = beforeHash.indexOf("?");
  const path = queryAt === -1 ? beforeHash : beforeHash.slice(0, queryAt);
  const params = new URLSearchParams(queryAt === -1 ? "" : beforeHash.slice(queryAt + 1));
  params.delete(CLIENT_PARAM);
  params.delete(LEGACY_CLIENT_PARAM);
  params.set(CLIENT_PARAM, clientId);
  return `${path}?${params.toString()}${hash}`;
}
