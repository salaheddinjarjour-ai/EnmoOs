/*
 * Starting a brief from somewhere else (Phase 2, Step A): Brainstorm turning saved items into a
 * brief, a transcript sent to the composer. The sender stores the text and goes to /brief; the
 * Brief takes it once, as the composer's starting text, and forgets it. sessionStorage, so it
 * never outlives the tab and never reaches the address bar.
 */

import { withClient } from "./client-param";

const KEY = "enmo:brief-handoff";

export interface BriefHandoff {
  /** The client to brief for; null lets the Manager work it out. */
  clientId: string | null;
  text: string;
}

export function setBriefHandoff(handoff: BriefHandoff): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(handoff));
  } catch {
    // Blocked storage: the Brief simply opens empty.
  }
}

/** The pending hand-off, removed as it is read; null when there is none. */
export function takeBriefHandoff(): BriefHandoff | null {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (raw === null) return null;
    window.sessionStorage.removeItem(KEY);
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const { clientId, text } = parsed as Record<string, unknown>;
    if (typeof text !== "string" || text.trim() === "") return null;
    return { clientId: typeof clientId === "string" ? clientId : null, text };
  } catch {
    return null;
  }
}

/** Where the sender goes after setBriefHandoff(). */
export function briefHandoffHref(clientId: string | null): string {
  return withClient("/brief", clientId);
}
