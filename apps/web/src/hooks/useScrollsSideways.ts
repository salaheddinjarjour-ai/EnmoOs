import { useEffect, useRef, useState, type RefObject } from "react";

/**
 * Whether a row is wider than it shows, so it can take a tab stop then and only then: a row with
 * nothing to press inside could not be scrolled from the keyboard otherwise.
 */
export function useScrollsSideways<T extends HTMLElement>(): [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [scrolls, setScrolls] = useState(false);

  useEffect(() => {
    const row = ref.current;
    if (!row) return;
    const observer = new ResizeObserver(() => setScrolls(row.scrollWidth > row.clientWidth + 1));
    observer.observe(row);
    return () => observer.disconnect();
  }, []);

  return [ref, scrolls];
}
