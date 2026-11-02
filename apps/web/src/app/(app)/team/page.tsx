import type { Metadata } from "next";
import { Suspense } from "react";
import { TeamScreen } from "@/components/team/TeamScreen";

export const metadata: Metadata = { title: "The Team" };

/*
 * The roster with the agents' craft notes (house and taught), the live agent map and "Teach the
 * team" (docs/ROADMAP_2026-10.md, items 5 and 6). The screen reads its tab from the address.
 */
export default function Page() {
  return (
    <Suspense>
      <TeamScreen />
    </Suspense>
  );
}
