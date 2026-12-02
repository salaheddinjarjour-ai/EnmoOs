"use client";

import { t } from "@/i18n";
import { AgentAvatar } from "@/components/agent/AgentAvatar";
import { useAgentActivity } from "@/components/agent-activity/AgentActivityProvider";
import { Skeleton } from "@/components/ui/Skeleton";
import { UserText } from "@/components/ui/UserText";
import { useLiveAttempts } from "@/hooks/useAgentActivity";

/** How much of the Manager's latest thinking the line previews. */
const PREVIEW_CHARS = 180;

/** The end of `text`, cut at a word, for a one-glance preview. */
export function thinkingTail(text: string, max = PREVIEW_CHARS): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(flat.length - max);
  const space = cut.indexOf(" ");
  return `…${space > 0 ? cut.slice(space + 1) : cut}`;
}

/**
 * The Manager at work on an answer: its pulse, a mono line and, while its thinking streams in,
 * the latest of it (a shimmering draft until then). In a campaign thread the whole line opens
 * the activity drawer on the Manager.
 */
export function ThinkingIndicator({
  label = t("Manager is thinking…"),
  campaignId,
}: {
  label?: string;
  campaignId?: string;
}) {
  const activity = useAgentActivity();
  const live = useLiveAttempts(campaignId ?? "", { enabled: campaignId !== undefined });
  const thinking = live.data?.findLast(
    (attempt) => attempt.agent === "MANAGER" && !attempt.ended,
  )?.thinking;
  const preview = thinking ? thinkingTail(thinking) : null;

  const body = (
    <>
      <AgentAvatar agent="MANAGER" size="sm" active className="mt-0.5" />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <p className="text-xs text-steel font-medium">
          {label}
          {activity ? (
            <span className="ms-3 text-paper/75 normal-case transition-colors duration-200 group-hover:text-paper">
              {t("See what it's thinking →")}
            </span>
          ) : null}
        </p>
        {preview ? (
          <p className="max-w-xl text-[14px] leading-relaxed text-paper/70 italic">
            <UserText>{preview}</UserText>
          </p>
        ) : (
          <div aria-hidden className="flex max-w-md flex-col gap-2">
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-2/3" />
          </div>
        )}
      </div>
    </>
  );

  if (!activity) {
    return (
      <div role="status" aria-live="polite" className="flex gap-3.5">
        {body}
      </div>
    );
  }
  return (
    <div role="status" aria-live="polite">
      <button
        type="button"
        onClick={() => activity.open("MANAGER")}
        aria-label={`${label} ${t("Show what the Manager is thinking")}`}
        className="group -mx-3 -my-2 flex w-[calc(100%+1.5rem)] gap-3.5 rounded-xl px-3 py-2 text-start transition-colors duration-200 hover:bg-paper/[0.03]"
      >
        {body}
      </button>
    </div>
  );
}
