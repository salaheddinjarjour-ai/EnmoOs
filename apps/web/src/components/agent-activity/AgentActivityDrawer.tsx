"use client";

import { intlLocale, rich, t, tMessage } from "@/i18n";
import type { AgentName, AgentRunDto, Issue } from "@enmo/shared";
import { AGENT_LABEL } from "@/i18n/shared";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { AgentAvatar } from "@/components/agent/AgentAvatar";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { cx } from "@/components/ui/cx";
import { Skeleton } from "@/components/ui/Skeleton";
import { UserText } from "@/components/ui/UserText";
import { useAgentRun, useAgentRuns, useLiveAttempts } from "@/hooks/useAgentActivity";
import { useCampaignTasks } from "@/hooks/useCampaigns";
import {
  actionLabel,
  defaultSelection,
  issuesLabel,
  outcomeOf,
  OUTCOME_LABEL,
  parsedReply,
  selectionForTask,
  summaryLine,
  workItems,
  type AttemptView,
  type WorkItem,
  type WorkState,
} from "./activity-model";
import { JsonView } from "./JsonView";

/*
 * What one agent is doing on a campaign (DESIGN §G "activity drawer"), opened from its progress
 * row, the Manager's thinking line or its note on a failed step ("See what happened"). Left: its
 * work, one entry per call (the post, what it was doing, live / done / sent back), queued work
 * last. Right: the chosen call, attempt by attempt: what the agent thought, what it wrote (live,
 * with a cursor, while it streams) and, once it finished, the result as a readable tree and why an
 * attempt was sent back. Built on the native <dialog> anchored right, like PostDetailDrawer.
 */

export function AgentActivityDrawer({
  campaignId,
  agent,
  taskId = null,
  open,
  onClose,
}: {
  campaignId: string;
  agent: AgentName | null;
  /** The task whose work to open on; without one, the agent's live or latest work. */
  taskId?: string | null;
  open: boolean;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className={cx(
        "fixed inset-y-0 end-0 start-auto m-0 h-dvh max-h-dvh w-full max-w-4xl overflow-visible bg-transparent p-0 text-paper",
        "backdrop:bg-void/70 backdrop:backdrop-blur-sm",
        "translate-x-0 opacity-100 transition-[opacity,translate] duration-300 ease-enmo starting:translate-x-6 starting:opacity-0 rtl:starting:-translate-x-6 max-sm:starting:translate-x-full max-sm:starting:opacity-100 max-sm:rtl:starting:-translate-x-full",
      )}
    >
      {open && agent ? (
        <DrawerBody
          campaignId={campaignId}
          agent={agent}
          taskId={taskId}
          titleId={titleId}
          onClose={onClose}
        />
      ) : null}
    </dialog>
  );
}

const STATE_BADGE: Readonly<Record<WorkState, { tone: BadgeTone; label: string }>> = {
  live: { tone: "positive", label: t("Live##agent") },
  waiting: { tone: "neutral", label: t("Rendering") },
  queued: { tone: "muted", label: t("Queued") },
  done: { tone: "neutral", label: t("Done") },
  retrying: { tone: "warning", label: t("Retrying") },
  stopped: { tone: "negative", label: t("Needs a human") },
  failed: { tone: "negative", label: t("Call failed") },
};

