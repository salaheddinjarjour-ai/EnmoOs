import {
  PublicReportResponse,
  ReportDto,
  ReportListResponse,
  ResultsResponse,
  type CreateReportRequest,
  type ReportListQuery,
  type ResultsQuery,
  type UpdateReportRequest,
} from "@enmo/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiPath, ApiError } from "@/lib/api";
import { PHASE2_ROOT } from "./query-keys";

/*
 * Results, monitor alerts and client reports (Phase 2, unit E). Results and the reports list share
 * the `reports` root, so an `entity.updated` for a report (a build finished, a teammate edited)
 * refetches both. The client's page has no session and no realtime: it refetches when the client
 * comes back to the tab.
 */

const keys = {
  all: PHASE2_ROOT.report,
  results: (query: ResultsQuery) => [...PHASE2_ROOT.report, "results", query] as const,
  list: (query: ReportListQuery) => [...PHASE2_ROOT.report, "list", query] as const,
  // Not under PHASE2_ROOT: the public page is not the team's data.
  publicPage: (token: string) => ["public-report", token] as const,
};

/** One client's results for a range of its days (the last 30 when `from` and `to` are left out). */
export function useResults(query: ResultsQuery | null) {
  return useQuery({
    queryKey: keys.results(query ?? { clientId: "" }),
    queryFn: ({ signal }) =>
      api("/results", { query: query ?? undefined, schema: ResultsResponse, signal }),
    enabled: query !== null,
    placeholderData: keepPreviousData,
  });
}

export function useReports(query: ReportListQuery, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: keys.list(query),
    queryFn: ({ signal }) => api("/reports", { query, schema: ReportListResponse, signal }),
    select: (data) => data.items,
    enabled,
  });
}

export function useRequestReport() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateReportRequest) =>
      api("/reports", { method: "POST", body, schema: ReportDto }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.all }),
  });
}

export function useUpdateReport() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: UpdateReportRequest & { id: string }) =>
      api(apiPath("reports", id), { method: "PATCH", body, schema: ReportDto }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.all }),
  });
}

export function usePublicReport(token: string) {
  return useQuery({
    queryKey: keys.publicPage(token),
    queryFn: ({ signal }) =>
      api(apiPath("public", "report", token), {
        schema: PublicReportResponse,
        signal,
        allowUnauthenticated: true,
      }),
    // An invalid link stays invalid; anything else may be a bad moment.
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
    refetchOnWindowFocus: true,
  });
}
