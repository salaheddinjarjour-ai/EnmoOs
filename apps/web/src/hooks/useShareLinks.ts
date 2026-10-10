import {
  CreateShareLinkResponse,
  ShareLinkDto,
  ShareLinkListResponse,
  type CreateShareLinkInput,
  type ShareLinkListQuery,
} from "@enmo/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiPath } from "@/lib/api";
import { PHASE2_ROOT } from "./query-keys";

/*
 * Share links, the team's side (Phase 2, Step A): the links made for one target (a campaign's
 * review, a report, a contract), making one (its token comes back this once) and revoking one.
 * `entity.updated` for shareLink refetches every list.
 */

const keys = {
  all: PHASE2_ROOT.shareLink,
  list: (query: ShareLinkListQuery) => [...PHASE2_ROOT.shareLink, "list", query] as const,
};

export function useShareLinks(query: ShareLinkListQuery, { enabled = true } = {}) {
  return useQuery({
    queryKey: keys.list(query),
    queryFn: ({ signal }) =>
      api("/share-links", { query: { ...query }, schema: ShareLinkListResponse, signal }),
    select: (data) => data.items,
    enabled,
  });
}

export function useCreateShareLink() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateShareLinkInput) =>
      api("/share-links", { method: "POST", body, schema: CreateShareLinkResponse }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.all }),
  });
}

export function useRevokeShareLink() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (linkId: string) =>
      api(apiPath("share-links", linkId, "revoke"), { method: "POST", schema: ShareLinkDto }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.all }),
  });
}