function DrawerBody({
  campaignId,
  agent,
  taskId,
  titleId,
  onClose,
}: {
  campaignId: string;
  agent: AgentName;
  taskId: string | null;
  titleId: string;
  onClose: () => void;
}) {
  const tasks = useCampaignTasks(campaignId);
  const runs = useAgentRuns(campaignId);
  const live = useLiveAttempts(campaignId);
  const loading = tasks.isPending || runs.isPending || live.isPending;
  const failed = tasks.isError || runs.isError;

  const items = useMemo(
    () =>
      workItems(agent, {
        tasks: tasks.data ?? [],
        runs: runs.data ?? [],
        live: live.data ?? [],
      }),
    [agent, tasks.data, runs.data, live.data],
  );
  const [picked, setPicked] = useState<string | null>(null);
  const pinned = picked && items.some((item) => item.id === picked) ? picked : null;
  const asked = taskId ? selectionForTask(items, taskId) : null;
  const selectedId = pinned ?? asked ?? defaultSelection(items);
  const selected = items.find((item) => item.id === selectedId) ?? null;
  // Once the chosen work has something to show it stays chosen, so the pane doesn't jump away
  // when it finishes; until then (queued work) it follows whatever starts first.
  if (!pinned && selected && selected.attempts.length > 0) setPicked(selected.id);
  const working = items.some((item) => item.state === "live");

  return (
    <div className="flex h-full flex-col border-s border-line bg-panel shadow-[0_40px_120px_-40px_rgb(0_0_0/0.9)]">
      <header className="flex items-start justify-between gap-3 border-b border-line px-4 pt-[calc(0.75rem+var(--safe-top))] pb-3 sm:gap-6 sm:px-6 sm:pt-5 sm:pb-4">
        <div className="flex min-w-0 items-center gap-3.5">
          <AgentAvatar agent={agent} size="lg" active={working} />
          <div className="flex min-w-0 flex-col gap-1">
            <p className="text-xs text-steel font-medium">{t("Agent activity")}</p>
            <h2 id={titleId} className="font-display text-xl font-medium tracking-tight">
              {AGENT_LABEL[agent]}
            </h2>
            <p aria-live="polite" className="tabular-nums text-xs text-steel">
              {loading ? t("Loading…") : summaryLine(items)}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("Close")}
          className="-me-2 flex size-9 flex-none items-center justify-center rounded-lg text-steel transition-colors duration-200 hover:text-paper pointer-coarse:-my-1 pointer-coarse:size-11"
        >
          <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor">
            <path d="M3.5 3.5l9 9m0-9l-9 9" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      </header>

      {failed ? (
        <p className="px-6 py-8 text-sm text-steel">
          {t("Couldn't load this agent's work. Close the panel and try again.")}
        </p>
      ) : loading ? (
        <div className="flex flex-col gap-3 px-6 py-6">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-5/6" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : items.length === 0 ? (
        <p className="px-6 py-8 text-sm text-steel">
          {rich("{agent} has nothing on this campaign yet.", { agent: AGENT_LABEL[agent] })}
        </p>
      ) : (
        <div className="grid grid-cols-1 min-h-0 flex-1 grid-rows-[auto_1fr] md:grid-cols-[15rem_1fr] md:grid-rows-1">
          <WorkList items={items} selectedId={selectedId} onPick={setPicked} />
          {selected ? <WorkDetail key={selected.id} item={selected} /> : null}
        </div>
      )}
    </div>
  );
}

function WorkList({
  items,
  selectedId,
  onPick,
}: {
  items: readonly WorkItem[];
  selectedId: string | null;
  onPick: (id: string) => void;
}) {
  return (
    <nav
      aria-label={t("This agent's work")}
      className="flex gap-1.5 overflow-x-auto border-b border-line px-4 py-3 md:flex-col md:overflow-x-visible md:overflow-y-auto md:border-e md:border-b-0 md:px-3 md:py-4"
    >
      {items.map((item) => {
        const selected = item.id === selectedId;
        return (
          <button
            key={item.id}
            type="button"
            aria-current={selected ? "true" : undefined}
            onClick={() => onPick(item.id)}
            className={cx(
              "flex shrink-0 items-center gap-2.5 rounded-lg border px-3 py-2 text-start transition-colors duration-200 md:shrink",
              selected
                ? "border-paper/15 bg-paper/[0.06] text-paper"
                : "border-transparent text-paper/75 hover:bg-paper/[0.03] hover:text-paper",
            )}
          >
            <StateDot state={item.state} />
            {item.postRef ? (
              <span className="tabular-nums text-xs text-steel">{item.postRef}</span>
            ) : null}
            <span className="truncate text-[13px]">{actionLabel(item.agent, item.action)}</span>
            {item.attempts.length > 1 ? (
              <span className="ms-auto tabular-nums text-xs text-steel">
                ×{item.attempts.length}
              </span>
            ) : null}
          </button>
        );
      })}
    </nav>
  );
}

function StateDot({ state }: { state: WorkState }) {
  return (
    <span
      aria-label={STATE_BADGE[state].label}
      role="img"
      className={cx(
        "size-2 shrink-0 rounded-full",
        state === "live" && "animate-agent-pulse bg-enmo",
        state === "waiting" && "bg-paper/60",
        state === "queued" && "border border-steel/60",
        state === "done" && "bg-paper/35",
        state === "retrying" && "bg-amber-300/80",
        (state === "stopped" || state === "failed") && "bg-red-400/80",
      )}
    />
  );
}

