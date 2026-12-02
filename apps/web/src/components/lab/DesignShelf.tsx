"use client";

import { t } from "@/i18n";
import type { DesignArtifactDto } from "@enmo/shared";
import { useState } from "react";
import { RelativeTime } from "@/components/ui/time";
import { useDesignArtifacts } from "@/hooks/useDesignArtifacts";
import { DesignDraftDialog } from "./DesignDraftDialog";
import {
  artifactPreview,
  artifactStatusLine,
  DESIGN_SHELF_NOTE,
  DESIGN_SHELF_TITLE,
} from "./design-sync-model";
import { FileGlyph } from "./DesignGlyphs";

/*
 * "From Design" (milestone 6): what was brought in from the chosen client's design workspace,
 * newest first: drafts not used yet, pictures and videos in use, and Design files. The section is
 * not drawn while there are none. A card opens the draft dialog, where a draft is used, downloaded
 * or set aside, and a draft in use opens the version it became.
 */

export const DESIGN_SHELF_ID = "from-design";

export function DesignShelf({
  client,
  onOpenAsset,
}: {
  /** The client chosen in EnmoLab; with none chosen there is nothing to list. */
  client: { id: string; name: string } | null;
  /** Opens an asset version in the drawer. */
  onOpenAsset: (assetId: string) => void;
}) {
  const list = useDesignArtifacts(client?.id ?? null);
  const [opened, setOpened] = useState<DesignArtifactDto | null>(null);
  const items =
    client === null
      ? []
      : (list.data?.items ?? []).filter(
          (item) => item.clientId === client.id && item.status !== "DISCARDED",
        );

  return (
    <>
      {items.length > 0 ? (
        <section
          id={DESIGN_SHELF_ID}
          aria-labelledby={`${DESIGN_SHELF_ID}-title`}
          className="mt-10 flex scroll-mt-[calc(var(--shell-top)+1.5rem)] flex-col gap-4 border-t border-line pt-8"
        >
          <div className="flex flex-col gap-1">
            <h2
              id={`${DESIGN_SHELF_ID}-title`}
              className="font-display text-lg font-semibold tracking-tight text-paper"
            >
              {DESIGN_SHELF_TITLE}
            </h2>
            <p className="max-w-3xl text-sm leading-relaxed text-pretty text-steel">
              {DESIGN_SHELF_NOTE}
            </p>
          </div>
          <ul
            aria-label={t("Brought in from Design")}
            className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4"
          >
            {items.map((item) => (
              <li
                key={item.id}
                className="flex min-w-0 flex-col gap-2 rounded-2xl border border-line bg-panel p-2"
              >
                <ShelfCard artifact={item} onOpen={() => setOpened(item)} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <DesignDraftDialog
        artifact={opened}
        onClose={() => setOpened(null)}
        onOpenAsset={(assetId) => {
          setOpened(null);
          onOpenAsset(assetId);
        }}
      />
    </>
  );
}

function ShelfCard({ artifact, onOpen }: { artifact: DesignArtifactDto; onOpen: () => void }) {
  const preview = artifactPreview(artifact);
  return (
    <>
      <button
        type="button"
        onClick={onOpen}
        aria-label={t("Open {artifact}", { artifact: artifact.name })}
        className="relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl bg-raised"
      >
        {preview.mode === "image" ? (
          // A private draft (served to signed-in members) or the asset's stored file.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={preview.src}
            alt=""
            loading="lazy"
            decoding="async"
            draggable={false}
            className="absolute inset-0 size-full object-contain"
          />
        ) : preview.mode === "video" ? (
          // The glyph shows wherever the browser can't draw the clip's first frame.
          <>
            <FileGlyph kind="VIDEO" className="size-10 text-steel" />
            <video
              src={preview.src}
              muted
              playsInline
              preload="metadata"
              className="absolute inset-0 size-full object-contain"
            />
          </>
        ) : (
          <FileGlyph kind={artifact.kind} className="size-10 text-steel" />
        )}
      </button>
      <div className="flex min-w-0 flex-col gap-0.5 px-1 pb-1">
        <p
          dir="auto"
          title={artifact.path}
          className="truncate text-xs font-semibold text-paper text-app-start"
        >
          {artifact.name}
        </p>
        <p className="text-xs leading-snug text-steel">{artifactStatusLine(artifact)}</p>
        <p className="truncate text-xs text-steel/80">
          {artifact.createdBy ? `${artifact.createdBy.name} · ` : null}
          <RelativeTime iso={artifact.createdAt} />
        </p>
      </div>
    </>
  );
}
