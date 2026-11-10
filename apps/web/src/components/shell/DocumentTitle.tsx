"use client";

import { useEffect } from "react";
import { useCampaign } from "@/hooks/useCampaigns";
import { useClient } from "@/hooks/useClients";
import { useConversation } from "@/hooks/useConversations";

/*
 * The browser tab's title for pages whose name is only known once their data has loaded (final
 * review X-6): a campaign thread is titled after the campaign, a client page after the client,
 * with the same "· ENMO OS" suffix as the static titles (app/layout.tsx). The session is
 * client-side, so a server-rendered title can't read the API; the route's static title stands
 * until the name arrives.
 */

const SUFFIX = " · ENMO OS";

export function DocumentTitle({ title }: { title: string | null | undefined }) {
  useEffect(() => {
    if (!title) return;
    const wanted = `${title}${SUFFIX}`;
    const previous = document.title;
    document.title = wanted;
    // The route's static title is written into the page after its content, so when the name is
    // already known on arrival (a conversation that was just started) it would land on top of
    // this one: put the name back whenever the title is changed while the page is open.
    const observer = new MutationObserver(() => {
      if (document.title !== wanted) document.title = wanted;
    });
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      document.title = previous;
    };
  }, [title]);
  return null;
}

export function CampaignTitle({ campaignId }: { campaignId: string }) {
  const campaign = useCampaign(campaignId);
  return <DocumentTitle title={campaign.data?.name} />;
}

export function ConversationTitle({ threadId }: { threadId: string }) {
  const conversation = useConversation(threadId);
  return <DocumentTitle title={conversation.data?.title} />;
}

export function ClientTitle({ clientId }: { clientId: string }) {
  const client = useClient(clientId);
  return <DocumentTitle title={client.data?.name} />;
}