function WorkDetail({ item }: { item: WorkItem }) {
  const [picked, setPicked] = useState<string | null>(null);
  const current =
    item.attempts.find((attempt) => attempt.key === picked) ?? item.attempts.at(-1) ?? null;
  const badge = STATE_BADGE[item.state];

  return (
    <section className="flex min-h-0 flex-col overflow-y-auto px-6 py-5">
      <div className="flex flex-wrap items-center gap-2.5">
        {item.postRef ? (
          <span className="tabular-nums text-sm text-steel">{item.postRef}</span>
        ) : null}
        <h3 className="font-display text-lg font-medium tracking-tight">
          {actionLabel(item.agent, item.action)}
        </h3>
        <Badge tone={badge.tone} dot={item.state === "live"}>
          {badge.label}
        </Badge>
      </div>

      {item.attempts.length > 1 ? (
        <div role="tablist" aria-label={t("Attempts")} className="mt-4 flex flex-wrap gap-1.5">
          {item.attempts.map((attempt) => {
            const outcome = outcomeOf(attempt);
            const selected = attempt.key === current?.key;
            return (
              <button
                key={attempt.key}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setPicked(attempt.key)}
                className={cx(
                  "rounded-full border px-3 py-1 tabular-nums text-xs transition-colors duration-200",
                  selected
                    ? "border-paper/25 bg-paper/[0.07] text-paper"
                    : "border-line text-steel hover:text-paper",
                )}
              >
                {rich("Attempt {attempt}<quiet> · {outcome}</quiet>", {
                  attempt: attempt.attempt,
                  quiet: (text) => <span className="text-steel">{text}</span>,
                  outcome: outcome ? OUTCOME_LABEL[outcome] : t("writing##attempt"),
                })}
              </button>
            );
          })}
        </div>
      ) : null}

      {current ? <AttemptPanel key={current.key} attempt={current} /> : <QueuedNote item={item} />}
    </section>
  );
}

function QueuedNote({ item }: { item: WorkItem }) {
  return (
    <p className="mt-6 max-w-prose text-sm leading-relaxed text-steel">
      {item.state === "stopped"
        ? t("This step stopped before the agent wrote anything. Its card in the thread says why.")
        : t(
            "{agent} starts on this once the steps before it are done. What it thinks and writes will stream in here.",
            { agent: AGENT_LABEL[item.agent] },
          )}
    </p>
  );
}

/** What one attempt shows, whichever source it comes from. */
interface AttemptContent {
  thinking: string;
  text: string;
  streaming: boolean;
  issues: readonly Issue[] | null;
  input: unknown;
  meta: string | null;
}

function contentOf(attempt: AttemptView, detail: AgentRunDto | undefined): AttemptContent | null {
  if (attempt.kind === "live") {
    return {
      thinking: attempt.live.thinking,
      text: attempt.live.text,
      streaming: !attempt.live.ended,
      issues: null,
      input: undefined,
      meta: null,
    };
  }
  const { run } = attempt;
  const meta = t("{model} · {input} in · {output} out · {seconds}s", {
    model: run.model,
    input: run.inputTokens.toLocaleString(intlLocale("en-US")),
    output: run.outputTokens.toLocaleString(intlLocale("en-US")),
    seconds: (run.latencyMs / 1000).toFixed(1),
  });
  if (detail) {
    return {
      thinking: detail.thinking ?? "",
      text: detail.responseText ?? "",
      streaming: false,
      issues: detail.validationErrors,
      input: detail.input,
      meta,
    };
  }
  // While the stored copy loads, the text this page watched stream in stands in for it.
  if (attempt.live) {
    return {
      thinking: attempt.live.thinking,
      text: attempt.live.text,
      streaming: false,
      issues: null,
      input: undefined,
      meta,
    };
  }
  return null;
}

