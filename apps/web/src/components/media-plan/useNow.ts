import { useEffect, useState } from "react";

/** How often a screen that waits on a job re-checks how long it has waited. */
const TICK_MS = 30_000;

/** The current time, moving on every half minute while `active`. */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, [active]);
  return now;
}
