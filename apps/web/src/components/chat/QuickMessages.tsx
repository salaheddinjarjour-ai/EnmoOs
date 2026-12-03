"use client";

import { intlLocale, rich, t, tMessage } from "@/i18n";
import type { ChatMessageDto, CreationIntent } from "@enmo/shared";
import { INTENT_LABEL } from "@/i18n/shared";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { AgentAvatar } from "@/components/agent/AgentAvatar";
import { AgentSignature } from "@/components/agent/AgentSignature";
import { DownloadLink } from "@/components/lab/DownloadLink";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink, buttonClasses } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { FormAlert } from "@/components/ui/Field";
import { formatDateTime } from "@/components/ui/time";
import { useChooseIntent, useConversationLookup } from "@/hooks/useConversations";
import { errorMessage } from "@/lib/api";
import {
  answerSource,
  campaignHref,
  canRequestChange,
  conversationHref,
  labPicturesHref,
  pictureAlt,
  pictureAspect,
  pictureFileName,
  type ChangeTarget,
} from "./conversation-model";

/*
 * A quick conversation's messages, oldest first: the person's on the right, the Manager's on the
 * left. A picture is a card that goes from "making" to the picture (or to why it failed) as its
 * message is updated; the one question shows its answers as buttons; a campaign started from here
 * links to its own conversation; an answer says which parts of the client's profile it rests on.
 * Only what the messages record is shown: a picture drawn by the test server is labelled as one.
 * An answer stays as the Manager wrote it; the fixed lines around it ("Making it now.", the one
 * question, why a picture failed) come from the server and are said in the app's language.
 */

type Message<K extends ChatMessageDto["kind"]> = Extract<ChatMessageDto, { kind: K }>;

const TIME = new Intl.DateTimeFormat(intlLocale("en-GB"), { hour: "2-digit", minute: "2-digit" });

export interface QuickMessagesProps {
  threadId: string;
  clientId: string | null;
  messages: readonly ChatMessageDto[];
  /** The pictures a change can still be asked of (conversation-model newestVersions). */
  newest: ReadonlySet<string>;
  /** Whether the viewer can write here: ask for a change, answer the one question. */
  canPost: boolean;
  /** The picture the next message will change, if one was chosen. */
  target: ChangeTarget | null;
  /** Chooses the picture the next message changes; null lets go of it. */
  onRequestChange: (target: ChangeTarget | null) => void;
}

export function QuickMessages({
  threadId,
  clientId,
  messages,
  newest,
  canPost,
  target,
  onRequestChange,
}: QuickMessagesProps) {
  return (
    <ol aria-label={t("Conversation")} className="flex flex-col gap-7">
      {messages.map((message) => {
        if (message.role === "USER") return <PersonMessage key={message.id} message={message} />;
        if (message.role === "SYSTEM") {
          return (
            <li key={message.id} dir="auto" className="text-center text-xs font-medium text-steel">
              {tMessage(message.content)}
            </li>
          );
        }
        return (
          <li key={message.id} className="flex gap-3.5" data-kind={message.kind}>
            <AgentAvatar agent="MANAGER" size="sm" className="mt-0.5" />
            <div className="flex min-w-0 flex-1 flex-col gap-3">
              <AgentSignature agent="MANAGER" at={message.createdAt} />
              {body(message)}
            </div>
          </li>
        );
      })}
    </ol>
  );

  function body(message: ChatMessageDto): ReactNode {
    switch (message.kind) {
      case "IMAGE":
        return (
          <PictureCard
            message={message}
            clientId={clientId}
            changeable={canPost && canRequestChange(message.payload, newest)}
            changing={target !== null && target.assetId === message.payload.assetId}
            onRequestChange={onRequestChange}
          />
        );
      case "INTENT":
        return <QuestionCard threadId={threadId} message={message} canPost={canPost} />;
      case "MOVED":
        return (
          <>
            <Text>{tMessage(message.content)}</Text>
            <div className="flex flex-wrap items-center gap-3">
              <ButtonLink
                href={campaignHref(message.payload.campaignId)}
                variant="primary"
                size="sm"
              >
                {t("Open the campaign")}
              </ButtonLink>
              <span dir="auto" className="min-w-0 truncate text-xs text-steel text-app-start">
                {message.payload.name}
              </span>
            </div>
          </>
        );
      case "ANSWER":
        return (
          <>
            <Text>{message.content}</Text>
            <p className="text-xs font-medium text-steel">{answerSource(message.payload.basis)}</p>
          </>
        );
      case "TEXT":
      case "CLARIFY":
      case "BRIEF":
      case "PLAN":
      case "PROGRESS":
      case "POST_CARD":
      case "ESCALATION":
        // Plain text; the other kinds are a campaign's and never written here, so if one arrives
        // it reads as its words.
        return <Text>{tMessage(message.content)}</Text>;
    }
  }
}

function Text({ children }: { children: ReactNode }) {
  return (
    <p dir="auto" className="text-[15px] leading-relaxed whitespace-pre-wrap text-paper/90">
      {children}
    </p>
  );
}

function PersonMessage({ message }: { message: ChatMessageDto }) {
  return (
    <li className="flex justify-end" data-kind="USER">
      <div className="flex max-w-[min(38rem,85%)] flex-col gap-2 rounded-2xl rounded-ee-md border border-line bg-paper/[0.05] px-4 py-3">
        <p
          dir="auto"
          className="text-[15px] leading-relaxed break-words whitespace-pre-wrap text-paper"
        >
          {message.content}
        </p>
        <p className="text-end text-xs font-medium text-steel">
          {message.author?.name ?? t("You")} ·{" "}
          <time
            dateTime={message.createdAt}
            title={formatDateTime(message.createdAt)}
            suppressHydrationWarning
          >
            {TIME.format(new Date(message.createdAt))}
          </time>
        </p>
      </div>
    </li>
  );
}

