import type { Metadata } from "next";
import { StudioScreen } from "@/components/studio/StudioScreen";

/* One deliverable, open in the Studio (docs/LAB_STUDIO_PLAN.md). The screen reads the post itself. */
export const metadata: Metadata = { title: "Studio · ENMO Lab" };

export default async function StudioPage({ params }: { params: Promise<{ postId: string }> }) {
  const { postId } = await params;
  return <StudioScreen postId={postId} />;
}
