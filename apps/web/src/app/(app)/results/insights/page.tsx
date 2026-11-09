import type { Metadata } from "next";
import { Suspense } from "react";
import { InsightsScreen } from "@/components/results/InsightsScreen";

export const metadata: Metadata = { title: "What we learned" };

/* The screen reads its client from the address, which only the browser knows. */
export default function InsightsPage() {
  return (
    <Suspense>
      <InsightsScreen />
    </Suspense>
  );
}
