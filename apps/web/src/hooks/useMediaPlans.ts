import {
  MediaPlanDto,
  MediaPlanListResponse,
  type CreateMediaPlanRequest,
  type MediaPlanListQuery,
  type ReviseMediaPlanRequest,
} from "@enmo/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiPath } from "@/lib/api";
import { PHASE2_ROOT } from "./query-keys";

/*
 * The Media Buyer's advisory media plans (Phase 2, unit H). `entity.updated` for mediaPlan
 * refetches every list when a plan is drafted, approved or replaced, wherever that happened.
 */

const keys = {
  all: PHASE2_ROOT.mediaPlan,
  list: (query: Partial<MediaPlanListQuery>) => [...PHASE2_ROOT.mediaPlan, "list", query] as const,
};

export function useMediaPlans(
  query: Partial<MediaPlanListQuery>,
  { enabled = true }: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: keys.list(query),
    queryFn: ({ signal }) => api("/media-plans", { query, schema: MediaPlanListResponse, signal }),
    select: (data) => data.items,
    enabled,
  });
}

export function useRequestMediaPlan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateMediaPlanRequest) =>
      api("/media-plans", { method: "POST", body, schema: MediaPlanDto }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.all }),
  });
}

export function useApproveMediaPlan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api(apiPath("media-plans", id, "approve"), { method: "POST", schema: MediaPlanDto }),
    // A plan that was just replaced shows its new state either way.
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.all }),
  });
}

export function useReviseMediaPlan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: ReviseMediaPlanRequest & { id: string }) =>
      api(apiPath("media-plans", id, "revise"), { method: "POST", body, schema: MediaPlanDto }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.all }),
  });
}