/**
 * What the Manager took the message for, in its own sentence: a picture made from a misread request
 * is told apart from one that only came out badly. Nothing for a picture the word rules decided.
 */
function Understood({ children, className }: { children: string | null; className?: string }) {
  if (!children) return null;
  return (
    <p className={cx("text-xs leading-relaxed text-steel", className)}>
      <span className="font-semibold text-paper/90">{t("What I understood:")}</span>{" "}
      <bdi>{children}</bdi>
    </p>
  );
}

/** One picture: being made, made, or not made and why. */
function PictureCard({
  message,
  clientId,
  changeable,
  changing,
  onRequestChange,
}: {
  message: Message<"IMAGE">;
  clientId: string | null;
  changeable: boolean;
  /** This is the picture the next message will change. */
  changing: boolean;
  onRequestChange: (target: ChangeTarget | null) => void;
}) {
  const picture = message.payload;
  const frame = { aspectRatio: pictureAspect(picture.aspectRatio) };

  if (picture.state === "making") {
    return (
      <div
        role="status"
        className="flex w-full max-w-sm flex-col gap-3 rounded-2xl border border-line bg-panel p-3"
      >
        <p dir="auto" className="px-1 text-sm text-paper/90">
          {tMessage(message.content)}
        </p>
        <Understood className="px-1">{picture.understood}</Understood>
        <div aria-hidden style={frame} className="shimmer w-full rounded-xl bg-raised" />
      </div>
    );
  }

  if (picture.state === "failed" || !picture.url) {
    return (
      <div className="flex w-full max-w-md flex-col items-start gap-2 rounded-2xl border border-line bg-panel px-4 py-3">
        <Badge tone="negative">{t("Not made##picture")}</Badge>
        <p dir="auto" className="text-sm leading-relaxed text-paper/90">
          {tMessage(picture.error ?? message.content)}
        </p>
        <Understood>{picture.understood}</Understood>
      </div>
    );
  }

  return (
    <div
      className={cx(
        "flex w-full max-w-sm flex-col gap-3 rounded-2xl border bg-panel p-3",
        changing ? "border-enmo" : "border-line",
      )}
    >
      <p dir="auto" className="px-1 text-sm text-paper/90">
        {tMessage(message.content)}
      </p>
      <div style={frame} className="relative w-full overflow-hidden rounded-xl bg-raised">
        {/* Served straight from Storage: there is no image optimiser to route it through. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={picture.url}
          alt={pictureAlt(picture.version)}
          decoding="async"
          draggable={false}
          className="absolute inset-0 size-full object-cover"
        />
        {picture.standIn ? (
          <span className="absolute top-2 start-2 rounded-full bg-void/85 px-2.5 py-1 text-xs font-semibold text-paper">
            {t("Test picture")}
          </span>
        ) : null}
      </div>
      <div className="flex flex-col gap-1 px-1">
        <p className="text-xs font-semibold text-paper">
          {rich("Version {version}", { version: picture.version })}
        </p>
        <Understood>{picture.understood}</Understood>
        {picture.standIn ? (
          <p className="text-xs leading-relaxed text-paper/90">
            {t("This is a test picture drawn by the test server, not a real render.")}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <ButtonLink href={labPicturesHref(clientId, picture.assetId)} variant="primary" size="sm">
          {t("Open in EnmoLab")}
        </ButtonLink>
        <DownloadLink
          url={picture.url}
          name={pictureFileName(picture.version)}
          className={buttonClasses("secondary", "sm")}
        />
        {changeable && picture.assetId ? (
          <Button
            size="sm"
            aria-pressed={changing}
            className={changing ? "border-enmo! text-enmo!" : undefined}
            onClick={() =>
              onRequestChange(
                changing ? null : { assetId: picture.assetId!, version: picture.version },
              )
            }
          >
            {t("Request a change")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** The one question, "an image or a campaign?", with its answers as buttons. */
function QuestionCard({
  threadId,
  message,
  canPost,
}: {
  threadId: string;
  message: Message<"INTENT">;
  canPost: boolean;
}) {
  const router = useRouter();
  const choose = useChooseIntent(threadId);
  const lookup = useConversationLookup();
  const { chosen, options } = message.payload;
  const settled = chosen !== null || choose.isSuccess;

  function answer(intent: CreationIntent) {
    choose.mutate(
      { messageId: message.id, intent },
      {
        onSuccess: (next) => {
          // A campaign has a conversation of its own: go to it.
          if (next.threadId === threadId) return;
          void lookup(next.threadId).then(
            (conversation) => router.push(conversationHref(conversation)),
            // The note the Manager leaves here links to the campaign as well.
            () => undefined,
          );
        },
      },
    );
  }

  return (
    <div role="group" aria-labelledby={`question-${message.id}`} className="flex flex-col gap-3">
      <p
        id={`question-${message.id}`}
        dir="auto"
        className="text-[15px] leading-relaxed text-paper/90"
      >
        {tMessage(message.content)}
      </p>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <Button
            key={option}
            size="sm"
            aria-pressed={chosen === option}
            disabled={settled || !canPost || choose.isPending}
            onClick={() => answer(option)}
          >
            {INTENT_LABEL[option]}
          </Button>
        ))}
      </div>
      {chosen ? (
        <p className="text-xs font-medium text-steel">
          {rich("Chosen: {chosen}", { chosen: INTENT_LABEL[chosen] })}
        </p>
      ) : !canPost ? (
        <p className="text-xs text-steel">
          {t("Your account can read this, but can't answer it.")}
        </p>
      ) : null}
      {choose.isError ? <FormAlert>{errorMessage(choose.error)}</FormAlert> : null}
    </div>
  );
}
