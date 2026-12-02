"use client";

import { intlLocale } from "@/i18n";
import { useSyncExternalStore } from "react";

const FORMAT = new Intl.DateTimeFormat(intlLocale("en-US"), {
  weekday: "long",
  month: "long",
  day: "numeric",
});

const subscribe = () => () => {};

/** Today's date in the viewer's own time zone, drawn on the client only (the server has none). */
export function TodayEyebrow({ className }: { className?: string }) {
  const label = useSyncExternalStore(
    subscribe,
    () => FORMAT.format(new Date()),
    () => "",
  );
  return <div className={className ?? "min-h-4 text-xs font-medium text-steel"}>{label}</div>;
}
