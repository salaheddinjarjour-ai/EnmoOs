"use client";

import { t, tPlural } from "@/i18n";
import type { AgentTaskDto, CampaignDto, ChatMessageDto, PostDto } from "@enmo/shared";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { AgentActivityProvider } from "@/components/agent-activity/AgentActivityProvider";
import { ActivityView } from "@/components/campaign/ActivityView";
import { AgentsView } from "@/components/campaign/AgentsView";
import { CampaignHeader } from "@/components/campaign/CampaignHeader";
import {
  campaignTools,
  headerState,
  needsAttention,
  VIEW_PARAM,
  viewOf,
  viewSearch,
  type CampaignView,
} from "@/components/campaign/campaign-view-model";
import { DeliverablesTracker } from "@/components/campaign/DeliverablesTracker";
import { PlanSummaryCard } from "@/components/campaign/PlanSummaryCard";
import { PlanView } from "@/components/campaign/PlanView";
import {
  hasStoppedStep,
  stoppedStepReadings,
  type EscalationRef,
  type HealthReading,
} from "@/components/health/health-model";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { Glyph } from "@/components/ui/NavIcon";
import { FormAlert } from "@/components/ui/Field";
import { LoadingRegion, Skeleton, SkeletonText } from "@/components/ui/Skeleton";
import { useApprovals } from "@/hooks/useApprovals";
import { useCampaignResults } from "@/hooks/useCampaignRecord";
import { useCampaign, useCampaignTasks } from "@/hooks/useCampaigns";
import { usePosts } from "@/hooks/usePosts";
import { useCampaignHealth } from "@/hooks/useSystemHealth";
import { useTaskGraph } from "@/hooks/useTaskGraph";
import { usePostMessage, useThreadMessages } from "@/hooks/useThread";
import { ApiError, errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";
import { useConversationFold } from "@/lib/conversation-fold";
import { usePageTools } from "@/lib/page-tools";
import { useRealtimeThread } from "@/lib/realtime";
import { ApproveAllBar } from "./ApproveAllBar";
import type { ClarifyReply } from "./ClarifyCard";
import { Composer } from "./Composer";
import { MessageList } from "./MessageList";
import { DraftsInProgress } from "./DraftsInProgress";
import { ThinkingIndicator } from "./ThinkingIndicator";
import { ThreadExtras } from "./ThreadExtras";
import { useReplyDeadline } from "./use-reply-deadline";
import {
  agentsAtWork,
  composerMode,
  hasPosts,
  managerThinking,
  requestsWithCards,
} from "./thread-model";

/*
 * One campaign's page, in four views that share one header (the campaign, where it stands, and
 * the one thing to do next). The views are the right rail's tools, and the open one is in the
 * address (`?view=`; Chat has none):
 *   Chat      the plan in two lines, what the plan is making post by post, then the conversation
 *             (MASTER_PLAN §03 "The Brief"): the brief, the plan card, live progress and the post
 *             cards landing in approval. The conversation folds; approve-all and the composer stay
 *             pinned to the bottom either way.
 *   Plan      the newest plan, laid out to be read before it starts.
 *   Agents    what each agent has produced, and what was decided along the way.
 *   Activity  what the system recorded, event by event.
 * The page streams the conversation's events while it is open (lib/realtime). The progress rows,
 * the Manager's thinking line and its note on a step that didn't go through open the activity
 * drawer: what each agent is thinking and writing, live, and why a call failed.
 */

export function CampaignThread({ campaignId }: { campaignId: string }) {
  const campaign = useCampaign(campaignId);

  if (campaign.isPending) {
    return (
      <LoadingRegion label={t("Loading the campaign")}>
        <Skeleton className="mb-4 h-4 w-40" />
        <Skeleton className="mb-10 h-10 w-2/3" />
        <SkeletonText lines={4} className="max-w-2xl" />
      </LoadingRegion>
    );
  }
  if (campaign.isError) {
    const missing = campaign.error instanceof ApiError && campaign.error.status === 404;
    return (
      <div className="flex flex-col items-start gap-4">
        <FormAlert>
          {missing ? t("This campaign doesn't exist.") : errorMessage(campaign.error)}
        </FormAlert>
        <div className="flex gap-2">
          <Link
            href="/brief"
            className="text-sm text-steel underline underline-offset-4 hover:text-paper"
          >
            {t("Back to Brief")}
          </Link>
          {missing ? null : (
            <Button size="sm" onClick={() => void campaign.refetch()}>
              {t("Try again")}
            </Button>
          )}
        </div>
      </div>
    );
  }
  return <Thread campaign={campaign.data} />;
}

/** Where "Answer the question", "Ask for a plan change" and "Review N posts" put the reader. */
type ChatTarget = "reply" | "composer" | "posts";

function Thread({ campaign }: { campaign: CampaignDto }) {
  useRealtimeThread(campaign.threadId);
  const pathname = usePathname();
  const params = useSearchParams();
  // The open view lives in the address, so the rail's tools, a link and the page agree.
  const view = viewOf(params.get(VIEW_PARAM));
  usePageTools(campaignTools(campaign.id, view));
  // The address is rewritten in place (the router follows the History API), so the view changes
  // at once and what is typed in the composer stays where it is.
  const setView = (next: CampaignView) =>
    window.history.replaceState(null, "", `${pathname}${viewSearch(params.toString(), next)}`);

  const messages = useThreadMessages(campaign.threadId);
  const producing = hasPosts(campaign);
  const posts = usePosts({ campaignId: campaign.id }, { enabled: producing });
  const approvals = useApprovals({ campaignId: campaign.id }, { enabled: producing });
  // The steps the Arsenal handed to a person: each time one stopped, an escalation card in the chat.
  const escalations = useMemo(
    () =>
      (messages.data ?? []).flatMap((message): EscalationRef[] =>
        message.kind === "ESCALATION"
          ? [{ messageId: message.id, taskId: message.payload.taskId, at: message.createdAt }]
          : [],
      ),
    [messages.data],
  );
  const hasEscalations = escalations.length > 0;
  // The deliverables read each post's steps from its tasks; escalation cards, whether theirs is
  // still open.
  const tasks = useCampaignTasks(campaign.id, { enabled: producing || hasEscalations });
  const latest = campaign.latestGraph;
  const graph = useTaskGraph(latest?.id ?? "", { enabled: latest !== null });
  const results = useCampaignResults(campaign.id, {
    enabled: producing || view === "agents" || view === "activity",
  });
  const canPost = useCan("chat.post");
  const canRequestChanges = useCan("plan.requestChanges");
  const reply = usePostMessage(campaign.threadId);
  const [conversationOpen, setConversationOpen] = useConversationFold(campaign.id);

  const postsById = useMemo(
    () =>
      posts.data ? new Map<string, PostDto>(posts.data.map((post) => [post.id, post])) : undefined,
    [posts.data],
  );
  const reviewable = useMemo(
    () =>
      approvals.data && messages.data
        ? requestsWithCards(approvals.data, messages.data)
        : undefined,
    [approvals.data, messages.data],
  );
  const tasksById = useMemo(
    () =>
      tasks.data
        ? new Map<string, AgentTaskDto>(tasks.data.map((task) => [task.id, task]))
        : undefined,
    [tasks.data],
  );
  // What the health list says about the steps that are stopped now, for their cards: one read
  // for the page, made only while a step is stopped, and read again with the tasks. A reading
  // goes on a step's newest card, and only when it is about the stop that stands.
  const health = useCampaignHealth(campaign.id, {
    enabled: hasStoppedStep(
      escalations.map((escalation) => escalation.taskId),
      tasksById,
    ),
  });
  const readings = useMemo(
    () => stoppedStepReadings(escalations, tasksById, health.data),
    [escalations, tasksById, health.data],
  );

  const clarifyReply: ClarifyReply | null = canPost
    ? {
        send: async (text) => {
          try {
            await reply.mutateAsync(text);
            return true;
          } catch {
            return false;
          }
        },
        pending: reply.isPending,
        error: reply.error,
      }
    : null;

  const waitingApprovals =
    reviewable?.filter((request) => request.status === "PENDING" && request.canDecide).length ?? 0;
  const header = messages.data
    ? headerState({
        campaign,
        messages: messages.data,
        waitingApprovals,
        needsAttention: results.data ? needsAttention(results.data.agents) : false,
      })
    : null;
  const canAskChange =
    canRequestChanges &&
    messages.data !== undefined &&
    composerMode(campaign, messages.data).kind === "plan-changes";

  // A view starts at its top. A step that leads into the chat (below) then moves to its target.
  const shownView = useRef(view);
  useEffect(() => {
    if (shownView.current === view) return;
    shownView.current = view;
    window.scrollTo({ top: 0 });
  }, [view]);

  const chat = useRef<HTMLDivElement>(null);
  const target = useRef<ChatTarget | null>(null);
  const [asked, setAsked] = useState(0);
  function goToChat(next: ChatTarget) {
    target.current = next;
    // The question and the post cards are in the conversation: it has to be open to reach them.
    if (next !== "composer" && !conversationOpen) setConversationOpen(true);
    if (view !== "chat") setView("chat");
    setAsked((count) => count + 1);
  }
  useEffect(() => {
    const wanted = target.current;
    const root = chat.current;
    // Waits for the chat to be the open view (the address changes a moment after the click).
    if (!wanted || !root || view !== "chat") return;
    target.current = null;
    if (wanted === "posts") {
      const card =
        root.querySelector<HTMLElement>('[data-post-card][data-waiting="true"]') ??
        root.querySelector<HTMLElement>("[data-post-card]");
      card?.focus({ preventScroll: true });
      card?.scrollIntoView({ block: "start", behavior: "smooth" });
      return;
    }
    const field =
      (wanted === "reply"
        ? root.querySelector<HTMLTextAreaElement>(
            'section[aria-label="Clarifying question"] textarea:not(:disabled)',
          )
        : null) ??
      root.querySelector<HTMLTextAreaElement>("[data-composer] textarea:not(:disabled)");
    field?.focus({ preventScroll: true });
    field?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [view, asked, conversationOpen]);

  function takeStep() {
    const step = header?.step;
    if (!step) return;
    switch (step.kind) {
      case "answer":
        goToChat("reply");
        break;
      // Already on the view the step leads to: bring what it is about into view instead.
      case "plan":
        if (view === "plan") reveal("[data-plan-decision]");
        else setView("plan");
        break;
      case "attention":
        if (view === "agents") reveal('[data-agent-state="needs_attention"]');
        else setView("agents");
        break;
      case "posts":
        goToChat("posts");
        break;
      case "none":
        break;
    }
  }

  return (
    <AgentActivityProvider campaignId={campaign.id}>
      <div className="mx-auto flex w-full max-w-4xl flex-col">
        <CampaignHeader
          campaign={campaign}
          view={view}
          working={campaign.status === "PRODUCING" && agentsAtWork(messages.data ?? [])}
          state={header}
          onStep={takeStep}
          onView={setView}
        />

        {/* The chat stays mounted under the other views, so a reply being typed is not lost. */}
        <div ref={chat} hidden={view !== "chat"}>
          {latest ? (
            <PlanSummaryCard
              version={latest.version}
              graph={graph}
              canAskChange={canAskChange}
              onReview={() => setView("plan")}
              onAskChange={() => goToChat("composer")}
            />
          ) : null}
          {producing ? (
            <DeliverablesTracker
              posts={posts}
              tasks={tasks}
              videoOutput={graph.data?.media.videoOutput}
            />
          ) : null}

          <Conversation
            messages={messages.data}
            open={conversationOpen}
            onToggle={() => setConversationOpen(!conversationOpen)}
          >
            {messages.isPending ? (
              <LoadingRegion label={t("Loading the thread")}>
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
              <ThreadBody
                campaign={campaign}
                messages={messages.data}
                posts={postsById}
                tasks={tasksById}
                readings={readings}
                clarifyReply={clarifyReply}
              />
            )}
          </Conversation>
          <DraftsInProgress campaign={campaign} messages={messages.data} posts={posts.data} />
          {/* What comes after the posts (the client's review link, the contract, the media plan)
              follows them, so the conversation and the post cards are what a reader meets first. */}
          <ThreadExtras campaign={campaign} />

          <div
            data-composer
            className="sticky bottom-[var(--shell-bottom)] z-10 mt-8 flex flex-col gap-3 bg-linear-to-t from-void via-void/95 to-void/0 pt-6 pb-3 max-sm:-mx-2 sm:mt-10 sm:pb-6"
          >
            {reviewable ? <ApproveAllBar requests={reviewable} /> : null}
            {messages.data ? <Composer campaign={campaign} messages={messages.data} /> : null}
          </div>
        </div>

        {view === "plan" ? (
          <PlanView campaign={campaign} graph={latest ? graph : null} posts={posts.data} />
        ) : view === "agents" ? (
          <AgentsView results={results} onOpenActivity={() => setView("activity")} />
        ) : view === "activity" ? (
          <ActivityView
            campaignId={campaign.id}
            results={results}
            graph={latest ? (graph.data ?? null) : null}
            posts={posts.data}
          />
        ) : null}
      </div>
    </AgentActivityProvider>
  );
}

/**
 * The conversation as a section that folds: its title and how many messages it holds, and under
 * it the conversation itself. Folded, it stays in the page (hidden), so nothing in it is lost.
 */
function Conversation({
  messages,
  open,
  onToggle,
  children,
}: {
  messages: readonly ChatMessageDto[] | undefined;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  const bodyId = useId();
  // The live progress line is the team's work, not a message someone wrote.
  const count = messages?.filter((message) => message.kind !== "PROGRESS").length;
  return (
    <section aria-label={t("Conversation section")} className="flex flex-col">
      <h2 className="mb-6">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={onToggle}
          className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-line bg-panel px-4 text-start transition-colors duration-200 hover:bg-raised"
        >
          <span className="flex flex-wrap items-baseline gap-x-2.5">
            <span className="font-display text-base font-semibold tracking-tight text-paper">
              {t("Conversation")}
            </span>
            {count === undefined ? null : (
              <span className="text-xs tabular-nums text-steel">
                {tPlural(count, { one: "{count} message", other: "{count} messages" })}
              </span>
            )}
          </span>
          <Glyph
            d="m4 6 4 4 4-4"
            className={cx(
              "size-4 text-steel transition-transform duration-200",
              open && "rotate-180",
            )}
          />
        </button>
      </h2>
      <div id={bodyId} hidden={!open}>
        {children}
      </div>
    </section>
  );
}

function ThreadBody({
  campaign,
  messages,
  posts,
  tasks,
  readings,
  clarifyReply,
}: {
  campaign: CampaignDto;
  messages: ChatMessageDto[];
  posts: ReadonlyMap<string, PostDto> | undefined;
  tasks: ReadonlyMap<string, AgentTaskDto> | undefined;
  readings: ReadonlyMap<string, HealthReading>;
  clarifyReply: ClarifyReply | null;
}) {
  const endRef = useRef<HTMLDivElement>(null);
  useReplyDeadline(campaign, messages);
  const thinking = managerThinking(campaign, messages);
  const count = messages.length;

  // Follow new messages while the reader is at the bottom. A page opened on a long conversation
  // stays at its top, where the campaign's header and its next step are: null until the first
  // messages are drawn, then whether the bottom of the page is in view.
  const followRef = useRef<boolean | null>(null);
  useEffect(() => {
    const onScroll = () => {
      followRef.current = atBottom();
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => {
    if (followRef.current === null) {
      followRef.current = atBottom();
      return;
    }
    if (followRef.current) endRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [count, thinking]);

  return (
    <>
      <MessageList
        campaign={campaign}
        messages={messages}
        posts={posts}
        tasks={tasks}
        readings={readings}
        clarifyReply={clarifyReply}
      />
      {thinking ? (
        <div className="mt-8">
          <ThinkingIndicator
            campaignId={campaign.id}
            label={
              messages.at(-1)?.kind === "BRIEF" || campaign.status === "PLANNING"
                ? t("Manager is drafting the plan…")
                : t("Manager is thinking…")
            }
          />
        </div>
      ) : null}
      {/* Scrolled to with the floating message box's height to spare, so it covers nothing. */}
      <div ref={endRef} className="scroll-mb-56" />
    </>
  );
}

/** Scrolls to the first match and puts the keyboard on its first control, when it has one. */
function reveal(selector: string): void {
  const found = document.querySelector<HTMLElement>(selector);
  if (!found) return;
  found.querySelector<HTMLElement>("button, a[href]")?.focus({ preventScroll: true });
  found.scrollIntoView({ block: "center", behavior: "smooth" });
}

function atBottom(): boolean {
  return window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 240;
}
