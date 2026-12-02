"use client";

import { t, tMessage, tPlural } from "@/i18n";
import type { UploadDto } from "@enmo/shared";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { useClips, useFindClips, useRenderClips } from "@/hooks/useClips";
import { errorMessage, mediaUrl } from "@/lib/api";
import { ClipCard } from "./ClipCard";
import { keptCount, pickLine, sampleClipsLine } from "./clip-model";

/*
 * The short clips of one transcribed recording (Phase 2, unit G), shown when its row is opened on
 * the Footage shelf. "Find clips" has the Visual Director read the transcript and propose ranked
 * stretches of 15 to 60 seconds; the team previews, trims, keeps or drops each; "Render" cuts the
 * kept ones as captioned 9:16 files. A server without ffmpeg says so here instead of failing.
 */

export function ClipsPanel({ upload, canManage }: { upload: UploadDto; canManage: boolean }) {
  const toast = useToast();
  const [showDropped, setShowDropped] = useState(false);
  const clips = useClips(upload.id, upload.clientId, { includeDismissed: showDropped });
  const find = useFindClips();
  const render = useRenderClips();

  const list = clips.data;
  const items = list?.items ?? [];
  const kept = keptCount(items);
  const searching = list?.pick?.state === "QUEUED" || list?.pick?.state === "RUNNING";
  const line = pickLine(list?.pick ?? null, items.length);
  const durationMs = upload.durationSec === null ? null : Math.round(upload.durationSec * 1000);
  const sample = sampleClipsLine(items);
  const body = { uploadId: upload.id, clientId: upload.clientId };

  return (
    <section aria-label={t("Short clips")} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h4 className="text-sm font-medium text-paper">{t("Short clips")}</h4>
          <p className="text-xs text-steel">
            {t(
              "Stretches of 15 to 60 seconds that stand alone as a post. Keep the ones you want, then render them with captions.",
            )}
          </p>
        </div>
        {canManage ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant={items.length === 0 ? "primary" : "secondary"}
              loading={find.isPending || searching}
              onClick={() =>
                find.mutate(body, {
                  onError: (error) =>
                    toast.error(t("Couldn't start the search"), errorMessage(error)),
                })
              }
            >
              {items.length === 0 ? t("Find clips") : t("Find more clips")}
            </Button>
            {list?.canRender && kept > 0 ? (
              <Button
                size="sm"
                variant="primary"
                loading={render.isPending}
                onClick={() =>
                  render.mutate(body, {
                    onSuccess: () =>
                      toast.success(t("Rendering"), t("The clips will appear here.")),
                    onError: (error) => toast.error(t("Couldn't render"), errorMessage(error)),
                  })
                }
              >
                {tPlural(kept, {
                  one: "Render the kept clip",
                  other: "Render {count} kept clips",
                })}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {sample ? <p className="text-xs leading-snug text-amber-200">{sample}</p> : null}
      {list && !list.canRender && list.renderNote ? (
        <p className="text-xs text-steel">{tMessage(list.renderNote)}</p>
      ) : null}
      {line ? (
        <p
          role={list?.pick?.state === "FAILED" ? "alert" : "status"}
          className={list?.pick?.state === "FAILED" ? "text-sm text-red-300" : "text-sm text-steel"}
        >
          {line}
        </p>
      ) : null}

      {clips.isPending ? (
        <Skeleton className="h-24 w-full rounded-xl" />
      ) : clips.isError ? (
        <div className="flex flex-col items-start gap-3">
          <FormAlert>{errorMessage(clips.error)}</FormAlert>
          <Button size="sm" onClick={() => void clips.refetch()}>
            {t("Try again")}
          </Button>
        </div>
      ) : items.length > 0 ? (
        <ul className="flex flex-col gap-3" aria-label={t("Clips")}>
          {items.map((clip) => (
            <ClipCard
              key={`${clip.id}-${clip.startMs}-${clip.endMs}-${clip.status}`}
              clip={clip}
              sourceUrl={mediaUrl(upload.url)}
              durationMs={durationMs}
              canManage={canManage}
              recordingCampaignId={upload.campaignId}
            />
          ))}
        </ul>
      ) : line === null ? (
        <p className="text-sm text-steel">{t("No clips yet. Find clips to have some proposed.")}</p>
      ) : null}

      {items.length > 0 || showDropped ? (
        <div>
          <Button variant="ghost" size="sm" onClick={() => setShowDropped(!showDropped)}>
            {showDropped ? t("Hide dropped clips") : t("Show dropped clips")}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