function AttemptPanel({ attempt }: { attempt: AttemptView }) {
  const detail = useAgentRun(attempt.kind === "stored" ? attempt.run.id : null);
  const content = contentOf(attempt, detail.data);
  const outcome = outcomeOf(attempt);

  if (!content) {
    return detail.isError ? (
      <p className="mt-6 text-sm text-steel">{t("Couldn't load this attempt.")}</p>
    ) : (
      <div className="mt-6 flex flex-col gap-3">
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }

  const result = !content.streaming && outcome === "OK" ? parsedReply(content.text) : null;

  return (
    <div className="mt-6 flex flex-col gap-7 animate-fade-in">
      <Block label={t("Thinking")}>
        {content.thinking ? (
          <StreamingProse text={content.thinking} streaming={content.streaming && !content.text} />
        ) : (
          <p className="text-sm text-steel">
            {content.streaming ? t("Thinking…") : t("No thinking was shared for this attempt.")}
          </p>
        )}
      </Block>

      {content.issues && content.issues.length > 0 ? (
        <Block label={issuesLabel(outcome)}>
          <ul className="flex flex-col gap-1.5 text-sm">
            {content.issues.map((issue, index) => (
              <li key={index} className="flex gap-2.5 leading-relaxed">
                {issue.path || outcome !== "API_ERROR" ? (
                  <span className="shrink-0 tabular-nums text-[12px] text-amber-200">
                    {issue.path || t("reply")}
                  </span>
                ) : null}
                <span className="text-paper/85">
                  <UserText>{tMessage(issue.message)}</UserText>
                </span>
              </li>
            ))}
          </ul>
        </Block>
      ) : null}

      {result !== null ? (
        <Block label={t("Result")}>
          <JsonView value={result} />
        </Block>
      ) : (
        <Block label={content.streaming ? t("Writing##now") : t("Reply")}>
          <StreamingCode text={content.text} streaming={content.streaming} />
        </Block>
      )}

      {content.input !== undefined && content.input !== null ? (
        <details className="group">
          <summary className="cursor-pointer text-xs text-steel transition-colors duration-200 hover:text-paper font-medium">
            {t("What it was given")}
          </summary>
          <div className="mt-3">
            <JsonView value={content.input} />
          </div>
        </details>
      ) : null}

      {content.meta ? <p className="tabular-nums text-xs text-steel">{content.meta}</p> : null}
    </div>
  );
}

function Block({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2.5">
      <h4 className="text-xs text-steel font-medium">{label}</h4>
      {children}
    </div>
  );
}

function Caret() {
  return (
    <span
      aria-hidden
      className="ms-0.5 inline-block h-[1.05em] w-[0.5ch] translate-y-[0.15em] animate-caret bg-enmo"
    />
  );
}

/** Keeps a growing box scrolled to its end while the reader hasn't scrolled away. */
function useFollow(dependency: string) {
  const ref = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  useEffect(() => {
    const box = ref.current;
    if (box && following.current) box.scrollTop = box.scrollHeight;
  }, [dependency]);
  const onScroll = () => {
    const box = ref.current;
    if (box) following.current = box.scrollHeight - box.scrollTop - box.clientHeight < 24;
  };
  return { ref, onScroll };
}

function StreamingProse({ text, streaming }: { text: string; streaming: boolean }) {
  const { ref, onScroll } = useFollow(text);
  const paragraphs = text.split(/\n{2,}/);
  return (
    <div
      ref={ref}
      onScroll={onScroll}
      aria-live={streaming ? "polite" : undefined}
      className="max-h-72 overflow-y-auto rounded-lg border border-line bg-void/40 px-4 py-3.5"
    >
      {paragraphs.map((paragraph, index) => (
        <p
          key={index}
          className="text-[14px] leading-relaxed text-paper/85 [&:not(:first-child)]:mt-3"
        >
          <UserText>{paragraph}</UserText>
          {streaming && index === paragraphs.length - 1 ? <Caret /> : null}
        </p>
      ))}
    </div>
  );
}

function StreamingCode({ text, streaming }: { text: string; streaming: boolean }) {
  const { ref, onScroll } = useFollow(text);
  if (!text) {
    return (
      <p className="text-sm text-steel">
        {streaming ? t("Waiting for the first words…") : t("Nothing was written.")}
      </p>
    );
  }
  return (
    <div
      ref={ref}
      onScroll={onScroll}
      className="max-h-96 overflow-y-auto rounded-lg border border-line bg-void/40 px-4 py-3.5"
    >
      {/* The reply as the model writes it, JSON: left to right in either language. */}
      <pre
        dir="ltr"
        className="tabular-nums text-[12px] leading-relaxed break-words whitespace-pre-wrap text-paper/80"
      >
        {text}
        {streaming ? <Caret /> : null}
      </pre>
    </div>
  );
}
