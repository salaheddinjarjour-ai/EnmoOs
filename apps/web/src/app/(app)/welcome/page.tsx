import type { Metadata } from "next";
import { Suspense } from "react";
import { NewClientScreen } from "@/components/clients/NewClientScreen";

export const metadata: Metadata = { title: "Welcome" };

/* The first sign-in prompt: create a client project, open an existing one, or not now. */
export default function WelcomePage() {
  return (
    <Suspense>
      <NewClientScreen welcome />
    </Suspense>
  );
}
