"use client";

import { rich, t } from "@/i18n";
import type { PostDto } from "@enmo/shared";
import type { UseQueryResult } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { isDecidable } from "@/components/post/PostActions";
import { Button, ButtonLink } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormAlert } from "@/components/ui/Field";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { UserText } from "@/components/ui/UserText";
import { errorMessage } from "@/lib/api";
import { ConversationPictures, useConversationPictures } from "./ConversationPictures";
import { DeliverableCard } from "./DeliverableCard";
import {
  DELIVERABLE_SHELVES,
  filterDeliverables,
  sortDeliverables,
  type DeliverableShelf,
} from "./lab-model";

/*
 * The Lab's first tab (docs/LAB_STUDIO_PLAN.md): one card per post of the picked client, newest
 * first, with a shelf per kind and a switch for the ones waiting on the viewer. Each card opens
 * the Studio. The pictures made in the client's conversations belong to no post: they show, and
 * count, under "Everything" only.
 */

export const DELIVERABLES_GRID =
  "grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4";

export function DeliverablesPanel({
  posts,
  client,
  briefHref,
  canBrief,
  designHref = null,
  onOpenPicture,
}: {
  posts: UseQueryResult<PostDto[]>;
  client: { id: string; name: string } | null;
  briefHref: string;
  canBrief: boolean;
  /** The client's design workspace, where it is set up: a second way to make something. */
  designHref?: string | null;
  /** Opens a picture from a conversation in the drawer. */
  onOpenPicture: (assetId: string) => void;
}) {
  const [shelf, setShelf] = useState<DeliverableShelf>("all");
  const [waitingOnMe, setWaitingOnMe] = useState(false);
  const { pictures, list: pictureList } = useConversationPictures(client?.id ?? null);
  const pictureCount = `${pictures.length}${pictureList.hasNextPage ? "+" : ""}`;
  const fromConversations = (
    <ConversationPictures clientId={client?.id ?? null} onOpen={onOpenPicture} />
  );

  if (posts.isPending) {
    return (
      <LoadingRegion label={t("Loading the deliverables")}>
        <div className={DELIVERABLES_GRID}>
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-[26rem] w-full rounded-2xl" />
          ))}
        </div>
      </LoadingRegion>
    );
  }
  if (posts.isError) {
    return (
      <div className="flex flex-col items-start gap-4">
        <FormAlert>{errorMessage(posts.error)}</FormAlert>
        <Button onClick={() => void posts.refetch()}>{t("Try again")}</Button>
      </div>
    );
  }

  const all = sortDeliverables(posts.data);
  if (all.length === 0) {
    return (
      <>
        <EmptyState
          title={
            client ? (
              <>
                {rich("Nothing for {client} yet.", { client: <UserText>{client.name}</UserText> })}
              </>
            ) : (
              t("Nothing here yet.")
            )
          }
          description={t(
            "Each post a brief produces lands here as one deliverable: open it, play it, change it, approve it.",
          )}
          action={
            canBrief ? (
              <ButtonLink href={briefHref} variant="primary" size="lg">
                {t("Make something")}
              </ButtonLink>
            ) : null
          }
        >
          {designHref ? (
            <Link
              href={designHref}
              className="underline underline-offset-4 transition-colors duration-200 hover:text-paper"
            >
              {t("Or make something yourself in the design workspace")}
            </Link>
          ) : null}
        </EmptyState>
        {fromConversations}
      </>
    );
  }

  const shown = filterDeliverables(all, shelf, waitingOnMe, isDecidable);
  const waiting = all.filter(isDecidable).length;

  return (
    <div className="flex flex-col gap-4">
      <div className="sticky top-[var(--shell-top)] z-20 -mx-2 chip-row gap-2 bg-void/90 px-2 py-2 backdrop-blur-md">
        <div role="group" aria-label={t("Kind")} className="flex gap-1.5 sm:flex-wrap">
          {DELIVERABLE_SHELVES.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={shelf === item.id}
              onClick={() => setShelf(item.id)}
              className={cx(
                "h-8 rounded-full border px-3 text-sm font-medium transition-colors duration-200 ease-enmo pointer-coarse:h-9",
                shelf === item.id
                  ? "border-line-strong bg-raised text-paper"
                  : "border-transparent text-steel hover:bg-raised hover:text-paper",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-pressed={waitingOnMe}
          onClick={() => setWaitingOnMe((value) => !value)}
          className={cx(
            // On a phone it leads the row: it is what most people came to look at.
            "inline-flex h-8 items-center gap-2 rounded-full border px-3 text-sm font-medium transition-colors duration-200 ease-enmo max-sm:order-first sm:ms-auto pointer-coarse:h-9",
            waitingOnMe
              ? "border-enmo/60 bg-enmo-soft text-enmo"
              : "border-line text-steel hover:text-paper",
          )}
        >
          {rich("Waiting on you{waiting}", {
            waiting: <span className="tabular-nums text-xs">{waiting}</span>,
          })}
        </button>
      </div>

      <p className="text-xs font-medium text-steel">
        {shown.length === 1
          ? shown.length !== all.length
            ? rich("{count} deliverable of {count2}{detail}", {
                count: shown.length,
                count2: all.length,
                detail:
                  shelf === "all" && !waitingOnMe && pictures.length > 0
                    ? pictureCount === "1"
                      ? t(" · {pictureCount} picture from conversations", { pictureCount })
                      : t(" · {pictureCount} pictures from conversations", { pictureCount })
                    : "",
              })
            : rich("{count} deliverable{detail}", {
                count: shown.length,
                detail:
                  shelf === "all" && !waitingOnMe && pictures.length > 0
                    ? pictureCount === "1"
                      ? t(" · {pictureCount} picture from conversations", { pictureCount })
                      : t(" · {pictureCount} pictures from conversations", { pictureCount })
                    : "",
              })
          : shown.length !== all.length
            ? rich("{count} deliverables of {count2}{detail}", {
                count: shown.length,
                count2: all.length,
                detail:
                  shelf === "all" && !waitingOnMe && pictures.length > 0
                    ? pictureCount === "1"
                      ? t(" · {pictureCount} picture from conversations", { pictureCount })
                      : t(" · {pictureCount} pictures from conversations", { pictureCount })
                    : "",
              })
            : rich("{count} deliverables{detail}", {
                count: shown.length,
                detail:
                  shelf === "all" && !waitingOnMe && pictures.length > 0
                    ? pictureCount === "1"
                      ? t(" · {pictureCount} picture from conversations", { pictureCount })
                      : t(" · {pictureCount} pictures from conversations", { pictureCount })
                    : "",
              })}
      </p>

      {shown.length === 0 ? (
        <div className="flex flex-col items-center gap-4 py-16 text-center">
          <p className="text-sm text-steel">
            {waitingOnMe ? t("Nothing is waiting on you.") : t("Nothing of this kind yet.")}
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setShelf("all");
              setWaitingOnMe(false);
            }}
          >
            {t("Show everything")}
          </Button>
        </div>
      ) : (
        <ul aria-label={t("Deliverables")} className={DELIVERABLES_GRID}>
          {shown.map((post) => (
            <li key={post.id} className="min-w-0">
              <DeliverableCard post={post} showClient={client === null} />
            </li>
          ))}
        </ul>
      )}
      {shelf === "all" && !waitingOnMe ? fromConversations : null}
    </div>
  );
}
