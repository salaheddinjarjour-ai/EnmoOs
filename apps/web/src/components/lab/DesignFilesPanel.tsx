"use client";

import { rich, t, tMessage } from "@/i18n";
import type { DesignArtifactDto, DesignFileDto } from "@enmo/shared";
import {
  useId,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type ReactNode,
  type Ref,
} from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { UserText } from "@/components/ui/UserText";
import { RelativeTime } from "@/components/ui/time";
import { useBringInDesign, useDesignFiles } from "@/hooks/useDesignArtifacts";
import { ApiError, errorMessage } from "@/lib/api";
import {
  BRING_IN_EMPTY,
  BRING_IN_NOTE,
  BRING_IN_TITLE,
  BRING_IN_WAITING,
  fileAction,
  fileChip,
  fileSize,
  folderOf,
  kindLabel,
} from "./design-sync-model";
import { FileGlyph } from "./DesignGlyphs";

/*
 * The Design view's "Bring into EnmoLab" panel (milestone 6): the files of the client's OpenDesign
 * project as the workspace lists them now, newest first, each with what ENMO already holds of it.
 * "Bring in" copies a file exactly as it is into a private draft, which the view then opens. Beside
 * the workspace on a wide screen; on a narrower one, a modal sheet over the page under the top bar
 * (a <dialog> opened with showModal, so the frame and the page behind it can't be reached while
 * it is open). Escape closes it wherever the focus is in it, as its Close button does.
 */

export function DesignFilesPanel({
  id,
  client,
  ready,
  headingRef,
  onClose,
  onBroughtIn,
}: {
  id: string;
  client: { id: string; name: string };
  /** The workspace is open, so the project exists and its files can be read. */
  ready: boolean;
  /** The panel's title, which takes the focus when the panel opens. */
  headingRef?: Ref<HTMLHeadingElement>;
  onClose: () => void;
  onBroughtIn: (artifact: DesignArtifactDto) => void;
}) {
  const titleId = useId();
  const files = useDesignFiles(client.id, ready);
  const bringIn = useBringInDesign();

  const busyPath = bringIn.isPending ? (bringIn.variables?.path ?? null) : null;
  const failedPath = bringIn.isError ? (bringIn.variables?.path ?? null) : null;
  const take = (file: DesignFileDto) =>
    bringIn.mutate(
      { clientId: client.id, path: file.path },
      { onSuccess: (artifact) => onBroughtIn(artifact) },
    );

  return (
    <Sheet id={id} titleId={titleId} onClose={onClose}>
      <header className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2
            ref={headingRef}
            id={titleId}
            tabIndex={-1}
            className="font-display text-base font-semibold tracking-tight text-paper outline-none"
          >
            {BRING_IN_TITLE}
          </h2>
          <p dir="auto" className="truncate text-xs text-steel text-app-start">
            {rich("{client}'s design project", { client: <UserText>{client.name}</UserText> })}
          </p>
        </div>
        <div className="flex flex-none items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void files.refetch()}
            disabled={!ready}
            loading={ready && files.isFetching}
          >
            {t("Refresh")}
          </Button>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("Close the file list")}
            className="flex size-9 items-center justify-center rounded-lg text-steel transition duration-200 hover:bg-raised hover:text-paper"
          >
            <svg
              aria-hidden
              viewBox="0 0 16 16"
              className="size-4"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.5}
              strokeLinecap="round"
            >
              <path d="m4 4 8 8M12 4l-8 8" />
            </svg>
          </button>
        </div>
      </header>
      <p className="border-b border-line px-4 py-2.5 text-xs leading-relaxed text-pretty text-steel">
        {BRING_IN_NOTE}
      </p>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {!ready ? (
          <p role="status" className="px-2 py-4 text-sm text-steel">
            {BRING_IN_WAITING}
          </p>
        ) : files.isPending ? (
          <LoadingRegion label={t("Loading the project's files")}>
            <div className="flex flex-col gap-2 p-2">
              {Array.from({ length: 4 }, (_, index) => (
                <Skeleton key={index} className="h-14 w-full rounded-xl" />
              ))}
            </div>
          </LoadingRegion>
        ) : files.isError ? (
          <div className="flex flex-col items-start gap-3 p-2">
            <FormAlert>{errorMessage(files.error)}</FormAlert>
            {canRetry(files.error) ? (
              <Button size="sm" onClick={() => void files.refetch()}>
                {t("Try again")}
              </Button>
            ) : null}
          </div>
        ) : files.data.files.length === 0 ? (
          <p className="px-2 py-4 text-sm leading-relaxed text-steel">{BRING_IN_EMPTY}</p>
        ) : (
          <ul aria-label={t("Files in the design project")} className="flex flex-col">
            {files.data.files.map((file) => (
              <FileRow
                key={file.path}
                file={file}
                busy={busyPath === file.path}
                locked={busyPath !== null && busyPath !== file.path}
                error={failedPath === file.path ? errorMessage(bringIn.error) : null}
                onBringIn={() => take(file)}
              />
            ))}
          </ul>
        )}
      </div>
    </Sheet>
  );
}

