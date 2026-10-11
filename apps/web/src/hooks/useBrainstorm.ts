import {
  BrainstormCommentDto,
  BrainstormCommentListResponse,
  BrainstormItemDto,
  BrainstormListResponse,
  type BrainstormListQuery,
  type CreateBrainstormItemInput,
  type UpdateBrainstormItemRequest,
} from "@enmo/shared";
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { api, apiPath } from "@/lib/api";
import { PHASE2_ROOT } from "./query-keys";

/*
 * The Brainstorm notebook (Phase 2, unit C). Every key sits under the `brainstorm` root, so an
 * `entity.updated` for it (a teammate saved, pinned or commented) refetches the board and any open
 * comments without a reload.
 */

export type BrainstormFilters = Pick<BrainstormListQuery, "clientId" | "kind" | "includeArchived">;

const keys = {
  all: PHASE2_ROOT.brainstorm,
  list: (filters: BrainstormFilters) => [...PHASE2_ROOT.brainstorm, "list", filters] as const,
  comments: (id: string) => [...PHASE2_ROOT.brainstorm, "comments", id] as const,
};

/** The board, pinned first then newest, a page at a time. */
export function useBrainstormItems(filters: BrainstormFilters) {
  return useInfiniteQuery({
    queryKey: keys.list(filters),
    queryFn: ({ pageParam, signal }) =>
      api("/brainstorm", {
        query: { ...filters, cursor: pageParam },
        schema: BrainstormListResponse,
        signal,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    // Switching client or kind keeps the last board on screen instead of flashing skeletons.
    placeholderData: keepPreviousData,
  });
}

export function useCreateBrainstormItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateBrainstormItemInput) =>
      api("/brainstorm", { method: "POST", body, schema: BrainstormItemDto }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.all }),
  });
}

export function useUpdateBrainstormItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      clientId,
      ...body
    }: UpdateBrainstormItemRequest & { id: string; clientId: string }) =>
      api(apiPath("brainstorm", id), {
        method: "PATCH",
        query: { clientId },
        body,
        schema: BrainstormItemDto,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.all }),
  });
}

export function useBrainstormComments(id: string, clientId: string, { enabled = true } = {}) {
  return useQuery({
    queryKey: keys.comments(id),
    queryFn: ({ signal }) =>
      api(apiPath("brainstorm", id, "comments"), {
        query: { clientId },
        schema: BrainstormCommentListResponse,
        signal,
      }),
    select: (data) => data.items,
    enabled,
  });
}

export function useAddBrainstormComment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, clientId, text }: { id: string; clientId: string; text: string }) =>
      api(apiPath("brainstorm", id, "comments"), {
        method: "POST",
        query: { clientId },
        body: { text },
        schema: BrainstormCommentDto,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.all }),
  });
}
