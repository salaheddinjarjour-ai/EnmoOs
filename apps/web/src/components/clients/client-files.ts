import { t, tMessage, apart } from "@/i18n";
import { UPLOAD_TUS_PATH } from "@enmo/shared";
import { Upload } from "tus-js-client";
import {
  TUS_CHUNK_BYTES,
  fileTypeOf,
  kindForFile,
  refusalFor,
  tusMetadata,
} from "@/components/uploads/upload-model";
import { apiUrl } from "@/lib/api";

/*
 * The files a person hands over with a new client (roadmap item 2): sent to the client's shelf
 * over tus, one after another, the way the Footage shelf sends them. Each file that lands queues
 * the onboarding run; the result says which files could not be sent and why.
 */

export interface ClientFileResult {
  name: string;
  uploadId: string | null;
  error: string | null;
}

const RETRY_DELAYS_MS = [0, 1000, 3000];

function failureMessage(error: unknown): string {
  const response = (error as { originalResponse?: { getBody(): string } | null }).originalResponse;
  const body = response?.getBody().trim();
  return body && body.length < 300 ? tMessage(body) : t("The upload stopped.");
}

function send(clientId: string, file: File): Promise<ClientFileResult> {
  const kind = kindForFile(file);
  if (kind === null) {
    return Promise.resolve({
      name: file.name,
      uploadId: null,
      error: t("Not a file type the shelf takes."),
    });
  }
  const refusal = refusalFor(file, kind);
  if (refusal) return Promise.resolve({ name: file.name, uploadId: null, error: refusal });
  return new Promise((resolve) => {
    const upload = new Upload(file, {
      endpoint: apiUrl(UPLOAD_TUS_PATH).toString(),
      chunkSize: TUS_CHUNK_BYTES,
      retryDelays: RETRY_DELAYS_MS,
      removeFingerprintOnSuccess: true,
      metadata: tusMetadata({ clientId, kind, fileName: file.name, fileType: fileTypeOf(file) }),
      onBeforeRequest: (request) => {
        (request.getUnderlyingObject() as XMLHttpRequest).withCredentials = true;
      },
      onSuccess: () =>
        resolve({ name: file.name, uploadId: upload.url?.split("/").pop() ?? null, error: null }),
      onError: (error) =>
        resolve({ name: file.name, uploadId: null, error: failureMessage(error) }),
    });
    upload.start();
  });
}

/** Sends the files for a client one after another; `onProgress` counts the ones done. */
export async function uploadClientFiles(
  clientId: string,
  files: readonly File[],
  onProgress?: (done: number, total: number) => void,
): Promise<ClientFileResult[]> {
  const results: ClientFileResult[] = [];
  for (const file of files) {
    results.push(await send(clientId, file));
    onProgress?.(results.length, files.length);
  }
  return results;
}

/** One line about what did not arrive, or null when everything did. */
export function uploadFailuresLine(results: readonly ClientFileResult[]): string | null {
  const failed = results.filter((result) => result.error !== null);
  if (failed.length === 0) return null;
  return failed
    .map((result) => `${result.name}: ${result.error}`)
    .map(apart)
    .join(" · ");
}

/** The file types the picker offers: everything the shelf and the onboarding readers take. */
export const CLIENT_FILE_ACCEPT =
  "application/pdf,.pdf,.docx,.pptx,.xlsx,.csv,.txt,.md,image/*,video/*,audio/*";
