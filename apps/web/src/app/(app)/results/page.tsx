import type { Metadata } from "next";
import { Suspense } from "react";
import { ResultsScreen } from "@/components/results/ResultsScreen";

export const metadata: Metadata = { title: "Results" };

/* The screen reads its client and filters from the address, which only the browser knows. */
export default function Page() {
  return (
    <Suspense>
      <ResultsScreen />
    </Suspense>
  );
}
