"use client";

import { useSyncExternalStore } from "react";

/*
 * The window's width, for the few places where two layouts are different elements or different
 * drawings, so only one of them is ever in the page. Everything else is CSS.
 */

/** Narrower than the one-row top bar needs (Tailwind's `lg`): the shell is the phone's. */
const COMPACT = "(width < 64rem)";
/** A phone held upright (Tailwind's `sm`): dialogs are sheets. */
const PHONE = "(width < 40rem)";

function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

export const useCompact = (): boolean => useMedia(COMPACT);
export const usePhone = (): boolean => useMedia(PHONE);
