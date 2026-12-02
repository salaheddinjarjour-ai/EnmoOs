"use client";

import { useSyncExternalStore } from "react";

/*
 * Whether the window is narrower than the one-row top bar needs (Tailwind's `lg`): a phone, a
 * small tablet, a narrow window. The shell then puts the main destinations in a bottom bar and the
 * client picker in the header. Most of the layout is CSS; this is for the few places where the two
 * layouts are different elements, so only one of them is ever in the page.
 */

const QUERY = "(width < 64rem)";

function subscribe(onChange: () => void): () => void {
  const media = window.matchMedia(QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

export function useCompact(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false,
  );
}
