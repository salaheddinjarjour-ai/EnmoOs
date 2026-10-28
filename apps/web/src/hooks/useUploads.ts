import {
  TranscriptDto,
  UploadDto,
  UploadListResponse,
  type TranscribeUploadBody,
  type UploadListQuery,
} from "@enmo/shared";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { isTranscribing } from "@/components/uploads/upload-model";
import { api, apiPath } from "@/lib/api";
import { PHASE2_ROOT, queryKeys } from "./query-keys";

/*
 * Uploads, voice notes and transcripts (Phase 2, unit B). The files themselves go over tus
 * (components/uploads/useUploader.ts); these hooks read and change the rows. `entity.updated` for
 * upload refetches everything under the root, so a row turns READY and its transcript appears
 * without a reload; while one is still on its way a screen also asks every few seconds, in case
 * the realtime connection missed the event.
 */

export type UploadFilters = Partial<Omit<UploadListQuery, "limit">> & { limit?: number };

const keys = {
  all: PHASE2_ROOT.upload,
  list: (filters: UploadFilters) => [...PHASE2_ROOT.upload, "list", filters] as const,
  detail: (id: string) => [...PHASE2_ROOT.upload, "detail", id] as const,
  transcript: (id: string) => [...PHASE2_ROOT.upload, "transcript", id] as const,
};

const POLL_MS = 4000;

export function useUploads(filters: UploadFilters, { enabled = true } = {}) {
  return useQuery({
    queryKey: keys.list(filters),
    queryFn: ({ signal }) =>
      api("/uploads", { query: { ...filters }, schema: UploadListResponse, signal }),
    select: (data) => data.items,
    enabled,
    refetchInterval: (query) =>
      query.state.data?.items.some((item) => isTranscribing(item)) ? POLL_MS : false,
  });
}

export function useUpload(id: string | null, clientId?: string) {
  return useQuery({
    queryKey: keys.detail(id ?? ""),
    queryFn: ({ signal }) =>
      api(apiPath("uploads", id ?? ""), { query: { clientId }, schema: UploadDto, signal }),
    enabled: id !== null,
    refetchInterval: (query) =>
      query.state.data && !isTranscribing(query.state.data) && query.state.data.status !== "FAILED"
        ? false
        : POLL_MS,
  });
}

/** The full transcript; asked for only when a screen is about to show it. */
export function useTranscript(id: string | null, { enabled = true } = {}) {
  return useQuery({
    queryKey: keys.transcript(id ?? ""),
    queryFn: ({ signal }) =>
      api(apiPath("uploads", id ?? "", "transcript"), { schema: TranscriptDto, signal }),
    enabled: enabled && id !== null,
  });
}

export function useUpdateUploadNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, note }: { id: string; note: string }) =>
      api(apiPath("uploads", id), { method: "PATCH", body: { note }, schema: UploadDto }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.all }),
  });
}

/**
 * A file joined or left the shelf: its lists, and the client list, whose counts the Lab's client
 * column shows. The client list refetches in the background, as useClients' storeClient does.
 */
export function uploadsChanged(queryClient: QueryClient): Promise<void> {
  void queryClient.invalidateQueries({ queryKey: queryKeys.clients.lists() });
  return queryClient.invalidateQueries({ queryKey: keys.all });
}

export function useArchiveUpload() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api(apiPath("uploads", id, "archive"), { method: "POST", schema: UploadDto }),
    onSuccess: () => uploadsChanged(queryClient),
  });
}

/** "Transcribe again", optionally in a given language ("ar"). */
export function useTranscribeAgain() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, language }: { id: string } & Partial<TranscribeUploadBody>) =>
      api(apiPath("uploads", id, "transcribe"), {
        method: "POST",
        body: { language: language ?? null },
        schema: UploadDto,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.all }),
  });
}
