import type { Metadata } from "next";
import { ClientDetailScreen } from "@/components/clients/ClientDetailScreen";
import { ClientTitle } from "@/components/shell/DocumentTitle";

/* "Client" until the client loads; then the tab is titled after the client (DocumentTitle). */
export const metadata: Metadata = { title: "Client" };

export default async function ClientPage({ params }: PageProps<"/clients/[clientId]">) {
  const { clientId } = await params;
  return (
    <>
      <ClientTitle clientId={clientId} />
      <ClientDetailScreen clientId={clientId} />
    </>
  );
}
