import { LogoSetDto, LogoSetListResponse, type CreateLogoSetRequest } from "@enmo/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { queryKeys } from "./query-keys";

/* Logo ideas (GET and POST /logos). The list asks again while anything is still being made. */

const MAKING_POLL_MS = 3_000;

export function useLogoSets() {
  return useQuery({
    queryKey: queryKeys.logos,
    queryFn: ({ signal }) => api("/logos", { schema: LogoSetListResponse, signal }),
    select: (data) => data.items,
    refetchInterval: (query) =>
      query.state.data?.items.some((set) => set.making) ? MAKING_POLL_MS : false,
  });
}

export function useMakeLogos() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateLogoSetRequest) =>
      api("/logos", { method: "POST", body, schema: LogoSetDto }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.logos }),
  });
}
