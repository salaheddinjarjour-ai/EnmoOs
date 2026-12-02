"use client";

import { rich, t, tMessage } from "@/i18n";
import type { NamedRef, UploadDto } from "@enmo/shared";
import { useRef, useState, type DragEvent } from "react";
import { ClipsPanel } from "@/components/clips/ClipsPanel";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { UserText } from "@/components/ui/UserText";
import { cx } from "@/components/ui/cx";
import { FormAlert } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";
import { formatDate } from "@/components/ui/time";
import {
  useArchiveUpload,
  useTranscribeAgain,
  useUpdateUploadNote,
  useUploads,
} from "@/hooks/useUploads";
import { errorMessage, mediaUrl } from "@/lib/api";
import { useCan } from "@/lib/auth";
import { useRuntimeCapabilities } from "@/lib/capabilities";
import { SampleTranscriptNote } from "./SampleTranscriptNote";
import { TranscriptView } from "./TranscriptView";
import {
  footageProtectionLine,
  isInterrupted,
  kindForFile,
  percent,
  taskLine,
  uploadMeta,
  uploadStatus,
  visibleTasks,
  type UploadTask,
} from "./upload-model";
import { useUploader, type Uploader } from "./useUploader";

/*
 * The Lab's Footage shelf (Phase 2, unit B): a client's raw footage and voice notes. Choose or drop
 * files to upload them (they carry on after a dropped connection, a reload or a restart: choose the
 * same file again); each one then shows its transcript once it has been made. A transcript is the
 * text the team's agents read, so a long shoot can be cut into short posts.
 */

const LANGUAGES = [
  { value: "", label: t("Detect the language") },
  { value: "ar", label: t("Arabic") },
  { value: "en", label: t("English") },
] as const;

