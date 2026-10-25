import type { Metadata } from "next";
import { PublicContractScreen } from "@/components/contracts/PublicContractScreen";

// The link is the credential: keep it out of search results (next.config.ts already sends no Referer).
export const metadata: Metadata = {
  title: { absolute: "Agreement" },
  robots: { index: false, follow: false },
};

export default async function ContractPage({ params }: PageProps<"/contract/[token]">) {
  const { token } = await params;
  return <PublicContractScreen token={token} />;
}
