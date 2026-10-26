import type { Metadata } from "next";
import { TeamScreen } from "@/components/team/TeamScreen";

export const metadata: Metadata = { title: "The Team" };

/* The roster and the agents' craft notes; everything it shows is static, from @enmo/shared. */
export default function Page() {
  return <TeamScreen />;
}
