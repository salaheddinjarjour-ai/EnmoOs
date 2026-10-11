import {
  ClipCandidateDto,
  ClipListResponse,
  ClipPostResponse,
  type ClipUploadBody,
  type CreateClipPostBody,
  type EditClipBody,
} from "@enmo/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isClipListBusy } from "@/components/clips/clip-model";
import { api, apiPath } from "@/lib/api";
import { PHASE2_ROOT, queryKeys } from "./query-keys";

/*
 * Clips cut from footage (Phase 2, unit G). `entity.updated` for clip refetches everything under
 * the root, so proposals and renders appear without a reload; while a search or a render is under
 * way the panel also asks every few seconds, in case the realtime connection missed the event.
 */

const keys = {
  all: PHASE2_ROOT.clip,
  list: (uploadId: string, includeDismissed: boolean) =>
    [...PHASE2_ROOT.clip, "list", uploadId, includeDismissed] as const,
};

const POLL_MS = 3000;

export function useClips(
  uploadId: string,
  clientId: string,
  { includeDismissed = false, enabled = true } = {},
) {
  return useQuery({
    queryKey: keys.list(uploadId, includeDismissed),
    queryFn: ({ signal }) =>
      api("/clips", {
        query: { uploadId, clientId, includeDismissed },
        schema: ClipListResponse,
        signal,
      }),
    enabled,
    refetchInterval: (query) => (isClipListBusy(query.state.data) ? POLL_MS : false),
  });
}

function useRefetchingMutation<V, T>(run: (variables: V) => Promise<T>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.all }),
  });
}

/** "Find clips": queues the search; the list's `pick` says how it goes. */
export function useFindClips() {
  return useRefetchingMutation((body: ClipUploadBody) =>
    api("/clips/find", { method: "POST", body, schema: ClipListResponse }),
  );
}

/** "Render": queues every kept clip of the upload. */
export function useRenderClips() {
  return useRefetchingMutation((body: ClipUploadBody) =>
    api("/clips/render", { method: "POST", body, schema: ClipListResponse }),
  );
}

export function useEditClip() {
  return useRefetchingMutation(
    ({ id, clientId, ...body }: { id: string; clientId: string } & EditClipBody) =>
      api(apiPath("clips", id), {
        method: "PATCH",
        query: { clientId },
        body,
        schema: ClipCandidateDto,
      }),
  );
}

/**
 * Make a finished clip a post (POST /clips/:id/post). The new post waits in Approvals, so the
 * posts and approvals lists refresh along with the clips.
 */
export function useMakeClipPost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      clientId,
      ...body
    }: { id: string; clientId: string } & CreateClipPostBody) =>
      api(apiPath("clips", id, "post"), {
        method: "POST",
        query: { clientId },
        body,
        schema: ClipPostResponse,
      }),
    onSuccess: () => {
      // Not awaited, as a decision's are: the other screens catch up in the background. The clips
      // are, so the card already shows its post when the dialog closes.
      void queryClient.invalidateQueries({ queryKey: queryKeys.posts.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.approvals.all });
      return queryClient.invalidateQueries({ queryKey: keys.all });
    },
  });
}

/** Keep, drop or bring back a clip. */
export function useMoveClip() {
  return useRefetchingMutation(
    ({
      id,
      clientId,
      move,
    }: {
      id: string;
      clientId: string;
      move: "select" | "dismiss" | "restore";
    }) =>
      api(apiPath("clips", id, move), {
        method: "POST",
        query: { clientId },
        schema: ClipCandidateDto,
      }),
  );
}
