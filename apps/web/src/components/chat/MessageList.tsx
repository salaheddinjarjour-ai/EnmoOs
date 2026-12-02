"use client";

import { intlLocale, t, tMessage } from "@/i18n";
import type { AgentTaskDto, CampaignDto, ChatMessageDto, PostDto } from "@enmo/shared";
import type { ReactNode } from "react";
import { AgentAvatar } from "@/components/agent/AgentAvatar";
import { AgentSignature } from "@/components/agent/AgentSignature";
import { useAgentActivity } from "@/components/agent-activity/AgentActivityProvider";
import type { HealthReading } from "@/components/health/health-model";
import { Name } from "@/components/ui/Name";
import { formatDateTime } from "@/components/ui/time";
import { UserText } from "@/components/ui/UserText";
import { BriefCard } from "./BriefCard";
import { ClarifyCard, type ClarifyReply } from "./ClarifyCard";
import { EscalationCard } from "./EscalationCard";
import { PlanCard } from "./PlanCard";
import { PostCardsMessage } from "./PostCardsMessage";
import { isBusy, ProgressFeed } from "./ProgressFeed";
import {
  clarifyState,
  groupThread,
  teamSummary,
  type ThreadItem,
  latestCardMessage,
  managerNotes,
} from "./thread-model";

/*
 * The thread, Claude-style: the team's turns as bubbles on the right, the Arsenal's messages on
 * the left (the other way round in Arabic), each signed with the agent's avatar and name (mono).
 * Structured messages render as their cards; everything else is plain text. The Manager's note on a
 * step that didn't go through links to its activity, where the failed call is.
 *
 * What a person or an agent wrote stays as written. The sentences the server's own code writes
 * (a step that failed, a share of the work that settled) are said in the app's language (Said).
 */

const TIME = new Intl.DateTimeFormat(intlLocale("en-GB"), { hour: "2-digit", minute: "2-digit" });

export interface MessageListProps {
  campaign: CampaignDto;
  messages: readonly ChatMessageDto[];
  posts: ReadonlyMap<string, PostDto> | undefined;
  tasks: ReadonlyMap<string, AgentTaskDto> | undefined;
  /**
   * What the health list says about the steps that are stopped now, by the id of the escalation
   * message whose card carries it (stoppedStepReadings).
   */
  readings?: ReadonlyMap<string, HealthReading>;
  /** Answers the open clarifying question; null when the viewer can't post. */
  clarifyReply: ClarifyReply | null;
}

