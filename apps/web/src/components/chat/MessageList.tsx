"use client";

import type { AgentTaskDto, CampaignDto, ChatMessageDto, PostDto } from "@enmo/shared";
import type { ReactNode } from "react";
import { AgentAvatar } from "@/components/agent/AgentAvatar";
import { AgentSignature } from "@/components/agent/AgentSignature";
import { useAgentActivity } from "@/components/agent-activity/AgentActivityProvider";
import { Name } from "@/components/ui/Name";
import { formatDateTime } from "@/components/ui/time";
import { BriefCard } from "./BriefCard";
import { ClarifyCard, type ClarifyReply } from "./ClarifyCard";
import { EscalationCard } from "./EscalationCard";
import { PlanCard } from "./PlanCard";
import { PostCardsMessage } from "./PostCardsMessage";
import { isBusy, ProgressFeed } from "./ProgressFeed";
import {
  batchSummary,
  clarifyState,
  groupBatchLines,
  latestCardMessage,
  managerNotes,
} from "./thread-model";

/*
 * The thread, Claude-style: the team's turns as bubbles on the right, the Arsenal's messages on
 * the left, each signed with the agent's avatar and name (mono). Structured messages render as
 * their cards; everything else is plain text. The Manager's note on a step that didn't go through
 * links to its activity, where the failed call is.
 */

const TIME = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });

export interface MessageListProps {
  campaign: CampaignDto;
  messages: readonly ChatMessageDto[];
  posts: ReadonlyMap<string, PostDto> | undefined;
  tasks: ReadonlyMap<string, AgentTaskDto> | undefined;
  /** Answers the open clarifying question; null when the viewer can't post. */
  clarifyReply: ClarifyReply | null;
}

export function MessageList({ campaign, messages, posts, tasks, clarifyReply }: MessageListProps) {
  const owners = latestCardMessage(messages);
  const notes = managerNotes(messages);
  const activity = useAgentActivity();
  return (
    <ol aria-label="Conversation" className="flex flex-col gap-8">
      {groupBatchLines(messages).map((item) => {
        if (item.kind === "batch") {
          return <BatchMessage key={item.id} messages={item.messages} />;
        }
        const { message } = item;
        if (message.role === "USER") return <UserMessage key={message.id} message={message} />;
        if (message.role === "SYSTEM") {
          return (
            <li key={message.id} className="text-center text-xs text-steel font-medium">
              {message.content}
            </li>
          );
        }
        return (
          <AgentMessage
            key={message.id}
            message={message}
            active={message.kind === "PROGRESS" && message.payload.aggregate.some(isBusy)}
          >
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
            <Text>{message.content}</Text>
            <button
              type="button"
              onClick={() => activity.open("MANAGER")}
              aria-label="See what happened in the Manager's activity"
              className="w-fit text-xs font-medium text-paper/75 transition-colors duration-200 hover:text-paper"
            >
              See what happened <span aria-hidden>→</span>
            </button>
          </>
        ) : (
          <Text>{message.content}</Text>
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
        return <ProgressFeed payload={message.payload} />;
      case "POST_CARD":
        return (
          <>
            <Text>{message.content}</Text>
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
            {message.content ? <Text>{message.content}</Text> : null}
            <EscalationCard
              campaignId={campaign.id}
              payload={message.payload}
              task={tasks?.get(message.payload.taskId)}
            />
          </>
        );
    }
  }
}

function Text({ children }: { children: ReactNode }) {
  return (
    <p className="text-[15px] leading-relaxed whitespace-pre-wrap text-paper/90">{children}</p>
  );
}

function AgentMessage({
  message,
  active,
  children,
}: {
  message: ChatMessageDto;
  active: boolean;
  children: ReactNode;
}) {
  const agent = message.agent ?? "MANAGER";
  return (
    <li className="flex gap-3.5" data-kind={message.kind}>
      <AgentAvatar agent={agent} size="sm" active={active} className="mt-0.5" />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <AgentSignature agent={agent} at={message.createdAt} />
        {children}
      </div>
    </li>
  );
}

/**
 * A run of settled lines ("Copywriter ✓ 3/3 — copy drafted.") as one update: who is done, and
 * the lines on request, so the thread ends on the deliverable's card rather than on status.
 */
function BatchMessage({ messages }: { messages: readonly ChatMessageDto[] }) {
  const last = messages.at(-1)!;
  return (
    <li className="flex gap-3.5" data-kind="BATCH">
      <AgentAvatar agent={last.agent ?? "MANAGER"} size="sm" className="mt-0.5" />
      <details className="group min-w-0 flex-1">
        <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-x-2 text-sm text-paper/85">
          <span>{batchSummary(messages)}</span>
          <span className="text-xs font-medium text-steel">
            · {messages.length} updates · {TIME.format(new Date(last.createdAt))}
          </span>
          <span className="text-xs text-steel underline decoration-steel/40 underline-offset-4 group-open:hidden">
            Show
          </span>
          <span className="hidden text-xs text-steel underline decoration-steel/40 underline-offset-4 group-open:inline">
            Hide
          </span>
        </summary>
        <ol className="mt-3 flex flex-col gap-2 border-l border-line pl-4">
          {messages.map((message) => (
            <li key={message.id} className="text-sm leading-relaxed text-paper/80">
              <span className="mr-2 tabular-nums text-xs text-steel">
                {TIME.format(new Date(message.createdAt))}
              </span>
              {message.content}
            </li>
          ))}
        </ol>
      </details>
    </li>
  );
}

function UserMessage({ message }: { message: ChatMessageDto }) {
  return (
    <li className="flex justify-end" data-kind="USER">
      <div className="flex max-w-[min(38rem,85%)] flex-col gap-2 rounded-2xl rounded-br-md border border-line bg-paper/[0.05] px-4 py-3">
        <p dir="auto" className="text-[15px] leading-relaxed whitespace-pre-wrap text-paper">
          {message.content}
        </p>
        <p className="text-right text-xs text-steel font-medium">
          {message.author ? <Name>{message.author.name}</Name> : "You"} ·{" "}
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
