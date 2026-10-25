"use client";

import type { ClipPostRef } from "@enmo/shared";
import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { usePost } from "@/hooks/usePosts";
import { postHref, postLinkLabel, postStanding, postStandingLine } from "./clip-post-model";

/*
 * Where the post a clip became stands, in the words of the clip's card ("Post: waiting for
 * approval", "Post: scheduled", "Post: published") with a link to it. The clip list carries the
 * status as of the last refresh; the post itself is read too, so the line follows it as it is
 * approved, scheduled and published without the list being asked again.
 */

export function ClipPostLine({ post, clientId }: { post: ClipPostRef; clientId: string }) {
  const live = usePost(post.id);
  const status = live.data?.status ?? post.status;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <Badge tone={postStanding(status).tone} dot>
        {postStandingLine(status)}
      </Badge>
      <Link
        href={postHref({ status, campaignId: post.campaignId }, clientId)}
        className="rounded text-xs text-paper underline underline-offset-4 transition-colors duration-200 hover:text-enmo"
      >
        {postLinkLabel({ status, ref: post.ref })}
      </Link>
    </div>
  );
}
