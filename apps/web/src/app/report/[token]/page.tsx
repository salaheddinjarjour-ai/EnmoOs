import type { Metadata } from "next";
import { PublicReportScreen } from "@/components/results/PublicReportScreen";

// The link is the credential: keep it out of search results (next.config.ts already sends no Referer).
export const metadata: Metadata = {
  title: { absolute: "Report" },
  robots: { index: false, follow: false },
};

export default async function ReportPage({ params }: PageProps<"/report/[token]">) {
  const { token } = await params;
  return <PublicReportScreen token={token} />;
}
