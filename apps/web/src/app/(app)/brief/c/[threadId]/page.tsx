import type { Metadata } from "next";
import { QuickThread } from "@/components/chat/QuickThread";
import { ConversationTitle } from "@/components/shell/DocumentTitle";

/* "Conversation" until it loads; then the tab is titled after its first line (DocumentTitle). */
export const metadata: Metadata = { title: "Conversation" };

/* A quick conversation, by its thread: a campaign's conversation stays at /brief/<campaignId>. */
export default async function QuickConversationPage({ params }: PageProps<"/brief/c/[threadId]">) {
  const { threadId } = await params;
  return (
    <>
      <ConversationTitle threadId={threadId} />
      <QuickThread threadId={threadId} />
    </>
  );
}
