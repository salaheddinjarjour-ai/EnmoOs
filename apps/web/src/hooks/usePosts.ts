import { t } from "@/i18n";
import {
  PostDto,
  PostListResponse,
  type PostListQuery,
  type RestoreCutRequest,
  type SaveCutRequest,
  type UpdatePostCopyRequest,
} from "@enmo/shared";
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { useToast } from "@/components/ui/Toast";
import { api, apiPath } from "../lib/api";
import { queryKeys } from "./query-keys";

/*
 * Posts (DESIGN §E "posts"). Each PostDto carries its board placement and the viewer's say on its
 * open approval round, so cards in chat, the queue and the kanban read from these queries.
 */

export function usePosts(
  filters: PostListQuery = {},
  { enabled = true }: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: queryKeys.posts.list(filters),
    queryFn: ({ signal }) =>
      api("/posts", { query: { ...filters }, schema: PostListResponse, signal }),
    select: (data) => data.items,
    enabled,
  });
}

export function usePost(postId: string, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.posts.detail(postId),
    queryFn: ({ signal }) => api(apiPath("posts", postId), { schema: PostDto, signal }),
    enabled,
  });
}

/**
 * Several posts by id (the Vault names the platform of each frame from its post's variants), as a
 * map of the ones loaded so far; each shares usePost's cache entry.
 */
export function usePostsById(postIds: readonly string[]): ReadonlyMap<string, PostDto> {
  return useQueries({
    queries: [...new Set(postIds)].map((postId) => ({
      queryKey: queryKeys.posts.detail(postId),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        api(apiPath("posts", postId), { schema: PostDto, signal }),
      staleTime: 30_000,
    })),
    combine: (results) =>
      new Map(
        results.flatMap((result) => (result.data ? [[result.data.id, result.data] as const] : [])),
      ),
  });
}

/** Replaces the post in every cached list and its detail entry. */
export function storePost(queryClient: QueryClient, post: PostDto): void {
  queryClient.setQueryData(queryKeys.posts.detail(post.id), post);
  queryClient.setQueriesData<PostListResponse>({ queryKey: queryKeys.posts.lists() }, (current) =>
    current ? { items: current.items.map((item) => (item.id === post.id ? post : item)) } : current,
  );
}

/** What the toast says once an edit is saved, given the round the post had before it. */
export function copySavedNotice(
  post: Pick<PostDto, "ref" | "currentApproval">,
  previousRound: number | null,
): { title: string; detail: string } {
  const round = post.currentApproval?.round ?? null;
  const reopened = round !== null && round !== previousRound;
  return {
    title: t("{ref} copy saved", { ref: post.ref }),
    detail: reopened
      ? t("Approval round {round} is open for it; the earlier round is closed.", { round })
      : t("The edit is on the post."),
  };
}

/**
 * PATCH /posts/:id/copy. A 422 carries BannedWordsErrorDetails; an edit of a post in (or past)
 * approval opens a new round, so approvals refresh too. The "saved" toast is raised here, not by
 * the editor: an editor opened from an approval tile can be unmounted by the very refresh its
 * save causes (the round it was keyed by is gone), and a toast tied to it would go with it.
 * `previousRound` is the round the post had when the editor opened.
 */
/** What the Studio's save changed, so the lists, approvals and takes read the new cut. */
function afterCutSaved(queryClient: QueryClient, post: PostDto): Promise<unknown> {
  storePost(queryClient, post);
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.posts.lists() }),
    queryClient.invalidateQueries({ queryKey: queryKeys.approvals.all }),
    queryClient.invalidateQueries({ queryKey: queryKeys.assets.all }),
  ]);
}

/**
 * PUT /posts/:id/cut: the Studio's editor saving the words, a reel's design and a photo post's
 * frames at once, with no agent call. A 422 carries CopyRuleErrorDetails (`issues` by path), which
 * the editor shows on the fields; the post comes back waiting on its re-render.
 */
export function useSaveCut(postId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveCutRequest) =>
      api(apiPath("posts", postId, "cut"), { method: "PUT", body, schema: PostDto }),
    onSuccess: (post) => afterCutSaved(queryClient, post),
  });
}

/** POST /posts/:id/cut/restore: an earlier version saved again. */
export function useRestoreCut(postId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: RestoreCutRequest) =>
      api(apiPath("posts", postId, "cut", "restore"), { method: "POST", body, schema: PostDto }),
    onSuccess: (post) => afterCutSaved(queryClient, post),
  });
}

export function useUpdatePostCopy(postId: string, previousRound: number | null = null) {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (body: UpdatePostCopyRequest) =>
      api(apiPath("posts", postId, "copy"), { method: "PATCH", body, schema: PostDto }),
    onSuccess: (post) => {
      const notice = copySavedNotice(post, previousRound);
      toast.success(notice.title, notice.detail);
      storePost(queryClient, post);
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.posts.lists() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.approvals.all }),
      ]);
    },
  });
}