/** Below Tailwind's `lg`: the file list can't sit beside the workspace there. */
const narrowWindow = () => window.matchMedia("(max-width: 1023.98px)");

function subscribeNarrow(onChange: () => void): () => void {
  const query = narrowWindow();
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** Whether the window is narrower than the file list needs to sit beside the workspace. */
function useNarrow(): boolean {
  return useSyncExternalStore(
    subscribeNarrow,
    () => narrowWindow().matches,
    () => false,
  );
}

/**
 * Where the list sits: beside the workspace on a wide screen (a labelled region in the page), a
 * modal sheet on a narrow one. The sheet is a native <dialog> in the top layer: the browser keeps
 * the focus in it and makes everything behind it inert (the frame included) until it closes.
 */
function Sheet({
  id,
  titleId,
  onClose,
  children,
}: {
  id: string;
  titleId: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const narrow = useNarrow();
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!narrow || !dialog) return;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, [narrow]);

  if (narrow) {
    return (
      <dialog
        ref={ref}
        id={id}
        aria-labelledby={titleId}
        aria-modal="true"
        onCancel={(event) => {
          event.preventDefault();
          onClose();
        }}
        className="fixed inset-x-0 top-[var(--shell-top)] bottom-0 m-0 h-auto max-h-none w-full max-w-none border-0 border-t border-line bg-panel p-0 text-paper backdrop:bg-void/50 open:flex open:flex-col"
      >
        {children}
      </dialog>
    );
  }
  return (
    <aside
      id={id}
      aria-labelledby={titleId}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}
      className="flex min-h-0 w-[23.75rem] shrink-0 flex-col border-s border-line bg-panel"
    >
      {children}
    </aside>
  );
}

/** Whether trying again can help: the workspace or the API didn't answer, rather than said no. */
function canRetry(error: unknown): boolean {
  return !(error instanceof ApiError) || error.status === 0 || error.status >= 500;
}

const CHIP_TONE = { positive: "positive", warning: "warning", muted: "muted" } as const;

function FileRow({
  file,
  busy,
  locked,
  error,
  onBringIn,
}: {
  file: DesignFileDto;
  busy: boolean;
  locked: boolean;
  error: string | null;
  onBringIn: () => void;
}) {
  const action = fileAction(file);
  const chip = fileChip(file);
  const folder = folderOf(file.path);
  return (
    <li className="flex flex-col gap-2 rounded-xl px-2.5 py-2.5 transition-colors duration-200 ease-enmo hover:bg-raised/60">
      <div className="flex items-start gap-3">
        <FileGlyph kind={file.kind} className="mt-0.5 size-5 flex-none text-steel" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p
            dir="auto"
            title={file.path}
            className="truncate text-sm font-medium text-paper text-app-start"
          >
            {file.name}
          </p>
          {folder ? (
            <p dir="auto" title={folder} className="truncate text-xs text-steel/80 text-app-start">
              {folder}
            </p>
          ) : null}
          <p className="text-xs text-steel">
            {kindLabel(file.kind)} · {fileSize(file.bytes)}
            {file.modifiedAt ? (
              <> {rich("· changed {time}", { time: <RelativeTime iso={file.modifiedAt} /> })}</>
            ) : null}
          </p>
        </div>
        {action ? (
          <Button
            size="sm"
            variant={file.broughtIn ? "ghost" : "secondary"}
            aria-label={
              file.broughtIn
                ? t("Bring in again {name}", { name: file.name })
                : t("Bring in {name}", { name: file.name })
            }
            loading={busy}
            disabled={locked}
            onClick={onBringIn}
          >
            {action}
          </Button>
        ) : null}
      </div>
      {chip || file.blocked ? (
        <div className="flex flex-wrap items-center gap-2 ps-8">
          {chip ? <Badge tone={CHIP_TONE[chip.tone]}>{chip.label}</Badge> : null}
          {file.blocked ? <p className="text-xs text-steel">{tMessage(file.blocked)}</p> : null}
        </div>
      ) : null}
      {error ? <FormAlert className="ms-8">{error}</FormAlert> : null}
    </li>
  );
}
