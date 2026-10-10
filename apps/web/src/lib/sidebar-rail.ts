"use client";

import { useCallback } from "react";
import { definePreference } from "./preference";

/*
 * Whether the desktop sidebar is folded to its icon rail: a per-browser preference (lib/preference),
 * so it follows other tabs and survives blocked storage for the page's lifetime.
 */

const RAIL = definePreference("enmo:sidebar-rail", ["0", "1"] as const, "0");

export function useSidebarRail(): readonly [boolean, (rail: boolean) => void] {
  const [value, setValue] = RAIL.use();
  const setRail = useCallback((rail: boolean) => setValue(rail ? "1" : "0"), [setValue]);
  return [value === "1", setRail] as const;
}
