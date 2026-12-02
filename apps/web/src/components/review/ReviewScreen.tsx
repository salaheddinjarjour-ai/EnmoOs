"use client";

import { t } from "@/i18n";
import type { PublicReviewPost } from "@enmo/shared";
import { useState } from "react";
import { PublicLinkInvalid, PublicLinkLoading, PublicShell } from "@/components/public/PublicShell";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { usePublicReview } from "@/hooks/useClientReviews";
import { ApiError, errorMessage } from "@/lib/api";
import { PostReviewCard } from "./PostReviewCard";
import { pageSummary, REVIEWER_NAME_FIELD } from "./review-model";

/*
 * /review/[token]: what a client opens from the link the team sent. No account: the link is the
 * key. They see the campaign's posts that are ready, say who they are once, and answer each post.
 * An unknown, expired or revoked link shows the one "no longer valid" page.
 */

const NAME_STORAGE_KEY = "enmo-review-name";

/**
 * The name the client typed last time on this device; a convenience only, so every access is
 * guarded. Used below the loaded page, which only ever renders in the browser.
 */
function useReviewerName(): [string, (name: string) => void] {
  const [name, setName] = useState(() => {
    try {
      return window.localStorage.getItem(NAME_STORAGE_KEY) ?? "";
    } catch {
      return "";
    }
  });
  return [
    name,
    (next) => {
      setName(next);
      try {
        window.localStorage.setItem(NAME_STORAGE_KEY, next);
      } catch {
        // Not remembered; the answer still goes through.
      }
    },
  ];
}

export function ReviewScreen({ token }: { token: string }) {
  const review = usePublicReview(token);

  if (review.isError && review.error instanceof ApiError && review.error.status === 404) {
    return <PublicLinkInvalid />;
  }
  if (!review.data) {
    return review.isError ? (
      <PublicShell header={null} title={t("Posts to review")}>
        <div role="alert" className="flex flex-col items-start gap-3">
          <p className="text-sm text-paper/80">{errorMessage(review.error)}</p>
          <Button variant="secondary" onClick={() => void review.refetch()}>
            {t("Try again")}
          </Button>
        </div>
      </PublicShell>
    ) : (
      <PublicLinkLoading />
    );
  }

  const { header, campaignName, posts } = review.data;
  return (
    <PublicShell header={header} title={campaignName}>
      <p aria-live="polite" className="mb-6 text-[15px] leading-relaxed text-paper/80">
        {pageSummary(posts)}
      </p>
      {posts.length > 0 ? <Posts token={token} posts={posts} /> : null}
    </PublicShell>
  );
}

function Posts({ token, posts }: { token: string; posts: readonly PublicReviewPost[] }) {
  const [name, setName] = useReviewerName();
  return (
    <>
      <Input
        id={REVIEWER_NAME_FIELD}
        label={t("Your name")}
        hint={t("So the team knows who answered.")}
        value={name}
        onChange={(event) => setName(event.target.value)}
        maxLength={80}
        autoComplete="name"
        className="sm:max-w-sm"
      />
      <ul className="mt-6 flex flex-col gap-5 sm:mt-8 sm:gap-8">
        {posts.map((post) => (
          <PostReviewCard key={post.id} token={token} post={post} reviewerName={name} />
        ))}
      </ul>
    </>
  );
}
