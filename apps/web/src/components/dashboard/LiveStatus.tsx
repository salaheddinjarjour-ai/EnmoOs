"use client";

import { t } from "@/i18n";
import { cx } from "@/components/ui/cx";
import { useRealtimeStatus } from "@/lib/realtime";

/*
 * Whether live updates are flowing (the one SSE stream). A green dot while open (live is one of
 * Enmo Green's jobs); amber while the stream reconnects, when what's on screen may be behind.
 */
export function LiveStatus() {
  const status = useRealtimeStatus();
  const label =
    status === "open"
      ? t("Live##connection")
      : status === "connecting"
        ? t("Connecting")
        : t("Reconnecting");
  return (
    <span
      role="status"
      aria-label={
        status === "open"
          ? t("Live updates: live")
          : status === "connecting"
            ? t("Live updates: connecting")
            : t("Live updates: reconnecting")
      }
      title={
        status === "reconnecting"
          ? t("Live updates dropped; reconnecting. What you see may be a little behind.")
          : undefined
      }
      className="inline-flex items-center gap-1.5 text-xs text-steel font-medium"
    >
      <span
        aria-hidden
        className={cx(
          "size-1.5 rounded-full",
          status === "open" ? "bg-enmo" : status === "connecting" ? "bg-steel/60" : "bg-amber-300",
        )}
      />
      <span className="hidden md:inline">{label}</span>
    </span>
  );
}
