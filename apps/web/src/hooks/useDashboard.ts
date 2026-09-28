import {
  AlertListResponse,
  AnalyzeClientResponse,
  GrowthDto,
  LearningListResponse,
  PipelineDto,
  type AnalyzeClientBody,
  type DashboardQuery,
} from "@enmo/shared";
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { api, apiPath } from "@/lib/api";
import { queryKeys } from "./query-keys";

/*
 * The Command Center's reads (DESIGN §E "dashboard", §F "Growth dashboard v1"), one query per
 * client filter (no clientId = every active client). Realtime events invalidate each read's root
 * (lib/realtime-events): post.updated the board and the growth tiles, alert the alerts,
 * learning.created the learnings feed and the score series.
 */

/** Only the client filter travels: an undefined clientId must not become "?clientId=". */
function filterOf(query: DashboardQuery): DashboardQuery {
  return query.clientId ? { clientId: query.clientId } : {};
}

/** GET /dashboard/pipeline: the seven kanban columns with their newest cards. */
export function usePipeline(query: DashboardQuery = {}) {
  const filter = filterOf(query);
  return useQuery({
    queryKey: queryKeys.dashboard.pipeline(filter),
    queryFn: ({ signal }) =>
      api("/dashboard/pipeline", { query: { ...filter }, schema: PipelineDto, signal }),
  });
}

/** GET /dashboard/alerts: what needs a person now, newest first. */
export function useDashboardAlerts(query: DashboardQuery = {}) {
  const filter = filterOf(query);
  return useQuery({
    queryKey: queryKeys.dashboard.alerts(filter),
    queryFn: ({ signal }) =>
      api("/dashboard/alerts", { query: { ...filter }, schema: AlertListResponse, signal }),
    select: (data) => data.items,
  });
}

/** GET /dashboard/learnings: the LearningLog feed, newest first, a page at a time. */
export function useLearnings(query: DashboardQuery = {}) {
  const filter = filterOf(query);
  return useInfiniteQuery({
    queryKey: queryKeys.dashboard.learnings(filter),
    queryFn: ({ pageParam, signal }) =>
      api("/dashboard/learnings", {
        query: { ...filter, cursor: pageParam },
        schema: LearningListResponse,
        signal,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    // A refetch (a new weekly report) keeps the feed on screen instead of flashing skeletons.
    placeholderData: keepPreviousData,
  });
}

/** GET /dashboard/growth: the North Star tiles and the weekly score series. */
export function useGrowth(query: DashboardQuery = {}) {
  const filter = filterOf(query);
  return useQuery({
    queryKey: queryKeys.dashboard.growth(filter),
    queryFn: ({ signal }) =>
      api("/dashboard/growth", { query: { ...filter }, schema: GrowthDto, signal }),
  });
}

/**
 * POST /clients/:id/analyze (analyst.run, MANAGER+): the weekly Analyst now, for the week it
 * would read on Monday. The report either lands at once (analyzed), had nothing to read yet
 * (skipped, with the reason) or went to the agents queue (queued; learning.created follows).
 */
export function useAnalyzeClient(clientId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: AnalyzeClientBody = {}) =>
      api(apiPath("clients", clientId, "analyze"), {
        method: "POST",
        body,
        schema: AnalyzeClientResponse,
      }),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.learningLists() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.growths() }),
        // A week answered at once as having too little to read resolves its failed analysis.
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.alertLists() }),
      ]),
  });
}
