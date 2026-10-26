import type { Metadata } from "next";
import { Suspense } from "react";
import { BrainstormScreen } from "@/components/brainstorm/BrainstormScreen";

export const metadata: Metadata = { title: "Brainstorm" };

/* The screen reads its client and filters from the address, which only the browser knows. */
export default function Page() {
  return (
    <Suspense>
      <BrainstormScreen />
    </Suspense>
  );
}
