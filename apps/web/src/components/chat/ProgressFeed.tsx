import {
  AGENT_LABEL,
  AGENT_PROGRESS_VERB,
  type ChatMessagePayload,
  type ProgressEntry,
} from "@enmo/shared";
import { AgentAvatar } from "@/components/agent/AgentAvatar";
import { useAgentActivity } from "@/components/agent-activity/AgentActivityProvider";
import { cx } from "@/components/ui/cx";

/*
 * Live progress for one plan (the graph's single PROGRESS message, upserted on every task
 * transition): the shared formatProgress line ("Copywriter ✓ 12/12 — Manager reviewing 3/12…")
 * and a row per agent. Agents with work in flight pulse green and their bar shimmers; nothing
 * else moves. In a campaign thread each row opens the activity drawer: what that agent is
 * thinking and writing.
 */

export function isBusy(entry: ProgressEntry): boolean {
  return entry.running + entry.waiting > 0;
}

function entryState(entry: ProgressEntry): string {
  if (entry.total > 0 && entry.done >= entry.total) return "done";
  if (isBusy(entry)) return AGENT_PROGRESS_VERB[entry.agent];
  const stopped = entry.escalated + entry.blocked;
  if (stopped > 0 && entry.done + stopped >= entry.total) return "needs a human";
  return "queued";
}

export function ProgressFeed({ payload }: { payload: ChatMessagePayload<"PROGRESS"> }) {
  const activity = useAgentActivity();
  const entries = payload.aggregate.filter((entry) => entry.total > 0);
  return (
    <section
      aria-label="Live progress"
      className="flex flex-col gap-4 rounded-xl border border-line bg-panel px-5 py-4"
    >
      <div className="flex items-baseline justify-between gap-4">
        <p aria-live="polite" className="font-mono text-[13px] leading-relaxed text-paper">
          {payload.line || "Queued…"}
        </p>
        {activity ? (
          <span className="hidden shrink-0 font-mono text-[10px] tracking-[0.14em] text-steel/80 uppercase sm:inline">
            Click an agent to watch
          </span>
        ) : null}
      </div>
      <ul className="-mx-2 flex flex-col gap-1">
        {entries.map((entry) => {
          const busy = isBusy(entry);
          const done = entry.total > 0 ? entry.done / entry.total : 0;
          const inFlight = entry.total > 0 ? (entry.running + entry.waiting) / entry.total : 0;
          const escalated = entry.total > 0 ? entry.escalated / entry.total : 0;
          const label = `${AGENT_LABEL[entry.agent]}: ${entry.done} of ${entry.total} done, ${entryState(entry)}`;
          const row = (
            <>
              <AgentAvatar agent={entry.agent} size="sm" active={busy} />
              <span className="truncate font-mono text-[11px] tracking-[0.12em] text-paper/85 uppercase">
                {AGENT_LABEL[entry.agent]}
              </span>
              <span aria-hidden className="flex h-1.5 overflow-hidden rounded-full bg-paper/[0.06]">
                <span
                  className="h-full bg-paper/70 transition-[width] duration-300 ease-enmo"
                  style={{ width: `${done * 100}%` }}
                />
                <span
                  className={cx(
                    "h-full transition-[width] duration-300 ease-enmo",
                    busy && "shimmer",
                  )}
                  style={{ width: `${inFlight * 100}%` }}
                />
                <span className="h-full bg-amber-300/70" style={{ width: `${escalated * 100}%` }} />
              </span>
              <span
                className={cx(
                  "font-mono text-[11px] tabular-nums",
                  entry.escalated > 0 ? "text-amber-200" : "text-steel",
                )}
              >
                {entry.done}/{entry.total}
                {entry.escalated > 0 ? ` · ${entry.escalated}!` : ""}
              </span>
            </>
          );
          const grid =
            "grid w-full grid-cols-[auto_8rem_1fr_auto_auto] items-center gap-3 rounded-lg px-2 py-1.5";
          return (
            <li key={entry.agent}>
              {activity ? (
                <button
                  type="button"
                  onClick={() => activity.open(entry.agent)}
                  aria-label={`${label}. Show what it's doing`}
                  className={cx(
                    grid,
                    "group text-left transition-colors duration-200 hover:bg-paper/[0.04] focus-visible:bg-paper/[0.04]",
                  )}
                >
                  {row}
                  <svg
                    aria-hidden
                    viewBox="0 0 16 16"
                    className="size-3.5 text-steel/60 transition-[color,translate] duration-200 group-hover:translate-x-0.5 group-hover:text-paper"
                    fill="none"
                    stroke="currentColor"
                  >
                    <path d="M6 3.5l4.5 4.5L6 12.5" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                </button>
              ) : (
                <div aria-label={label} className={grid}>
                  {row}
                  <span aria-hidden />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
