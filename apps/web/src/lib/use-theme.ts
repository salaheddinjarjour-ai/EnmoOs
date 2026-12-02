"use client";

import { useSyncExternalStore } from "react";
import { currentTheme, subscribeTheme, type Theme } from "./theme";

/** The appearance in use, kept current whoever changes it. */
export function useTheme(): Theme {
  return useSyncExternalStore<Theme>(subscribeTheme, currentTheme, () => "light");
}