export function MessageList({
  campaign,
  messages,
  posts,
  tasks,
  readings,
  clarifyReply,
}: MessageListProps) {
  const owners = latestCardMessage(messages);
  const notes = managerNotes(messages);
  const activity = useAgentActivity();
  return (
    <ol aria-label={t("Conversation")} className="flex flex-col gap-8">
      {groupThread(messages).map((item) => {
        if (item.kind === "team") return <TeamMessage key={item.id} item={item} />;
        const { message } = item;
        if (message.role === "USER") return <UserMessage key={message.id} message={message} />;
        if (message.role === "SYSTEM") {
          return (
            <li key={message.id} className="text-center text-xs text-steel font-medium">
              <UserText>{tMessage(message.content)}</UserText>
            </li>
          );
        }
        return (
          <AgentMessage key={message.id} message={message}>
            {renderBody(message)}
          </AgentMessage>
        );
      })}
    </ol>
  );

  function renderBody(message: ChatMessageDto): ReactNode {
    switch (message.kind) {
      case "TEXT":
        return activity && notes.has(message.id) ? (
          <>
            <Said>{message.content}</Said>
            <button
              type="button"
              onClick={() => activity.open("MANAGER")}
              aria-label={t("See what happened in the Manager's activity")}
              className="w-fit text-xs font-medium text-paper/75 transition-colors duration-200 hover:text-paper"
            >
              {t("See what happened")}{" "}
              <span aria-hidden className="flip-rtl">
                →
              </span>
            </button>
          </>
        ) : (
          <Said>{message.content}</Said>
        );
      case "CLARIFY": {
        const state = clarifyState(messages, message.id);
        const open = state.isLatest && !state.answered && campaign.status === "BRIEFING";
        return (
          <ClarifyCard
            payload={message.payload}
            reply={open ? clarifyReply : null}
            answered={state.answered}
          />
        );
      }
      case "BRIEF":
        return (
          <>
            <Text>{message.content}</Text>
            <BriefCard payload={message.payload} />
          </>
        );
      case "PLAN":
        // The message text is the plan summary, which the card shows with the plan.
        return <PlanCard graphId={message.payload.graphId} version={message.payload.version} />;
      case "PROGRESS":
        // groupThread folds it into the team's row.
        return null;
      case "POST_CARD":
        return (
          <>
            <Said>{message.content}</Said>
            <PostCardsMessage
              messageId={message.id}
              payload={message.payload}
              posts={posts}
              owners={owners}
            />
          </>
        );
      case "ESCALATION":
        return (
          <>
            {message.content ? <Said>{message.content}</Said> : null}
            <EscalationCard
              campaignId={campaign.id}
              payload={message.payload}
              task={tasks?.get(message.payload.taskId)}
              reading={readings?.get(message.id)}
            />
          </>
        );
      case "IMAGE":
      case "INTENT":
      case "MOVED":
      case "ANSWER":
        // A quick conversation's kinds (QuickMessages draws them); never written to a campaign's
        // chat, so here they read as their plain text.
        return <Text>{message.content}</Text>;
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

/** A line that may be one of the server's own sentences. */
function Said({ children }: { children: string }) {
  return <Text>{tMessage(children)}</Text>;
}

/** Every agent message reads as the Manager's: the team reports to it, not to the person. */
function AgentMessage({ message, children }: { message: ChatMessageDto; children: ReactNode }) {
  return (
    <li className="flex gap-3.5" data-kind={message.kind}>
      <AgentAvatar agent="MANAGER" size="sm" className="mt-0.5" />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <AgentSignature agent="MANAGER" at={message.createdAt} />
        {children}
      </div>
    </li>
  );
}

/** The team's work as one line, with who did what on request. */
function TeamMessage({ item }: { item: Extract<ThreadItem, { kind: "team" }> }) {
  const active = item.progress?.payload.aggregate.some(isBusy) ?? false;
  return (
    <li className="flex gap-3.5" data-kind="TEAM">
      <AgentAvatar agent="MANAGER" size="sm" active={active} className="mt-0.5" />
      <details className="group min-w-0 flex-1">
        <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-x-2 text-sm text-paper/90">
          <span aria-live="polite">{teamSummary(item)}</span>
          <span className="text-xs text-steel underline decoration-steel/40 underline-offset-4 group-open:hidden">
            {t("Show")}
          </span>
          <span className="hidden text-xs text-steel underline decoration-steel/40 underline-offset-4 group-open:inline">
            {t("Hide")}
          </span>
        </summary>
        <div className="mt-3 flex flex-col gap-3">
          {item.progress ? <ProgressFeed payload={item.progress.payload} /> : null}
          {item.lines.length > 0 ? (
            <ol className="flex flex-col gap-2 border-s border-line ps-4">
              {item.lines.map((message) => (
                <li key={message.id} className="text-sm leading-relaxed text-paper/80">
                  <span className="me-2 tabular-nums text-xs text-steel">
                    {TIME.format(new Date(message.createdAt))}
                  </span>
                  <UserText>{tMessage(message.content)}</UserText>
                </li>
              ))}
            </ol>
          ) : null}
        </div>
      </details>
    </li>
  );
}

function UserMessage({ message }: { message: ChatMessageDto }) {
  return (
    <li className="flex justify-end" data-kind="USER">
      <div className="flex max-w-[min(38rem,85%)] flex-col gap-2 rounded-2xl rounded-ee-md border border-line bg-paper/[0.05] px-4 py-3">
        <p dir="auto" className="text-[15px] leading-relaxed whitespace-pre-wrap text-paper">
          {message.content}
        </p>
        <p className="text-end text-xs text-steel font-medium">
          {message.author ? <Name>{message.author.name}</Name> : t("You")} ·{" "}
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
