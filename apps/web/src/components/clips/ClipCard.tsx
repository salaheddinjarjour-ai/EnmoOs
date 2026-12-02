"use client";

import { t, tMessage } from "@/i18n";
import type { ClipCandidateDto } from "@enmo/shared";
import { useRef, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/Toast";
import { useEditClip, useMoveClip } from "@/hooks/useClips";
import { errorMessage, mediaUrl } from "@/lib/api";
import { MediaPlayer } from "@/components/uploads/MediaPlayer";
import { ClipPostDialog } from "./ClipPostDialog";
import { ClipPostLine } from "./ClipPostLine";
import { CLIP_POST_PROMISE, canMakePost } from "./clip-post-model";
import {
  clipActions,
  clipBadge,
  clipLength,
  formatClipTime,
  parseClipTime,
  previewSrc,
  sampleClipLine,
  scoreLabel,
  trimProblem,
} from "./clip-model";

/*
 * One proposed clip: why it was picked, a preview played straight from the recording between its
 * start and end, its start and end to trim (typed, or taken from the preview's position), and
 * keep, drop or bring back. Once rendered it plays the finished 9:16 file. The parent keys it by
 * range, so a saved trim starts the card afresh from the new values.
 */

export function ClipCard({
  clip,
  sourceUrl,
  durationMs,
  canManage,
  recordingCampaignId = null,
}: {
  clip: ClipCandidateDto;
  /** The recording the clip is cut from: its address in the browser (mediaUrl of UploadDto.url). */
  sourceUrl: string | null;
  durationMs: number | null;
  canManage: boolean;
  /** The campaign the recording was uploaded for: preselected when the clip becomes a post. */
  recordingCampaignId?: string | null;
}) {
  const toast = useToast();
  const edit = useEditClip();
  const move = useMoveClip();
  const video = useRef<HTMLVideoElement>(null);
  const [previewing, setPreviewing] = useState(false);
  const [posting, setPosting] = useState(false);
  const [start, setStart] = useState(formatClipTime(clip.startMs));
  const [end, setEnd] = useState(formatClipTime(clip.endMs));

  const clipSrc = mediaUrl(clip.url);
  const badge = clipBadge(clip.status);
  const sample = sampleClipLine(clip);
  const actions = clipActions(clip.status);
  const startMs = parseClipTime(start);
  const endMs = parseClipTime(end);
  const changed = startMs !== clip.startMs || endMs !== clip.endMs;
  const problem = changed ? trimProblem(startMs, endMs, durationMs) : null;

  function run(action: "select" | "dismiss" | "restore") {
    move.mutate(
      { id: clip.id, clientId: clip.clientId, move: action },
      { onError: (error) => toast.error(t("Couldn't do that"), errorMessage(error)) },
    );
  }

  function saveTrim() {
    if (startMs === null || endMs === null || problem) return;
    edit.mutate(
      { id: clip.id, clientId: clip.clientId, startMs, endMs },
      { onError: (error) => toast.error(t("Couldn't save the trim"), errorMessage(error)) },
    );
  }

  /** The preview stops at the clip's end, and a replay starts from its start. */
  function holdRange() {
    const player = video.current;
    if (player && player.currentTime * 1000 >= clip.endMs) {
      player.pause();
      player.currentTime = clip.startMs / 1000;
    }
  }

  function takePosition(set: (text: string) => void) {
    const player = video.current;
    if (player) set(formatClipTime(Math.round(player.currentTime * 1000)));
  }

  return (
    <li className="flex flex-col gap-3 rounded-xl border border-line bg-panel p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-xs tabular-nums text-steel">
            {t("#{rank} · {score} · {start} to {end} · {length}", {
              rank: clip.rank,
              score: scoreLabel(clip.score),
              start: formatClipTime(clip.startMs),
              end: formatClipTime(clip.endMs),
              length: clipLength(clip.startMs, clip.endMs),
            })}
          </p>
          <p dir="auto" className="text-sm font-medium text-paper">
            {clip.title}
          </p>
        </div>
        <Badge tone={badge.tone}>{badge.label}</Badge>
      </div>

      <p dir="auto" className="text-sm text-paper">
        {t("“{hook}”", { hook: clip.hook })}
      </p>
      <p className="text-sm text-steel">{clip.reason}</p>
      {sample ? <p className="text-xs leading-snug text-amber-200">{sample}</p> : null}
      {clip.status === "FAILED" && clip.error ? (
        <p role="alert" className="text-sm text-red-300">
          {tMessage(clip.error)}
        </p>
      ) : null}

      {clip.status === "READY" && clipSrc ? (
        <div className="flex flex-wrap items-end gap-3">
          <MediaPlayer
            kind="video"
            noun="clip"
            src={clipSrc}
            poster={mediaUrl(clip.posterUrl)}
            className="aspect-[9/16] max-h-80 rounded-lg bg-black"
          />
          <a
            href={mediaUrl(clip.url, { download: true }) ?? clipSrc}
            download
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-8 items-center rounded-md px-3 pointer-coarse:h-10 text-xs font-medium text-steel transition duration-200 hover:bg-paper/[0.05] hover:text-paper"
          >
            {t("Download")}
          </a>
        </div>
      ) : null}

      {clip.post ? <ClipPostLine post={clip.post} clientId={clip.clientId} /> : null}
      {canManage && canMakePost(clip) ? (
        <div className="flex flex-col items-start gap-2">
          <Button variant="primary" onClick={() => setPosting(true)}>
            {t("Make a post")}
          </Button>
          <p className="text-xs leading-relaxed text-steel">{CLIP_POST_PROMISE}</p>
        </div>
      ) : null}
      {posting ? (
        <ClipPostDialog
          clip={clip}
          recordingCampaignId={recordingCampaignId}
          open
          onClose={() => setPosting(false)}
        />
      ) : null}

      {sourceUrl && clip.status !== "DISMISSED" ? (
        previewing ? (
          <MediaPlayer
            kind="video"
            noun="recording"
            autoPlay
            videoRef={video}
            src={previewSrc(sourceUrl, clip.startMs, clip.endMs)}
            onTimeUpdate={holdRange}
            className="max-h-72 w-full rounded-lg bg-black"
            wrapperClassName="w-full"
          />
        ) : null
      ) : null}

      {actions.trim && canManage ? (
        <div className="flex flex-wrap items-end gap-3">
          <Input
            label={t("Start")}
            hint={t("minutes:seconds")}
            value={start}
            inputMode="decimal"
            dir="ltr"
            className="w-32"
            onChange={(event) => setStart(event.target.value)}
          />
          <Input
            label={t("End")}
            hint={t("minutes:seconds")}
            value={end}
            inputMode="decimal"
            dir="ltr"
            className="w-32"
            onChange={(event) => setEnd(event.target.value)}
          />
          {previewing ? (
            <>
              <Button variant="ghost" size="sm" onClick={() => takePosition(setStart)}>
                {t("Start here")}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => takePosition(setEnd)}>
                {t("End here")}
              </Button>
            </>
          ) : null}
          <Button
            size="sm"
            disabled={!changed || problem !== null}
            loading={edit.isPending}
            onClick={saveTrim}
          >
            {t("Save trim")}
          </Button>
        </div>
      ) : null}
      {problem ? (
        <p role="alert" className="text-xs text-red-300">
          {problem}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-1">
        {sourceUrl && clip.status !== "DISMISSED" ? (
          <Button
            variant="ghost"
            size="sm"
            aria-pressed={previewing}
            onClick={() => setPreviewing(!previewing)}
          >
            {previewing ? t("Hide preview") : t("Preview")}
          </Button>
        ) : null}
        {canManage && actions.keep ? (
          <Button
            variant="primary"
            size="sm"
            loading={move.isPending && move.variables?.move === "select"}
            onClick={() => run("select")}
          >
            {clip.status === "FAILED" ? t("Keep it to try again") : t("Keep")}
          </Button>
        ) : null}
        {canManage && actions.drop ? (
          <Button
            variant="ghost"
            size="sm"
            loading={move.isPending && move.variables?.move === "dismiss"}
            onClick={() => run("dismiss")}
          >
            {t("Drop")}
          </Button>
        ) : null}
        {canManage && actions.restore ? (
          <Button
            variant="ghost"
            size="sm"
            loading={move.isPending && move.variables?.move === "restore"}
            onClick={() => run("restore")}
          >
            {t("Bring back")}
          </Button>
        ) : null}
      </div>
    </li>
  );
}
