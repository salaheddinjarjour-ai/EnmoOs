"use client";

import { rich, t, tMessage } from "@/i18n";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { useTranscript, useUpload } from "@/hooks/useUploads";
import { errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";
import {
  briefTextFromTranscript,
  formatClock,
  sampleTranscriptLine,
  taskLine,
  voiceNoteUse,
} from "./upload-model";
import { useUploader } from "./useUploader";
import { useVoiceRecorder } from "./useVoiceRecorder";

/*
 * The voice-note button of the brief composer (Phase 2, unit B): record a note in the browser, or
 * choose an audio file, and it is uploaded for the picked client and written out as text. When the
 * transcript is ready, "Use in the brief" puts it in the composer to edit before sending. The note
 * stays on the client's Footage shelf either way.
 */

export function VoiceNoteButton({
  clientId,
  onUse,
}: {
  /** The client the brief is for; a voice note belongs to one. */
  clientId: string | null;
  /** Receives the transcript to put in the composer. */
  onUse: (text: string) => void;
}) {
  const canUpload = useCan("uploads.write");
  const uploader = useUploader({ clientId });
  const recorder = useVoiceRecorder();
  const input = useRef<HTMLInputElement>(null);
  const [taskKey, setTaskKey] = useState<string | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);

  const task = uploader.tasks.find((item) => item.key === taskKey) ?? null;
  const upload = useUpload(task?.uploadId ?? null);
  const transcriptReady = upload.data?.transcript?.status === "READY";
  const transcript = useTranscript(upload.data?.id ?? null, { enabled: transcriptReady });
  const sample = sampleTranscriptLine(upload.data?.transcript);
  const use = voiceNoteUse(upload.data?.transcript);

  if (!canUpload) return null;

  async function send(file: File) {
    setRecordError(null);
    setTaskKey(await uploader.add(file, "VOICE_NOTE"));
  }

  function reset() {
    if (taskKey) uploader.dismiss(taskKey);
    setTaskKey(null);
    setRecordError(null);
  }

  async function finishRecording() {
    const file = await recorder.stop();
    if (file) await send(file);
    else setRecordError(t("Nothing was recorded."));
  }

  const noClient = clientId === null;
  const why = noClient
    ? t("Pick a client first: a voice note is kept with its client.")
    : undefined;

  if (recorder.recording) {
    return (
      <div
        className="flex items-center gap-2"
        role="group"
        aria-label={t("Recording a voice note")}
      >
        <span className="flex items-center gap-2 text-xs tabular-nums text-paper" aria-live="off">
          <span className="size-2 animate-pulse rounded-full bg-red-400" aria-hidden="true" />
          {rich("Recording {clock}", { clock: formatClock(recorder.elapsedMs) })}
        </span>
        <Button size="sm" variant="secondary" onClick={() => void finishRecording()}>
          {t("Stop and transcribe")}
        </Button>
        <Button size="sm" variant="ghost" onClick={recorder.discard}>
          {t("Discard##recording")}
        </Button>
      </div>
    );
  }

  if (task) {
    const failed = task.state === "failed" || upload.data?.status === "FAILED";
    return (
      <div className="flex min-w-0 flex-wrap items-center gap-2" role="status" aria-live="polite">
        {failed ? (
          <span className="text-xs text-red-300">
            {task.error ??
              (upload.data?.error ? tMessage(upload.data.error) : t("The upload failed."))}
          </span>
        ) : upload.data?.transcript?.status === "FAILED" ? (
          <span className="text-xs text-red-300">
            {upload.data.transcript.error
              ? tMessage(upload.data.transcript.error)
              : t("The transcript failed.")}
          </span>
        ) : transcriptReady ? (
          <span className={sample ? "text-xs text-amber-200" : "text-xs text-steel"}>
            {sample ?? t("The transcript is ready.")}
          </span>
        ) : task.state === "finishing" || upload.data?.status === "READY" ? (
          <span className="text-xs text-steel">{t("Writing out what was said…")}</span>
        ) : (
          <span className="text-xs tabular-nums text-steel">{taskLine(task)}</span>
        )}
        {transcriptReady ? (
          <Button
            size="sm"
            variant={use.variant}
            loading={transcript.isPending}
            disabled={!transcript.data}
            onClick={() => {
              if (!transcript.data) return;
              onUse(briefTextFromTranscript(transcript.data.text));
              reset();
            }}
          >
            {use.label}
          </Button>
        ) : null}
        {transcript.isError ? (
          <span className="text-xs text-red-300">{errorMessage(transcript.error)}</span>
        ) : null}
        {task.state === "uploading" || task.state === "paused" ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              uploader.cancel(task.key);
              setTaskKey(null);
            }}
          >
            {t("Cancel")}
          </Button>
        ) : (
          <Button size="sm" variant="ghost" onClick={reset}>
            {transcriptReady ? t("Discard##recording") : failed ? t("Dismiss") : t("Hide")}
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2" title={why}>
      {recorder.supported ? (
        <Button
          size="sm"
          variant="secondary"
          disabled={noClient}
          onClick={() => {
            setRecordError(null);
            void recorder.start();
          }}
        >
          {t("Record a voice note")}
        </Button>
      ) : null}
      <input
        ref={input}
        type="file"
        accept="audio/*"
        className="sr-only"
        aria-label={t("Choose an audio file")}
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void send(file);
          event.target.value = "";
        }}
      />
      <Button size="sm" variant="ghost" disabled={noClient} onClick={() => input.current?.click()}>
        {recorder.supported ? t("or choose a file") : t("Choose an audio file")}
      </Button>
      {recorder.error || recordError ? (
        <span role="alert" className="text-xs text-red-300">
          {recorder.error ?? recordError}
        </span>
      ) : null}
    </div>
  );
}
