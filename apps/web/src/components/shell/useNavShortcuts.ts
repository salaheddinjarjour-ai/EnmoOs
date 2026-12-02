"use client";

import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { currentClientIdNow } from "@/lib/current-client";
import {
  isTypingTarget,
  NAV_CHORD_LEADER,
  NAV_CHORD_TIMEOUT_MS,
  navHref,
  navItemForShortcut,
  type NavItem,
} from "@/lib/nav";

/**
 * The letter on the key that was pressed. With an Arabic layout the G key reports "ل", so there it
 * is read from the key's place on the keyboard.
 */
function letterOf(event: KeyboardEvent): string {
  if (/^[a-z]$/i.test(event.key)) return event.key;
  return /^Key([A-Z])$/.exec(event.code)?.[1] ?? event.key;
}

/**
 * The navigation's keyboard layer: G then a screen's letter opens it. Keys typed into a field,
 * with a modifier held, or behind an open dialog are left alone. Returns whether a chord is
 * waiting for its second key.
 */
export function useNavShortcuts({
  items,
  onNavigate,
}: {
  items: readonly NavItem[];
  onNavigate?: () => void;
}): boolean {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const setChord = (next: boolean) => {
    clearTimeout(timerRef.current);
    pendingRef.current = next;
    setPending(next);
    if (next) timerRef.current = setTimeout(() => setChord(false), NAV_CHORD_TIMEOUT_MS);
  };

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat || event.isComposing) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (isTypingTarget(event.target) || document.querySelector("dialog[open]")) {
      if (pendingRef.current) setChord(false);
      return;
    }
    if (pendingRef.current) {
      setChord(false);
      const item = navItemForShortcut(letterOf(event), items);
      if (!item) return;
      event.preventDefault();
      onNavigate?.();
      // The chord opens the screen on the client the person is on, as the pills do.
      router.push(navHref(item, currentClientIdNow()));
      return;
    }
    if (letterOf(event).toLowerCase() === NAV_CHORD_LEADER) {
      setChord(true);
    }
  });

  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    document.addEventListener("keydown", listener);
    return () => {
      document.removeEventListener("keydown", listener);
      clearTimeout(timerRef.current);
    };
  }, []);

  return pending;
}