export function FootageShelf({ client }: { client: NamedRef | null }) {
  const canWrite = useCan("uploads.write");
  const toast = useToast();
  const uploader = useUploader({ clientId: client?.id ?? null });
  const uploads = useUploads(
    { clientId: client?.id ?? undefined, limit: 100 },
    { enabled: client !== null },
  );
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const protection = footageProtectionLine(useRuntimeCapabilities().data?.storage);

  const rows = uploads.data ?? [];
  const tasks = visibleTasks(uploader.tasks, rows);
  const activeIds = new Set(
    uploader.tasks.flatMap((task) => (task.uploadId ? [task.uploadId] : [])),
  );

  function take(files: FileList | null) {
    for (const file of Array.from(files ?? [])) {
      const kind = kindForFile(file);
      if (kind === null) {
        toast.error(
          t("Can't upload that"),
          t("{file} isn't a video, audio, image or document file.", { file: file.name }),
        );
        continue;
      }
      void uploader.add(file, kind);
    }
    if (input.current) input.current.value = "";
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    if (canWrite && client) take(event.dataTransfer.files);
  }

  return (
    <section
      aria-labelledby="footage-title"
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      className={cx(
        "mt-10 flex flex-col gap-5 rounded-2xl border border-dashed px-5 py-5 transition-colors duration-200",
        dragging ? "border-enmo/60 bg-enmo/[0.04]" : "border-line",
      )}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <div className="flex min-w-0 flex-col gap-1">
          <h3 id="footage-title" className="text-sm font-medium text-paper">
            {t("Raw footage and voice notes")}
          </h3>
          <p className="text-sm text-steel">
            {client
              ? t(
                  "Upload long videos and voice notes for {client}: each is written out as text the team can cut short posts from. Documents and images (decks, guidelines, sheets, reports) are kept here too and read for the client's profile.",
                  { client: client.name },
                )
              : t("Pick a client to upload its footage, voice notes, PDFs and images.")}
          </p>
          {protection ? <p className="text-xs text-steel">{protection}</p> : null}
        </div>
        {canWrite && client ? (
          <>
            <input
              ref={input}
              type="file"
              multiple
              accept="video/*,audio/*,image/*,application/pdf,.pdf,.docx,.pptx,.xlsx,.csv,.txt,.md"
              className="sr-only"
              aria-label={t("Choose files to upload")}
              tabIndex={-1}
              onChange={(event) => take(event.target.files)}
            />
            <Button variant="primary" size="sm" onClick={() => input.current?.click()}>
              {t("Choose files")}
            </Button>
          </>
        ) : null}
      </div>

      {tasks.length > 0 ? (
        <ul className="flex flex-col gap-3" aria-label={t("Uploading now")}>
          {tasks.map((task) => (
            <TaskRow key={task.key} task={task} uploader={uploader} />
          ))}
        </ul>
      ) : null}

      {client === null ? null : uploads.isPending ? (
        <Skeleton className="h-16 w-full rounded-xl" />
      ) : uploads.isError ? (
        <div className="flex flex-col items-start gap-3">
          <FormAlert>{errorMessage(uploads.error)}</FormAlert>
          <Button size="sm" onClick={() => void uploads.refetch()}>
            {t("Try again")}
          </Button>
        </div>
      ) : rows.length === 0 && tasks.length === 0 ? (
        <p className="text-sm text-steel">
          {rich("Nothing uploaded for {client} yet.", {
            client: <UserText>{client.name}</UserText>,
          })}
        </p>
      ) : (
        <ul
          className="flex flex-col divide-y divide-line"
          aria-label={t("{client}'s uploads", { client: client.name })}
        >
          {rows.map((upload) => (
            <UploadItem
              key={upload.id}
              upload={upload}
              interrupted={isInterrupted(upload, activeIds)}
              canWrite={canWrite}
              onChoose={() => input.current?.click()}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function TaskRow({ task, uploader }: { task: UploadTask; uploader: Uploader }) {
  const value = percent(task.sent, task.total);
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-line bg-panel px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <p dir="auto" className="min-w-0 truncate text-sm font-medium text-paper text-app-start">
          {task.fileName}
        </p>
        <div className="flex shrink-0 items-center gap-1">
          {task.state === "uploading" ? (
            <Button variant="ghost" size="sm" onClick={() => uploader.pause(task.key)}>
              {t("Pause")}
            </Button>
          ) : null}
          {task.state === "paused" ? (
            <Button variant="ghost" size="sm" onClick={() => uploader.resume(task.key)}>
              {t("Resume")}
            </Button>
          ) : null}
          {task.state === "failed" ? (
            <Button variant="ghost" size="sm" onClick={() => uploader.dismiss(task.key)}>
              {t("Dismiss")}
            </Button>
          ) : task.state !== "finishing" ? (
            <Button variant="ghost" size="sm" onClick={() => uploader.cancel(task.key)}>
              {t("Cancel")}
            </Button>
          ) : null}
        </div>
      </div>
      {task.state === "failed" ? (
        <p role="alert" className="text-xs text-red-300">
          {taskLine(task)}
        </p>
      ) : (
        <>
          <div
            role="progressbar"
            aria-label={t("Uploading {fileName}", { fileName: task.fileName })}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={value}
            className="h-1.5 overflow-hidden rounded-full bg-paper/10"
          >
            <div
              className="h-full rounded-full bg-enmo transition-[width] duration-200 ease-enmo"
              style={{ width: `${value}%` }}
            />
          </div>
          <p className="text-xs tabular-nums text-steel" aria-live="polite">
            {taskLine(task)}
          </p>
        </>
      )}
    </li>
  );
}

function UploadItem({
  upload,
  interrupted,
  canWrite,
  onChoose,
}: {
  upload: UploadDto;
  interrupted: boolean;
  canWrite: boolean;
  onChoose: () => void;
}) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [language, setLanguage] = useState("");
  const archive = useArchiveUpload();
  const again = useTranscribeAgain();
  const saveNote = useUpdateUploadNote();
  const [note, setNote] = useState(upload.note);
  const status = interrupted
    ? { label: t("Interrupted"), tone: "warning" as const }
    : uploadStatus(upload);
  const hasTranscript = upload.transcript !== null;
  const canCut = upload.kind === "FOOTAGE" && upload.transcript?.status === "READY";
  const canManageClips = useCan("clips.manage");
  const canAsk =
    canWrite &&
    upload.status === "READY" &&
    (upload.transcript?.status === "READY" || upload.transcript?.status === "FAILED");

  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="truncate text-sm font-medium text-paper text-app-start" dir="auto">
            {upload.fileName}
          </p>
          <p className="text-xs text-steel">
            {uploadMeta(upload)} · {formatDate(upload.createdAt)}
          </p>
        </div>
        <Badge tone={status.tone}>{status.label}</Badge>
      </div>

      {interrupted ? (
        <p className="text-sm text-steel">
          {t(
            "This upload stopped before the end. Choose the same file again and it carries on from where it got to.",
          )}{" "}
          <button
            type="button"
            onClick={onChoose}
            className="text-paper underline underline-offset-2"
          >
            {t("Choose the file")}
          </button>
        </p>
      ) : upload.status === "FAILED" ? (
        <p className="text-sm text-red-300">
          {upload.error ? tMessage(upload.error) : t("This upload failed.")}
        </p>
      ) : upload.transcript?.status === "FAILED" ? (
        <p className="text-sm text-red-300">
          {upload.transcript.error
            ? tMessage(upload.transcript.error)
            : t("The transcript failed.")}
        </p>
      ) : upload.transcript?.snippet ? (
        <p dir="auto" className="line-clamp-2 text-sm text-steel">
          {upload.transcript.snippet}
        </p>
      ) : null}
      <SampleTranscriptNote transcript={upload.transcript} />

      {upload.status === "READY" ? (
        <div className="flex flex-wrap items-center gap-1">
          {mediaUrl(upload.url) ? (
            <a
              href={mediaUrl(upload.url) ?? undefined}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-8 items-center rounded-md px-3 pointer-coarse:h-10 text-xs font-medium text-steel transition duration-200 hover:bg-paper/[0.05] hover:text-paper"
            >
              {t("Open file")}
            </a>
          ) : null}
          <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open
              ? t("Hide details")
              : canCut
                ? t("Transcript, clips and note")
                : hasTranscript
                  ? t("Transcript and note")
                  : t("Note")}
          </Button>
          {canWrite ? (
            <Button
              variant="ghost"
              size="sm"
              loading={archive.isPending}
              onClick={() =>
                archive.mutate(upload.id, {
                  onError: (error) => toast.error(t("Couldn't remove it"), errorMessage(error)),
                })
              }
            >
              {t("Remove from the shelf")}
            </Button>
          ) : null}
        </div>
      ) : null}

      {open ? (
        <div className="flex flex-col gap-4 rounded-xl border border-line bg-panel p-4">
          {canCut ? <ClipsPanel upload={upload} canManage={canManageClips} /> : null}
          {hasTranscript && upload.transcript?.status === "READY" ? (
            <TranscriptView uploadId={upload.id} />
          ) : null}
          {canAsk ? (
            <div className="flex flex-wrap items-end gap-3">
              <Select
                label={t("Language")}
                options={LANGUAGES}
                value={language}
                onChange={(event) => setLanguage(event.target.value)}
                className="w-48"
              />
              <Button
                size="sm"
                loading={again.isPending}
                onClick={() =>
                  again.mutate(
                    { id: upload.id, language: language || null },
                    {
                      onSuccess: () =>
                        toast.success(t("Transcribing again"), t("The new text will appear here.")),
                      onError: (error) => toast.error(t("Couldn't start it"), errorMessage(error)),
                    },
                  )
                }
              >
                {t("Transcribe again")}
              </Button>
            </div>
          ) : null}
          <Textarea
            label={t("Note for the team")}
            hint={t("Which parts matter, who is speaking.")}
            value={note}
            maxLength={2000}
            rows={2}
            disabled={!canWrite}
            onChange={(event) => setNote(event.target.value)}
            onBlur={() => {
              if (note.trim() !== upload.note) {
                saveNote.mutate(
                  { id: upload.id, note },
                  {
                    onError: (error) =>
                      toast.error(t("Couldn't save the note"), errorMessage(error)),
                  },
                );
              }
            }}
          />
        </div>
      ) : null}
    </li>
  );
}
