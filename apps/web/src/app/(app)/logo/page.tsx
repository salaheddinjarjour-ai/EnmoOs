import type { Metadata } from "next";
import { Suspense } from "react";
import { LogoScreen } from "@/components/logo/LogoScreen";

export const metadata: Metadata = { title: "Logo ideas" };

/* Three concept logos for a business, which need not be a client yet. `?name=` and `?text=` prefill. */
export default function Page() {
  return (
    <Suspense>
      <LogoScreen />
    </Suspense>
  );
}
