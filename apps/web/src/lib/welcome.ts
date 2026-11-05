import { safeNextPath } from "./safe-next-path";

/*
 * The first sign-in prompt as plain rules (full experience plan, milestone 2). A person who has
 * not been through it is sent to /welcome once, from wherever they landed, and the place they
 * were going is kept so "not now" takes them there. The prompt itself, the create-client page it
 * leads to and a client's setup pages are where it sends them, so those are left alone.
 */

export const WELCOME_PATH = "/welcome";
export const NEW_CLIENT_PATH = "/clients/new";

/** A client's guided setup page: /clients/<id>/setup. */
export function setupPath(clientId: string): string {
  return `/clients/${encodeURIComponent(clientId)}/setup`;
}

const SETUP_PAGE = /^\/clients\/[^/]+\/setup$/;

/** Whether a page is part of the prompt's own path, so the redirect must not fire on it. */
export function isWelcomeFlowPath(pathname: string): boolean {
  return pathname === WELCOME_PATH || pathname === NEW_CLIENT_PATH || SETUP_PAGE.test(pathname);
}

/**
 * Where to send a signed-in person who still owes the prompt, or null when they are fine where
 * they are. `current` is the path with its query, kept as `next` unless it is the default landing.
 */
export function welcomeRedirect(
  welcome: boolean,
  pathname: string,
  current: string,
): string | null {
  if (!welcome || isWelcomeFlowPath(pathname)) return null;
  return pathname === "/home" || pathname === "/"
    ? WELCOME_PATH
    : `${WELCOME_PATH}?next=${encodeURIComponent(current)}`;
}

/** Where "not now" (or opening an existing project) leads: the kept `next`, or Home. */
export function afterWelcomePath(next: string | null | undefined, origin: string): string {
  const path = safeNextPath(next, origin);
  // Never back into the prompt.
  return isWelcomeFlowPath(path.split("?")[0] ?? path) ? "/home" : path;
}
