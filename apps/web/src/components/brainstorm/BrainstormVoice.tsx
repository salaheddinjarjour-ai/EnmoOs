"use client";

import { rich, t, tMessage } from "@/i18n";
import { BRAINSTORM_TITLE_MAX_LENGTH } from "@enmo/shared";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { formatClock, taskLine } from "@/components/uploads/upload-model";
import { useUploader } from "@/components/uploads/useUploader";
import { useVoiceRecorder } from "@/components/uploads/useVoiceRecorder";
import { useCreateBrainstormItem } from "@/hooks/useBrainstorm";
import { useUpload } from "@/hooks/useUploads";
import { errorMessage } from "@/lib/api";

/*
 * A voice note for the client's ideas (Phase 2, unit C), on the Brief's uploader and recorder (unit B):
 * record in the browser or choose an audio file, it uploads for the picked client and is written
 * out as text, and "Save the voice note" adds it as an idea. The recording also stays on the
 * client's Footage shelf. Keyed by client by the caller, so a half-made note never crosses over.
 */
export function BrainstormVoice({ clientId, onSaved }: { clientId: string; onSaved: () => void }) {
  const uploader = useUploader({ clientId });
  const recorder = useVoiceRecorder();
  const create = useCreateBrainstormItem();
  const input = useRef<HTMLInputElement>(null);
  const [taskKey, setTaskKey] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [title, setTitle] = useState("");

  const task = uploader.tasks.find((item) => item.key === taskKey) ?? null;
  const upload = useUpload(task?.uploadId ?? null);
  const ready = upload.data?.status === "READY";
  const failed = task?.state === "failed" || upload.data?.status === "FAILED";

  async function send(file: File) {
    setProblem(null);
    const key = await uploader.add(file, "VOICE_NOTE");
    if (key === null)
      setProblem(t("That file can't be used as a voice note. Choose an audio file."));
    setTaskKey(key);
  }

  async function finishRecording() {
    const file = await recorder.stop();
    if (file) await send(file);
    else setProblem(t("Nothing was recorded."));
  }

  function reset() {
    if (taskKey) uploader.dismiss(taskKey);
    setTaskKey(null);
    setProblem(null);
    setTitle("");
    create.reset();
  }

  function save() {
    const uploadId = upload.data?.id;
    if (!uploadId) return;
    create.mutate(
      { clientId, kind: "VOICE", uploadId, title: title.trim() },
      {
        onSuccess: () => {
          reset();
          onSaved();
        },
      },
    );
  }

  if (recorder.recording) {
    return (
      <div
        className="flex flex-wrap items-center gap-2"
        role="group"
        aria-label={t("Recording a voice note")}
      >
        <span className="flex items-center gap-2 text-xs tabular-nums text-paper">
          <span className="size-2 animate-pulse rounded-full bg-red-400" aria-hidden="true" />
          {rich("Recording {clock}", { clock: formatClock(recorder.elapsedMs) })}
        </span>
        <Button size="sm" variant="secondary" onClick={() => void finishRecording()}>
          {t("Stop and upload")}
        </Button>
        <Button size="sm" variant="ghost" onClick={recorder.discard}>
          {t("Discard##recording")}
        </Button>
      </div>
    );
  }

  if (task) {
    return (
      <div className="flex flex-col gap-3" role="status" aria-live="polite">
        <p className={failed ? "text-xs text-red-300" : "text-xs tabular-nums text-steel"}>
          {failed
            ? tMessage(task.error ?? upload.data?.error ?? t("The upload failed."))
            : ready
              ? t("The recording is uploaded. Its transcript follows on the card.")
              : taskLine(task)}
        </p>
        {ready ? (
          <Input
            label={t("Title (optional)")}
            value={title}
            maxLength={BRAINSTORM_TITLE_MAX_LENGTH}
            onChange={(event) => setTitle(event.target.value)}
          />
        ) : null}
        {create.isError ? <FormAlert>{errorMessage(create.error)}</FormAlert> : null}
        <div className="flex flex-wrap gap-2">
          {ready ? (
            <Button size="sm" variant="primary" loading={create.isPending} onClick={save}>
              {t("Save the voice note")}
            </Button>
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
              {failed ? t("Dismiss") : t("Discard##recording")}
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {recorder.supported ? (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            setProblem(null);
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
      <Button size="sm" variant="ghost" onClick={() => input.current?.click()}>
        {recorder.supported ? t("or choose a file") : t("Choose an audio file")}
      </Button>
      {recorder.error || problem ? (
        <span role="alert" className="text-xs text-red-300">
          {recorder.error ?? problem}
        </span>
      ) : null}
    </div>
  );
}
