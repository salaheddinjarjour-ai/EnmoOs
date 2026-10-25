import type { Metadata } from "next";
import { Suspense } from "react";
import { LabScreen } from "@/components/lab/LabScreen";

export const metadata: Metadata = { title: "ENMO Lab" };

/* The screen reads its client, filters and open take from the address, which only the browser knows. */
export default function LabPage() {
  return (
    <Suspense>
      <LabScreen />
    </Suspense>
  );
}
