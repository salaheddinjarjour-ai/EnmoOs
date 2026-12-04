"use client";

import { rich, t } from "@/i18n";
import type { ChatMessageDto, ConversationDto } from "@enmo/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { LoadingRegion, Skeleton, SkeletonText } from "@/components/ui/Skeleton";
import { RelativeTime } from "@/components/ui/time";
import { useAssetList } from "@/hooks/useAssets";
import {
  useConversation,
  usePostQuickMessage,
  wasStartedAsQuestion,
} from "@/hooks/useConversations";
import { useThreadMessages } from "@/hooks/useThread";
import { ApiError, errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";
import { useRealtimeThread } from "@/lib/realtime";
import {
  activeTarget,
  campaignHref,
  newConversationHref,
  newestVersions,
  quickMessageBody,
  replyDeadline,
  replyState,
  type ChangeTarget,
  conversationHeading,
} from "./conversation-model";
import { MessageField } from "./MessageField";
import { QuickMessages } from "./QuickMessages";

/*
 * One quick conversation: a picture made straight away (and changed, version by version), a
 * question answered from the client's profile, or the start of a campaign, which then gets a
 * conversation of its own. The page streams the conversation's events while it is open
 * (lib/realtime), so a picture goes from "making" to the picture without a reload. The composer
 * stays at the bottom; "Request a change" on a picture makes the next message a change to exactly
 * that picture.
 */

export function QuickThread({ threadId }: { threadId: string }) {
  const router = useRouter();
  const conversation = useConversation(threadId);
  // A campaign's conversation has its own page, with the plan, the team and the post cards.
  const campaignId = conversation.data?.campaign?.id;
  useEffect(() => {
    if (campaignId) router.replace(campaignHref(campaignId));
  }, [campaignId, router]);

  if (conversation.isPending || campaignId) {
    return (
      <LoadingRegion label={t("Loading the conversation")}>
        <Skeleton className="mb-4 h-4 w-40" />
        <Skeleton className="mb-10 h-10 w-2/3" />
        <SkeletonText lines={4} className="max-w-2xl" />
      </LoadingRegion>
    );
  }
  if (conversation.isError) {
    const missing = conversation.error instanceof ApiError && conversation.error.status === 404;
    return (
      <div className="flex flex-col items-start gap-4">
        <FormAlert>
          {missing ? t("This conversation doesn't exist.") : errorMessage(conversation.error)}
        </FormAlert>
        <div className="flex items-center gap-3">
          <Link
            href="/brief"
            className="text-sm text-steel underline underline-offset-4 hover:text-paper"
          >
            {t("Back to Brief")}
          </Link>
          {missing ? null : (
            <Button size="sm" onClick={() => void conversation.refetch()}>
              {t("Try again")}
            </Button>
          )}
        </div>
      </div>
    );
  }
  return <Conversation conversation={conversation.data} />;
}

function Conversation({ conversation }: { conversation: ConversationDto }) {
  const { threadId } = conversation;
  useRealtimeThread(threadId);
  const messages = useThreadMessages(threadId);
  // The newest version of each picture here: the ones a change can be asked of.
  const pictures = useAssetList({ role: "STANDALONE", threadId });
  const canPost = useCan("chat.post");
  const post = usePostQuickMessage(threadId);
  const composer = useRef<HTMLDivElement>(null);
  const [chosen, setChosen] = useState<ChangeTarget | null>(null);

  const newest = useMemo(
    () => newestVersions(pictures.data?.pages.flatMap((page) => page.items) ?? []),
    [pictures.data],
  );
  const target = activeTarget(chosen, newest);
  const firstSaid = messages.data?.find((message) => message.role === "USER")?.content ?? null;
  const heading = conversationHeading(conversation.title, firstSaid);

  function requestChange(next: ChangeTarget | null) {
    setChosen(next);
    if (next) composer.current?.querySelector("textarea")?.focus();
  }

  async function send(text: string): Promise<boolean> {
    try {
      await post.mutateAsync(quickMessageBody(text, target));
      setChosen(null);
      return true;
    } catch {
      return false;
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col">
      <header className="mb-8 flex flex-col gap-3">
        <Link
          href={newConversationHref(conversation.client?.id)}
          className="w-fit text-xs font-medium text-steel transition-colors duration-200 hover:text-paper"
        >
          {t("← New conversation")}
        </Link>
        <h1
          dir="auto"
          title={heading}
          className="line-clamp-3 font-display text-2xl font-semibold tracking-tight text-paper sm:text-3xl"
        >
          {heading}
        </h1>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-steel">
          <Badge tone="muted">{t("Quick conversation")}</Badge>
          {conversation.client ? (
            <span dir="auto" className="font-medium text-paper/90">
              {conversation.client.name}
            </span>
          ) : null}
          <span>
            {rich("Started {time}", { time: <RelativeTime iso={conversation.createdAt} /> })}
          </span>
        </div>
      </header>

      {messages.isPending ? (
        <LoadingRegion label={t("Loading the conversation")}>
          <div className="flex flex-col gap-8">
            <Skeleton className="ms-auto h-20 w-2/3 rounded-2xl" />
            <SkeletonText lines={3} className="max-w-xl" />
          </div>
        </LoadingRegion>
      ) : messages.isError ? (
        <div className="flex flex-col items-start gap-4">
          <FormAlert>{errorMessage(messages.error)}</FormAlert>
          <Button size="sm" onClick={() => void messages.refetch()}>
            {t("Try again")}
          </Button>
        </div>
      ) : (
        <Messages
          conversation={conversation}
          messages={messages.data}
          newest={newest}
          canPost={canPost}
          target={target}
          onRequestChange={requestChange}
        />
      )}

      <div
        ref={composer}
        className="sticky bottom-[var(--shell-bottom)] z-10 mt-8 flex flex-col gap-2 bg-linear-to-t from-void via-void/95 to-void/0 pt-6 pb-3 max-sm:-mx-2 sm:mt-10 sm:pb-6"
      >
        {target ? (
          <p className="flex w-fit max-w-full items-center gap-1 rounded-full border border-enmo bg-panel py-1 pe-1 ps-3 text-xs font-medium text-paper">
            <span>{rich("Changing version {version}", { version: target.version })}</span>
            <button
              type="button"
              onClick={() => setChosen(null)}
              aria-label={t("Stop changing version {version}", { version: target.version })}
              className="grid size-6 place-items-center pointer-coarse:size-9 rounded-full text-steel transition-colors duration-200 hover:bg-paper/[0.08] hover:text-paper"
            >
              <span aria-hidden>×</span>
            </button>
          </p>
        ) : null}
        <MessageField
          label={t("Message the Manager")}
          labelHidden
          placeholder={
            !canPost
              ? t("Your account can read this conversation, but can't write in it.")
              : target
                ? t("Say what to change in version {version}…", { version: target.version })
                : t("Ask for a change, or start another request…")
          }
          submitLabel={t("Send")}
          disabled={!canPost}
          pending={post.isPending}
          error={post.isError ? errorMessage(post.error) : null}
          onSubmit={send}
          improve={
            conversation.client && !target
              ? { clientId: conversation.client.id, intent: null }
              : null
          }
          rows={1}
          className="shadow-[0_24px_60px_-30px_rgb(0_0_0/0.9)] max-sm:shadow-[0_2px_16px_-4px_rgb(0_0_0/0.18)]"
        />
      </div>
    </div>
  );
}

function Messages({
  conversation,
  messages,
  newest,
  canPost,
  target,
  onRequestChange,
}: {
  conversation: ConversationDto;
  messages: ChatMessageDto[];
  newest: ReadonlySet<string>;
  canPost: boolean;
  target: ChangeTarget | null;
  onRequestChange: (target: ChangeTarget | null) => void;
}) {
  const end = useRef<HTMLDivElement>(null);
  const waiting = useReplyState(messages, wasStartedAsQuestion(conversation.threadId));
  const count = messages.length;
  // A picture's message is rewritten when the picture arrives, which makes its card taller.
  const lastChange = messages.at(-1)?.updatedAt;

  // Follow new messages when the reader is already at the bottom (or on first load).
  const follow = useRef(true);
  useEffect(() => {
    const onScroll = () => {
      follow.current =
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 240;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => {
    if (follow.current) end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [count, lastChange, waiting]);

  return (
    <>
      <QuickMessages
        threadId={conversation.threadId}
        clientId={conversation.client?.id ?? null}
        messages={messages}
        newest={newest}
        canPost={canPost}
        target={target}
        onRequestChange={onRequestChange}
      />
      {/* Always in the page, so the line is read out when it appears. */}
      <div role="status" aria-live="polite" className={waiting ? "mt-7" : undefined}>
        {waiting === "waiting" ? (
          <p className="text-xs font-medium text-steel">{t("Thinking…")}</p>
        ) : waiting === "late" ? (
          <p className="text-xs font-medium text-steel">{t("No answer came. Ask again.")}</p>
        ) : null}
      </div>
      {/* Scrolled to with the floating message box's height to spare, so it covers nothing. */}
      <div ref={end} className="scroll-mb-48" />
    </>
  );
}

/**
 * Whether the person's last message still waits for the Manager's answer (only a question does:
 * conversation-model awaitedSince), rendered again when the wait turns late, so "Thinking…" never
 * stays up for an answer that isn't coming.
 */
function useReplyState(
  messages: readonly ChatMessageDto[],
  firstSentAsQuestion: boolean,
): "waiting" | "late" | null {
  const [, setTurned] = useState(0);
  const deadline = replyDeadline(messages, firstSentAsQuestion);
  useEffect(() => {
    if (deadline === null) return;
    const wait = deadline - Date.now();
    if (wait <= 0) return;
    const timer = setTimeout(() => setTurned((count) => count + 1), wait + 50);
    return () => clearTimeout(timer);
  }, [deadline]);
  return replyState(messages, firstSentAsQuestion);
}
