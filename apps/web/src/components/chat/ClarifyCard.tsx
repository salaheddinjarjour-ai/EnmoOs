"use client";

import { t } from "@/i18n";
import type { ChatMessagePayload } from "@enmo/shared";
import { PLATFORM_LABEL } from "@/i18n/shared";
import { formatCalendarDay } from "@/components/post/format";
import { UserText } from "@/components/ui/UserText";
import { useClients } from "@/hooks/useClients";
import { errorMessage } from "@/lib/api";
import { GAP_LABEL } from "./thread-model";
import { MessageField } from "./MessageField";
import { commaList } from "./plan-model";

/*
 * The Manager's ONE consolidated question (DESIGN "One consolidated question"): the question, the
 * missing pieces as chips, what it has understood so far, and the reply inline. The answer is an
 * ordinary thread message; after it the Manager must lock the brief, writing any remaining gaps
 * down as assumptions.
 */

export interface ClarifyReply {
  send: (text: string) => Promise<boolean>;
  pending: boolean;
  error: unknown;
}

export function ClarifyCard({
  payload,
  reply,
  answered,
}: {
  payload: ChatMessagePayload<"CLARIFY">;
  /** Set while this question is open and the viewer may answer it. */
  reply: ClarifyReply | null;
  answered: boolean;
}) {
  const { draft } = payload;
  const clients = useClients();
  const clientName = draft.clientId
    ? clients.data?.find((client) => client.id === draft.clientId)?.name
    : undefined;

  const known: Array<[string, string]> = [];
  if (clientName) known.push([t("Client"), clientName]);
  if (draft.title) known.push([t("Campaign"), draft.title]);
  if (draft.postCount !== null) known.push([t("Posts"), String(draft.postCount)]);
  if (draft.platforms?.length)
    known.push([t("Platforms"), commaList(draft.platforms.map((p) => PLATFORM_LABEL[p]))]);
  if (draft.productFocus) known.push([t("Focus"), draft.productFocus]);
  if (draft.window?.start && draft.window.end)
    known.push([
      t("Dates"),
      `${formatCalendarDay(draft.window.start)} – ${formatCalendarDay(draft.window.end)}`,
    ]);
  if (draft.objective) known.push([t("Objective"), draft.objective]);

  return (
    <section
      data-clarify
      aria-label={t("Clarifying question")}
      className="flex flex-col gap-4 rounded-xl border border-line bg-panel px-5 py-4"
    >
      <p className="font-display text-lg leading-snug font-medium tracking-tight text-paper">
        <UserText>{payload.question}</UserText>
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-steel font-medium">{t("Missing")}</span>
        <ul aria-label={t("Missing from the brief")} className="flex flex-wrap gap-1.5">
          {payload.missing.map((gap) => (
            <li
              key={gap}
              className="inline-flex h-6 items-center rounded-full border border-amber-300/30 px-2.5 tabular-nums text-xs text-amber-100"
            >
              {GAP_LABEL[gap]}
            </li>
          ))}
        </ul>
      </div>
      {known.length > 0 ? (
        <dl className="grid grid-cols-1 gap-x-6 gap-y-1.5 border-t border-line pt-3 text-sm sm:grid-cols-[auto_1fr]">
          {known.map(([term, value]) => (
            <div key={term} className="contents">
              <dt className="text-xs text-steel font-medium">{term}</dt>
              <dd className="text-paper/85">
                <UserText>{value}</UserText>
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {reply ? (
        <MessageField
          label={t("Your answer")}
          placeholder={t("Everything the Manager asked, in one reply…")}
          submitLabel={t("Send answer")}
          pending={reply.pending}
          error={reply.error ? errorMessage(reply.error) : null}
          onSubmit={reply.send}
          autoFocus
        />
      ) : answered ? (
        <p className="text-xs text-steel font-medium">{t("Answered")}</p>
      ) : null}
    </section>
  );
}
