"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { LanguageGate } from "@/i18n/LanguageGate";
import { makeQueryClient } from "@/lib/query-client";
import { syncThemeColor } from "@/lib/theme";

/** Client-side providers for the whole app (TanStack Query; U3 adds the session provider). */
export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(makeQueryClient);
  // The page is served with the light status bar; a dark choice repaints it once, here.
  useEffect(() => syncThemeColor(), []);
  return (
    <QueryClientProvider client={queryClient}>
      <LanguageGate>{children}</LanguageGate>
    </QueryClientProvider>
  );
}
