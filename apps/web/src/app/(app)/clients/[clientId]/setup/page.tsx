import type { Metadata } from "next";
import { ClientSetupScreen } from "@/components/clients/ClientSetupScreen";
import { ClientTitle } from "@/components/shell/DocumentTitle";

export const metadata: Metadata = { title: "Client setup" };

/* Steps 2 and 3 of a client project: add materials, review the proposed profile, open it. */
export default async function ClientSetupPage({ params }: PageProps<"/clients/[clientId]/setup">) {
  const { clientId } = await params;
  return (
    <>
      <ClientTitle clientId={clientId} />
      <ClientSetupScreen clientId={clientId} />
    </>
  );
}
