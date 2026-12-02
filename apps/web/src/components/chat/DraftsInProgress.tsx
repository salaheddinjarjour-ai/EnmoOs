"use client";

import { t } from "@/i18n";
import type { CampaignDto, ChatMessageDto, PostDto } from "@enmo/shared";
import { DRAFT_STAGE_WORDS, draftsInProgress } from "./thread-model";

/** The words as soon as they exist, so nobody waits for the renders to see what is being made. */
export function DraftsInProgress({
  campaign,
  messages,
  posts,
}: {
  campaign: Pick<CampaignDto, "status">;
  messages: readonly ChatMessageDto[] | undefined;
  posts: readonly PostDto[] | undefined;
}) {
  if (campaign.status !== "PRODUCING" || !posts || !messages) return null;
  const drafts = draftsInProgress(posts, messages);
  if (drafts.length === 0) return null;
  return (
    <section aria-label={t("Drafts so far")} className="mt-6 flex flex-col gap-3">
      {drafts.map((post) => (
        <article key={post.id} className="rounded-xl border border-line bg-panel px-5 py-4">
          <p className="mb-2 text-xs font-medium text-steel">
            {post.ref} · {DRAFT_STAGE_WORDS[post.stage]}
          </p>
          <p dir="auto" className="whitespace-pre-line text-sm leading-relaxed text-paper/90">
            {post.caption}
          </p>
        </article>
      ))}
    </section>
  );
}
