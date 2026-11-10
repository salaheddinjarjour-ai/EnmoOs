import type { Metadata } from "next";
import { Suspense } from "react";
import { NewClientScreen } from "@/components/clients/NewClientScreen";

export const metadata: Metadata = { title: "New client" };

/* Step 1 of a client project: a name. Its setup page (materials, the profile) comes next. */
export default function NewClientPage() {
  return (
    <Suspense>
      <NewClientScreen welcome={false} />
    </Suspense>
  );
}
