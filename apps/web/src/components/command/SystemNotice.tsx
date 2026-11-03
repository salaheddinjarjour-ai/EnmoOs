"use client";

import Link from "next/link";
import { useCan } from "@/lib/auth";
import { runtimeView, useRuntimeCapabilities } from "@/lib/capabilities";

/*
 * Where the System card used to be: one quiet line, shown only when the server could not say how
 * it runs (the card shows the problem the same way), so an outage is still noticed where people
 * work. The full status lives in Developer.
 */
export function SystemNotice() {
  const runtime = useRuntimeCapabilities();
  const canOpen = useCan("integrations.read");
  if (runtimeView(runtime) !== "failed") return null;
  return (
    <p
      role="status"
      className="mb-6 rounded-xl border border-amber-400/25 bg-amber-400/10 px-4 py-2.5 text-sm text-amber-200"
    >
      The server didn&apos;t say how it runs.{" "}
      {canOpen ? (
        <Link href="/developer?tab=status" className="font-medium underline underline-offset-4">
          Check Developer, Status
        </Link>
      ) : (
        "Tell an admin."
      )}
    </p>
  );
}
