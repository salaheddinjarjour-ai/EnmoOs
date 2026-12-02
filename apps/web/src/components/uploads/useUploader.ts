"use client";

import { t } from "@/i18n";
import { UPLOAD_TUS_PATH, type UploadKind } from "@enmo/shared";
import { useCallback, useEffect, useReducer, useRef } from "react";
import { Upload } from "tus-js-client";
import { apiUrl } from "@/lib/api";
import {
  TUS_CHUNK_BYTES,
  fileTypeOf,
  refusalFor,
  tasksReducer,
  tusMetadata,
  type UploadTask,
} from "./upload-model";

/*
 * Resumable uploads over tus (Phase 2, unit B). Each file goes in 8 MB pieces; the address of an
 * upload in progress is kept in the browser (tus-js-client's own store, keyed by the file's name,
 * size and date), so choosing the same file again after a reload or a crash carries on from the
 * last byte the server has. Pause stops sending, resume carries on, cancel tells the server to
 * forget it. The server's reasons for refusing a file (wrong type, too large) come back in words.
 */

const RETRY_DELAYS_MS = [0, 1000, 3000, 5000, 10_000];
const STOPPED = t(
  "The upload stopped. Check your connection, then choose the file again to carry on.",
);

/** The server's one-line reason, when it gave one, else a general sentence. */
function failureMessage(error: unknown): string {
  const response = (error as { originalResponse?: { getBody(): string } | null }).originalResponse;
  const body = response?.getBody().trim();
  return body && body.length < 300 ? body : STOPPED;
}

function newKey(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface Uploader {
  tasks: readonly UploadTask[];
  /** Starts (or continues) sending a file; returns the task's key, or null when it was refused. */
  add(file: File, kind: UploadKind): Promise<string | null>;
  pause(key: string): void;
  resume(key: string): void;
  /** Stops the upload and has the server forget it. */
  cancel(key: string): void;
  /** Removes a finished or failed task from the list. */
  dismiss(key: string): void;
}

export function useUploader({
  clientId,
  campaignId = null,
}: {
  clientId: string | null;
  campaignId?: string | null;
}): Uploader {
  const [tasks, dispatch] = useReducer(tasksReducer, []);
  const running = useRef(new Map<string, Upload>());

  // Leaving the page stops sending but doesn't cancel: the same file picks up where it stopped.
  useEffect(() => {
    const uploads = running.current;
    return () => {
      for (const upload of uploads.values()) void upload.abort(false).catch(() => undefined);
      uploads.clear();
    };
  }, []);

  const add = useCallback(
    async (file: File, kind: UploadKind): Promise<string | null> => {
      const key = newKey();
      const base = {
        key,
        fileName: file.name,
        kind,
        total: file.size,
        sent: 0,
        uploadId: null,
        resumed: false,
      };
      const refusal = clientId === null ? t("Pick a client first") : refusalFor(file, kind);
      if (clientId === null || refusal) {
        dispatch({
          type: "add",
          task: { ...base, state: "failed", error: refusal ?? "Pick a client first" },
        });
        return null;
      }
      dispatch({ type: "add", task: { ...base, state: "uploading", error: null } });

      const upload = new Upload(file, {
        endpoint: apiUrl(UPLOAD_TUS_PATH).toString(),
        chunkSize: TUS_CHUNK_BYTES,
        retryDelays: RETRY_DELAYS_MS,
        removeFingerprintOnSuccess: true,
        metadata: tusMetadata({
          clientId,
          kind,
          fileName: file.name,
          fileType: fileTypeOf(file),
          campaignId,
        }),
        // The session cookie rides along (the API is another origin in development).
        onBeforeRequest: (request) => {
          (request.getUnderlyingObject() as XMLHttpRequest).withCredentials = true;
        },
        onUploadUrlAvailable: () => {
          const uploadId = upload.url?.split("/").pop();
          if (uploadId) dispatch({ type: "created", key, uploadId });
        },
        onProgress: (sent, total) => dispatch({ type: "progress", key, sent, total }),
        onSuccess: () => {
          running.current.delete(key);
          dispatch({ type: "sent", key });
        },
        onError: (error) => {
          running.current.delete(key);
          dispatch({ type: "failed", key, error: failureMessage(error) });
        },
      });
      running.current.set(key, upload);

      const previous = await upload.findPreviousUploads().catch(() => []);
      if (previous[0]) {
        upload.resumeFromPreviousUpload(previous[0]);
        dispatch({ type: "resumed", key });
      }
      upload.start();
      return key;
    },
    [clientId, campaignId],
  );

  const pause = useCallback((key: string) => {
    void running.current.get(key)?.abort(false);
    dispatch({ type: "paused", key });
  }, []);

  const resume = useCallback((key: string) => {
    running.current.get(key)?.start();
    dispatch({ type: "continued", key });
  }, []);

  const cancel = useCallback((key: string) => {
    const upload = running.current.get(key);
    running.current.delete(key);
    void upload?.abort(true).catch(() => undefined);
    dispatch({ type: "remove", key });
  }, []);

  const dismiss = useCallback((key: string) => dispatch({ type: "remove", key }), []);

  return { tasks, add, pause, resume, cancel, dismiss };
}
