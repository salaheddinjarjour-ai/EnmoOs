"use client";

import { t } from "@/i18n";
import { useRuntimeCapabilities } from "@/lib/capabilities";

/** Across the app while the server only simulates publishing, so no screen passes for the real thing. */
export function DryRunBanner() {
  const runtime = useRuntimeCapabilities();
  if (runtime.data?.publish.mode !== "dry-run") return null;
  return (
    <p
      role="status"
      className="border-b border-line px-4 py-1.5 text-center text-balance text-xs text-steel"
    >
      {t("Test mode: nothing is being posted to any account.")}
    </p>
  );
}
