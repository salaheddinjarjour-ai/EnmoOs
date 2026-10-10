import {
  ClientReviewDto,
  ClientReviewListResponse,
  PublicReviewResponse,
  SubmitClientReviewResponse,
  type ClientReviewListQuery,
  type HandleClientReviewInput,
  type SubmitClientReviewInput,
} from "@enmo/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiPath, ApiError } from "@/lib/api";
import { PHASE2_ROOT, queryKeys } from "./query-keys";

/*
 * Approval by link (Phase 2, unit A). The team's side: what clients answered, and dealing with a
 * change request; `entity.updated` for clientReview refetches every list. The client's side: the
 * public page's one query and the answers sent from it. That page has no session and no realtime,
 * so it refetches when the client comes back to the tab.
 */

const keys = {
  all: PHASE2_ROOT.clientReview,
  list: (query: ClientReviewListQuery) => [...PHASE2_ROOT.clientReview, "list", query] as const,
  // Not under PHASE2_ROOT: the public page is not the team's data.
  publicPage: (token: string) => ["public-review", token] as const,
};

export function useClientReviews(
  query: Partial<ClientReviewListQuery>,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const filters = { unhandled: false, ...query };
  return useQuery({
    queryKey: keys.list(filters),
    queryFn: ({ signal }) =>
      api("/client-reviews", { query: filters, schema: ClientReviewListResponse, signal }),
    select: (data) => data.items,
    enabled,
  });
}

export function useHandleClientReview() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: HandleClientReviewInput & { id: string }) =>
      api(apiPath("client-reviews", id, "handle"), {
        method: "POST",
        body,
        schema: ClientReviewDto,
      }),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: keys.all }),
        // Sending it on as Request changes moves the post and its approval round.
        queryClient.invalidateQueries({ queryKey: queryKeys.approvals.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.posts.all }),
      ]),
  });
}

export function usePublicReview(token: string) {
  return useQuery({
    queryKey: keys.publicPage(token),
    queryFn: ({ signal }) =>
      api(apiPath("public", "review", token), {
        schema: PublicReviewResponse,
        signal,
        allowUnauthenticated: true,
      }),
    // An invalid link stays invalid; anything else may be a bad moment.
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
    refetchOnWindowFocus: true,
  });
}

export function useSubmitPublicReview(token: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ postId, ...body }: SubmitClientReviewInput & { postId: string }) =>
      api(apiPath("public", "review", token, "posts", postId), {
        method: "POST",
        body,
        schema: SubmitClientReviewResponse,
        allowUnauthenticated: true,
      }),
    onSuccess: (post) =>
      queryClient.setQueryData(keys.publicPage(token), (page: PublicReviewResponse | undefined) =>
        page
          ? { ...page, posts: page.posts.map((entry) => (entry.id === post.id ? post : entry)) }
          : page,
      ),
    // A post that changed under the page (409) or left it: show what is there now.
    onError: () => queryClient.invalidateQueries({ queryKey: keys.publicPage(token) }),
  });
}
