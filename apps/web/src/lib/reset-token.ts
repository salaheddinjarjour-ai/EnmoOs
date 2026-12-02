/*
 * The secret of a password reset link: what follows the # in /reset-password#<secret>. It is read
 * once and taken out of the address at the same moment, so it stays out of the browser's history,
 * a screenshot of the address bar and anything that reads the page's URL. It lives in this page's
 * memory until the password is set; a reload asks for the link to be opened again.
 */

/** undefined: the address hasn't been read yet (the server never sees a hash). */
let held: string | null | undefined;
const listeners = new Set<() => void>();

function take(): void {
  const found = window.location.hash.replace(/^#/, "").trim();
  if (!found) {
    held ??= null;
    return;
  }
  held = found;
  window.history.replaceState(null, "", window.location.pathname);
}

/** For useSyncExternalStore: a second link pasted into the same tab only changes the hash. */
export function subscribeResetToken(onChange: () => void): () => void {
  const onHash = () => {
    take();
    for (const listener of listeners) listener();
  };
  listeners.add(onChange);
  window.addEventListener("hashchange", onHash);
  onHash();
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("hashchange", onHash);
  };
}

export const heldResetToken = (): string | null | undefined => held;

/** Once it is used (or refused), there is no reason to keep it. */
export function forgetResetToken(): void {
  held = null;
}
