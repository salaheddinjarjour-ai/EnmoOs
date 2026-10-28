"use client";

import type { UploadDto } from "@enmo/shared";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { sampleClipsLine } from "@/components/uploads/upload-model";
import { useClips, useFindClips, useRenderClips } from "@/hooks/useClips";
import { errorMessage, mediaUrl } from "@/lib/api";
import { ClipCard } from "./ClipCard";
import { keptCount, pickLine } from "./clip-model";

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
  const sample = sampleClipsLine(upload.transcript);
  const body = { uploadId: upload.id, clientId: upload.clientId };

  return (
    <section aria-label="Short clips" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h4 className="text-sm font-medium text-paper">Short clips</h4>
          <p className="text-xs text-steel">
            Stretches of 15 to 60 seconds that stand alone as a post. Keep the ones you want, then
            render them with captions.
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
                  onError: (error) => toast.error("Couldn't start the search", errorMessage(error)),
                })
              }
            >
              {items.length === 0 ? "Find clips" : "Find more clips"}
            </Button>
            {list?.canRender && kept > 0 ? (
              <Button
                size="sm"
                variant="primary"
                loading={render.isPending}
                onClick={() =>
                  render.mutate(body, {
                    onSuccess: () => toast.success("Rendering", "The clips will appear here."),
                    onError: (error) => toast.error("Couldn't render", errorMessage(error)),
                  })
                }
              >
                {kept === 1 ? "Render the kept clip" : `Render ${kept} kept clips`}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {sample ? <p className="text-xs leading-snug text-amber-200">{sample}</p> : null}
      {list && !list.canRender && list.renderNote ? (
        <p className="text-xs text-steel">{list.renderNote}</p>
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
            Try again
          </Button>
        </div>
      ) : items.length > 0 ? (
        <ul className="flex flex-col gap-3" aria-label="Clips">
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
        <p className="text-sm text-steel">No clips yet. Find clips to have some proposed.</p>
      ) : null}

      {items.length > 0 || showDropped ? (
        <div>
          <Button variant="ghost" size="sm" onClick={() => setShowDropped(!showDropped)}>
            {showDropped ? "Hide dropped clips" : "Show dropped clips"}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
