import type { Metadata } from "next";
import { BriefScreen } from "@/components/chat/BriefScreen";
import { CLIENT_PARAM, LEGACY_CLIENT_PARAM } from "@/lib/client-param";

export const metadata: Metadata = { title: "Brief" };

/* The picked client lives in the address as `?client=`; the older `?clientId=` still opens it. */
export default async function BriefPage({ searchParams }: PageProps<"/brief">) {
  const params = await searchParams;
  const named = params[CLIENT_PARAM] || params[LEGACY_CLIENT_PARAM];
  const start = params.start;
  return (
    <BriefScreen
      clientId={typeof named === "string" ? named : undefined}
      start={typeof start === "string" ? start : undefined}
    />
  );
}
