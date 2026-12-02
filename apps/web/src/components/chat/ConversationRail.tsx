"use client";

import { rich, t, tMessage } from "@/i18n";
import type { ConversationDto } from "@enmo/shared";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useId, useState } from "react";
import { cx } from "@/components/ui/cx";
import { Glyph } from "@/components/ui/NavIcon";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { RelativeTime } from "@/components/ui/time";
import { useCampaign } from "@/hooks/useCampaigns";
import { useClients } from "@/hooks/useClients";
import { useConversation, useConversations } from "@/hooks/useConversations";
import { errorMessage } from "@/lib/api";
import { clientIdFromParams } from "@/lib/client-param";
import { usePageClient } from "@/lib/current-client";
import {
  chosenClientId,
  conversationHref,
  conversationTag,
  isOpenConversation,
  newConversationHref,
  openConversation,
  type OpenConversation,
} from "./conversation-model";

/*
 * The Brief's left column: the conversations of the client chosen in the client bar, the one
 * written in last first. A campaign's chat and a quick conversation (one picture, a question) sit
 * in the same list; "New conversation" starts another. When a conversation is open the list is
 * that conversation's client's, and the client bar is told which client that is, since the
 * address of a conversation names none. Wide screens keep the list beside the page; phones fold it
 * into "Conversations (N)" above the page.
 */

export function ConversationRail() {
  const pathname = usePathname();
  const params = useSearchParams();
  const listId = useId();
  const clients = useClients();
  const open = openConversation(pathname);
  const campaign = useCampaign(open?.kind === "campaign" ? open.campaignId : "", {
    enabled: open?.kind === "campaign",
  });
  const quick = useConversation(open?.kind === "quick" ? open.threadId : undefined);

  // The client of the open conversation, once it has loaded; on "New conversation", the client in
  // the address (or the only client there is).
  const ofOpen =
    open?.kind === "campaign"
      ? campaign.data?.client?.id
      : open?.kind === "quick"
        ? quick.data?.client?.id
        : undefined;
  const clientId = open
    ? (ofOpen ?? null)
    : chosenClientId(clientIdFromParams(params), clients.data);
  usePageClient(open ? (ofOpen ?? null) : null);
  const conversations = useConversations(clientId);

  // Unfolded on a phone until the page changes: opening a conversation folds it again.
  const here = `${pathname}?${params.toString()}`;
  const [unfoldedAt, setUnfoldedAt] = useState<string | null>(null);
  const unfolded = unfoldedAt === here;

  const finding =
    open?.kind === "campaign" ? campaign.isPending : open?.kind === "quick" && quick.isPending;
  const count = conversations.data?.length;

  return (
    <nav aria-label={t("Conversations")} className={cx("min-w-0", !clientId && "hidden lg:block")}>
      {clientId ? (
        <button
          type="button"
          aria-expanded={unfolded}
          aria-controls={listId}
          onClick={() => setUnfoldedAt(unfolded ? null : here)}
          className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-line bg-panel px-4 text-start text-sm font-medium text-paper transition-colors duration-200 hover:bg-raised lg:hidden"
        >
          <span>
            {count === undefined ? t("Conversations") : rich("Conversations ({count})", { count })}
          </span>
          <Glyph
            d="m4 6 4 4 4-4"
            className={cx(
              "size-4 text-steel transition-transform duration-200",
              unfolded && "rotate-180",
            )}
          />
        </button>
      ) : null}
      <div
        id={listId}
        className={cx(
          unfolded ? "mt-2 flex" : "hidden",
          "max-h-[60dvh] flex-col gap-2 overflow-y-auto rounded-2xl border border-line bg-panel p-2.5",
          "lg:sticky lg:top-[calc(var(--shell-top)+1.5rem)] lg:mt-0 lg:flex lg:max-h-[calc(100dvh-var(--shell-top)-3rem)]",
        )}
      >
        <p className="hidden px-2 pt-1.5 font-display text-[15px] font-semibold text-paper lg:block">
          {t("Conversations")}
        </p>
        {clientId ? (
          <Link
            href={newConversationHref(clientId)}
            aria-current={pathname === "/brief" ? "page" : undefined}
            className={cx(
              "flex min-h-10 items-center gap-2 rounded-lg px-2.5 text-[13px] font-medium transition-colors duration-200",
              pathname === "/brief" ? "bg-enmo-soft text-enmo" : "text-paper hover:bg-paper/[0.05]",
            )}
          >
            <span aria-hidden>+</span>
            {t("New conversation")}
          </Link>
        ) : null}
        <RailList clientId={clientId} finding={finding} conversations={conversations} open={open} />
      </div>
    </nav>
  );
}

function RailList({
  clientId,
  finding,
  conversations,
  open,
}: {
  clientId: string | null;
  finding: boolean;
  conversations: ReturnType<typeof useConversations>;
  open: OpenConversation | null;
}) {
  if (finding || (clientId && conversations.isPending)) {
    return (
      <LoadingRegion label={t("Loading conversations")}>
        <div className="flex flex-col gap-1.5">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-11 w-full rounded-lg" />
          ))}
        </div>
      </LoadingRegion>
    );
  }
  if (!clientId) {
    return (
      <p className="px-2 pb-1.5 text-xs leading-relaxed text-steel">
        {open
          ? t("This conversation has no client yet, so there is no list to show.")
          : t("A client's conversations are listed here once one is chosen.")}
      </p>
    );
  }
  if (conversations.isError) {
    return (
      <div className="flex flex-col items-start gap-2 px-2 pb-1.5">
        <p role="alert" className="text-xs leading-relaxed text-red-300">
          {errorMessage(conversations.error)}
        </p>
        <button
          type="button"
          onClick={() => void conversations.refetch()}
          className="text-xs font-medium text-paper underline underline-offset-4"
        >
          {t("Try again")}
        </button>
      </div>
    );
  }
  const items = conversations.data ?? [];
  if (items.length === 0) {
    return (
      <p className="px-2 pb-1.5 text-xs leading-relaxed text-steel">{t("No conversations yet.")}</p>
    );
  }
  return (
    <ul className="flex flex-col gap-0.5">
      {items.map((conversation) => (
        <li key={conversation.threadId}>
          <RailItem conversation={conversation} current={isOpenConversation(conversation, open)} />
        </li>
      ))}
    </ul>
  );
}

function RailItem({ conversation, current }: { conversation: ConversationDto; current: boolean }) {
  return (
    <Link
      href={conversationHref(conversation)}
      aria-current={current ? "page" : undefined}
      className={cx(
        "flex min-h-11 flex-col justify-center gap-0.5 rounded-lg px-2.5 py-1.5 transition-colors duration-200",
        current
          ? "bg-paper/[0.07] text-paper"
          : "text-paper/85 hover:bg-paper/[0.04] hover:text-paper",
      )}
    >
      <span dir="auto" className="truncate text-[13px] font-medium text-app-start">
        {tMessage(conversation.title)}
      </span>
      <span className="flex items-center gap-1.5 text-[11px] text-steel">
        <span>{conversationTag(conversation)}</span>
        <span aria-hidden>·</span>
        <RelativeTime iso={conversation.lastMessageAt} />
      </span>
    </Link>
  );
}
