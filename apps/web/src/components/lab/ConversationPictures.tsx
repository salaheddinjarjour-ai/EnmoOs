"use client";

import { rich, t } from "@/i18n";
import type { AssetDto } from "@enmo/shared";
import Link from "next/link";
import { useEffect, useRef } from "react";
import {
  CONVERSATION_PICTURES_ID,
  PICTURE_ANCHOR_PREFIX,
  pictureAlt,
  pictureAnchor,
  pictureFileName,
  quickConversationHref,
} from "@/components/chat/conversation-model";
import { Button, buttonClasses } from "@/components/ui/Button";
import { RelativeTime } from "@/components/ui/time";
import { useAssetList } from "@/hooks/useAssets";
import { DownloadLink } from "./DownloadLink";

/*
 * "From your conversations": the pictures made in the chosen client's quick conversations, the
 * newest version of each, newest first. They belong to no post, so they are not among the shots
 * and deliverables above. The section is not drawn at all while there are none. A link that names
 * the section or one picture (`#from-conversations`, `#picture-<id>`, as a conversation's "Open
 * in EnmoLab" does) is brought into view once the pictures have loaded. A picture brought in from
 * Design as a new one belongs to no conversation: it is listed under "From Design" instead.
 */

/** The chosen client's pictures from conversations (the same read wherever it is asked for). */
export function useConversationPictures(clientId: string | null) {
  const list = useAssetList(
    { role: "STANDALONE", ...(clientId ? { clientId } : {}) },
    { enabled: clientId !== null },
  );
  // Never another client's pictures while this client's load.
  const pictures: AssetDto[] =
    clientId === null || list.isPlaceholderData
      ? []
      : (list.data?.pages.flatMap((page) => page.items) ?? []).filter(
          (asset) =>
            asset.kind === "IMAGE" &&
            asset.status === "READY" &&
            asset.url !== null &&
            !(asset.threadId === null && asset.params.origin === "design"),
        );
  return { list, pictures };
}

export function ConversationPictures({
  clientId,
  onOpen,
}: {
  /** The client chosen in EnmoLab; with none chosen there is nothing to list. */
  clientId: string | null;
  /** Opens a picture in the drawer, with its versions. */
  onOpen: (assetId: string) => void;
}) {
  const { list, pictures } = useConversationPictures(clientId);
  const shown = pictures.length > 0;

  const section = useRef<HTMLElement>(null);
  // What the address asked to see, read once on arrival and used once the pictures are drawn.
  const wanted = useRef<string | null>(null);
  useEffect(() => {
    const anchor = window.location.hash.slice(1);
    const ours = anchor === CONVERSATION_PICTURES_ID || anchor.startsWith(PICTURE_ANCHOR_PREFIX);
    wanted.current = ours ? anchor : null;
  }, []);
  useEffect(() => {
    const anchor = wanted.current;
    if (!shown || anchor === null) return;
    wanted.current = null;
    const tile = anchor === CONVERSATION_PICTURES_ID ? null : document.getElementById(anchor);
    if (tile) tile.scrollIntoView({ block: "center" });
    else section.current?.scrollIntoView({ block: "start" });
  }, [shown]);

  if (!shown) return null;

  return (
    <section
      ref={section}
      id={CONVERSATION_PICTURES_ID}
      aria-labelledby={`${CONVERSATION_PICTURES_ID}-title`}
      className="mt-10 flex scroll-mt-[calc(var(--shell-top)+1.5rem)] flex-col gap-4 border-t border-line pt-8"
    >
      <div className="flex flex-col gap-1">
        <h2
          id={`${CONVERSATION_PICTURES_ID}-title`}
          className="font-display text-lg font-semibold tracking-tight text-paper"
        >
          {t("From your conversations")}
        </h2>
        <p className="text-sm leading-relaxed text-steel">
          {t(
            "Pictures asked for in a conversation, the newest version of each. They aren't part of a post.",
          )}
        </p>
      </div>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
        {pictures.map((picture) => (
          <li
            key={picture.id}
            id={pictureAnchor(picture.id)}
            className="flex min-w-0 scroll-mt-[calc(var(--shell-top)+1.5rem)] flex-col gap-2 rounded-2xl border border-line bg-panel p-2"
          >
            <PictureTile picture={picture} onOpen={onOpen} />
          </li>
        ))}
      </ul>
      {list.hasNextPage ? (
        <Button
          variant="secondary"
          size="sm"
          className="self-start"
          loading={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          {t("Show more")}
        </Button>
      ) : null}
    </section>
  );
}

function PictureTile({
  picture,
  onOpen,
}: {
  picture: AssetDto;
  onOpen: (assetId: string) => void;
}) {
  const said = picture.params.instruction;
  return (
    <>
      <button
        type="button"
        onClick={() => onOpen(picture.id)}
        // The "Test picture" mark it shows is part of its name (not in parentheses: those don't count).
        aria-label={
          picture.provider === "mock"
            ? t("Open picture, version {version}, Test picture", { version: picture.version })
            : t("Open picture, version {version}", { version: picture.version })
        }
        className="relative block aspect-square w-full overflow-hidden rounded-xl bg-raised"
      >
        {/* Served straight from Storage: there is no image optimiser to route it through. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={picture.url ?? undefined}
          alt={pictureAlt(picture.version)}
          loading="lazy"
          decoding="async"
          draggable={false}
          className="absolute inset-0 size-full object-contain"
        />
        {picture.provider === "mock" ? (
          <span className="absolute top-2 start-2 rounded-full bg-void/85 px-2.5 py-1 text-xs font-semibold text-paper">
            {t("Test picture")}
          </span>
        ) : null}
      </button>
      <div className="flex min-w-0 flex-col gap-0.5 px-1">
        <p className="text-xs text-steel">
          <span className="font-semibold text-paper">
            {rich("Version {version}", { version: picture.version })}
          </span>
          <span aria-hidden> · </span>
          <RelativeTime iso={picture.createdAt} />
        </p>
        {said ? (
          <p dir="auto" title={said} className="truncate text-xs text-steel text-app-start">
            {said}
          </p>
        ) : null}
        {picture.provider === "mock" ? (
          <p className="text-xs leading-relaxed text-paper/90">
            {t("Drawn by the test server, not a real render.")}
          </p>
        ) : null}
      </div>
      <div className="mt-auto flex flex-wrap gap-2 px-1 pb-1">
        {picture.url ? (
          <DownloadLink
            url={picture.url}
            name={pictureFileName(picture.version)}
            className={buttonClasses("secondary", "sm")}
          />
        ) : null}
        {picture.threadId ? (
          <Link
            href={quickConversationHref(picture.threadId)}
            className={buttonClasses("ghost", "sm")}
          >
            {t("Open conversation")}
          </Link>
        ) : null}
      </div>
    </>
  );
}
