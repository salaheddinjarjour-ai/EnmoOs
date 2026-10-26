import type { Metadata } from "next";
import { ReviewScreen } from "@/components/review/ReviewScreen";

// The link is the credential: keep it out of search results (next.config.ts already sends no Referer).
export const metadata: Metadata = {
  title: { absolute: "Posts to review" },
  robots: { index: false, follow: false },
};

export default async function ReviewPage({ params }: PageProps<"/review/[token]">) {
  const { token } = await params;
  return <ReviewScreen token={token} />;
}
