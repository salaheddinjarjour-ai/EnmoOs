"use client";

import { t } from "@/i18n";
import type { PostDto } from "@enmo/shared";
import Link from "next/link";
import { formatCalendarDay } from "@/components/post/format";
import { PlatformChips } from "@/components/post/PlatformChips";
import { PostActions } from "@/components/post/PostActions";
import { PostPreview } from "@/components/post/PostPreview";
import { VariantPreview } from "@/components/post/VariantPreview";
import { hasCutFrames, variantTabs } from "@/components/post/variants";
import { Badge } from "@/components/ui/Badge";
import { ButtonLink } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { useClient } from "@/hooks/useClients";
import {
  DELIVERABLE_KIND,
  deliverableStatus,
  deliverableTitle,
  studioHref,
  type DeliverableTone,
} from "./lab-model";

/*
 * One deliverable on the Lab's Deliverables tab (docs/LAB_STUDIO_PLAN.md): the post as the client
 * will get it, picture first. Once the Adapter has cut it, the first platform's cut at its native
 * ratio, a reel playing; before that, the post preview. Under it: what it is, its status in plain
 * words, where it goes and when, the caption's first lines, and the same Approve / Request changes
 * as everywhere else. The title and Open lead to the Studio.
 */

const TONE: Readonly<Record<DeliverableTone, string>> = {
  working: "border-line text-steel",
  ready: "border-enmo/60 text-enmo",
  done: "border-enmo/70 text-paper",
  warning: "border-amber-300/40 text-amber-200",
};

/** The media box's height: the stage inside sizes itself to it at the platform's ratio. */
const MEDIA_HEIGHT = "18rem";

/** A card's player is narrow: play and the time only (the Studio has the rest). */
const COMPACT_PLAYER = { compact: true } as const;

export function DeliverableCard({
  post,
  showClient = false,
}: {
  post: PostDto;
  showClient?: boolean;
}) {
  const client = useClient(post.clientId);
  const status = deliverableStatus(post);
  const first = variantTabs(post)[0];
  const cut = first !== undefined && hasCutFrames(post);
  const href = studioHref(post.id);
  const kind = DELIVERABLE_KIND[post.type];

  return (
    <article
      aria-label={`${post.ref} · ${kind}`}
      className={cx(
        "flex flex-col gap-3 rounded-2xl border bg-panel p-3 transition duration-250 ease-enmo",
        post.approved ? "border-enmo/50" : post.failed ? "border-red-400/35" : "border-line",
      )}
    >
      <div
        style={{ height: MEDIA_HEIGHT }}
        className="relative flex items-center justify-center overflow-hidden rounded-xl bg-void"
      >
        {cut ? (
          <VariantPreview
            tab={first}
            post={post}
            visualStyle={client.data?.visualStyle}
            clientName={client.data?.name}
            stageHeight={MEDIA_HEIGHT}
            player={COMPACT_PLAYER}
          />
        ) : (
          <>
            <PostPreview post={post} palette={client.data?.visualStyle.palette} />
            <Link
              href={href}
              aria-label={t("Open {ref} in the Studio", { ref: post.ref })}
              className="absolute inset-0 rounded-xl transition-colors duration-200 ease-enmo hover:bg-paper/[0.03]"
            />
          </>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-2 px-1 pb-1">
        <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1.5">
          <Link
            href={href}
            dir="auto"
            className="min-w-0 flex-1 basis-28 truncate font-display text-base font-medium tracking-tight text-paper underline-offset-4 text-app-start hover:underline"
          >
            {deliverableTitle(post, kind)}
          </Link>
          <span
            className={cx(
              "inline-flex h-6 shrink-0 items-center rounded-full border px-2.5 text-xs font-medium whitespace-nowrap",
              TONE[status.tone],
            )}
          >
            {status.label}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-steel">
          <PlatformChips platforms={post.platforms} compact />
          {post.targetDate ? (
            <span className="tabular-nums">{formatCalendarDay(post.targetDate)}</span>
          ) : null}
          {showClient && client.data ? (
            <span dir="auto" className="truncate text-app-start">
              {client.data.name}
            </span>
          ) : null}
        </div>
        {post.placeholderVisuals ? (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-steel">
            <Badge tone="warning">{t("Test stand-ins")}</Badge>
            <span>{t("Drawn by the test server, not a finished piece")}</span>
          </p>
        ) : null}
        <p
          dir="auto"
          className="line-clamp-2 text-sm leading-snug whitespace-pre-line text-paper/80"
        >
          {post.copy?.caption ?? post.angle ?? t("The Copywriter is on it.")}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <PostActions post={post} size="sm" />
          <ButtonLink href={href} variant="ghost" size="sm" className="ms-auto">
            {t("Open")}
          </ButtonLink>
        </div>
      </div>
    </article>
  );
}
