import type { Metadata } from "next";
import { CampaignThread } from "@/components/chat/CampaignThread";
import { CampaignTitle } from "@/components/shell/DocumentTitle";

/* "Campaign" until the thread loads; then the tab is titled after the campaign (DocumentTitle). */
export const metadata: Metadata = { title: "Campaign" };

export default async function CampaignThreadPage({ params }: PageProps<"/brief/[campaignId]">) {
  const { campaignId } = await params;
  return (
    <>
      <CampaignTitle campaignId={campaignId} />
      <CampaignThread campaignId={campaignId} />
    </>
  );
}
