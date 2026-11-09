import type { Metadata } from "next";
import { Suspense } from "react";
import { PlanScreen } from "@/components/calendar/PlanScreen";

export const metadata: Metadata = { title: "Publishing plan" };

/* The screen reads its client and campaign from the address, which only the browser knows. */
export default function PublishingPlanPage() {
  return (
    <Suspense>
      <PlanScreen />
    </Suspense>
  );
}
