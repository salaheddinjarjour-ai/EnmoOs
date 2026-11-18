import {
  HealthListResponse,
  QueueReportDto,
  SystemEventListResponse,
  SystemOverviewDto,
  type HealthAcknowledgeBody,
  type HealthUnacknowledgeBody,
} from "@enmo/shared";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { hasNoSuchRoute } from "@/components/health/health-model";
import { api } from "@/lib/api";
import { queryKeys } from "./query-keys";

/*
 * The health list and how the server itself is doing (Fixer phase 0, no AI): GET /system/health
 * for everyone, setting an item aside for those who may resolve a stopped step (Manager, Admin),
 * GET /system/overview for those who may see how the server is set up, and the queues and the
 * server's own events for an admin. None of it has a capability of its own; the callers ask with
 * the existing ones (tasks.resolveEscalation, integrations.read, audit.read).
 *
 * A web app can be newer than its API. One from before these routes answers 404: Developer's
 * Health tab then says it couldn't read, with Try again, and a campaign's page shows its stopped
 * steps as it always did, with nothing added.
 */

/**
 * How often Developer's Health tab reads the list again while it is open and in front. Part of
 * the list (a post nothing is working on, a setting, the server's own faults) raises no alert, so
 * no live event says it changed.
 */
export const HEALTH_POLL_MS = 60_000;

/** How many of the server's events Developer lists. */
export const SYSTEM_EVENTS_SHOWN = 50;

/** GET /system/health: everything the viewer's role may see, open items first. */
export function useHealth() {
  return useQuery({
    queryKey: queryKeys.system.health(),
    queryFn: ({ signal }) => api("/system/health", { schema: HealthListResponse, signal }),
    select: (data) => data.items,
    // A read that never worked (an older API, an outage) waits for "Try again" instead of asking
    // every minute; one that fails after it worked keeps trying, since the list stays on screen.
    refetchInterval: (query) =>
      query.state.status === "error" && query.state.data === undefined ? false : HEALTH_POLL_MS,
    refetchIntervalInBackground: false,
  });
}

/**
 * GET /system/health?campaignId: what the health list says about one campaign's stopped steps.
 * One read per campaign page, made only while a step is stopped; it is read again with the
 * campaign's tasks (see queryKeys.campaigns.health). The cards only ever add what a read brought
 * back: a read that fails leaves them as they were, and the page says nothing about it.
 *
 * An API from before the health list answers 404. That is taken as "this API has no health
 * list": the page stops asking, where it would otherwise ask again at every task event, until it
 * is loaded again.
 */
export function useCampaignHealth(
  campaignId: string,
  { enabled = true }: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: queryKeys.campaigns.health(campaignId),
    queryFn: ({ signal }) =>
      api("/system/health", { query: { campaignId }, schema: HealthListResponse, signal }),
    select: (data) => data.items,
    enabled: (query) => enabled && !hasNoSuchRoute(query.state.error),
  });
}

/**
 * Puts the list the API answered a change with on screen. A read still in flight (the minute's
 * poll) was asked before the change, and its answer would put the old list back: it is cancelled
 * first.
 */
export async function showAnswer(
  queryClient: QueryClient,
  list: HealthListResponse,
): Promise<void> {
  const queryKey = queryKeys.system.health();
  await queryClient.cancelQueries({ queryKey, exact: true });
  queryClient.setQueryData(queryKey, list);
}

/**
 * POST /system/health/acknowledge: sets an item aside in the state the person saw it in. The API
 * answers the list as it stands now. A refusal (409: it failed anew since the list was read; 404:
 * it is no longer open) means the list on screen is out of date, so it is read again.
 */
export function useAcknowledgeHealth() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: HealthAcknowledgeBody) =>
      api("/system/health/acknowledge", { method: "POST", body, schema: HealthListResponse }),
    onSuccess: (list) => showAnswer(queryClient, list),
    onError: () => queryClient.invalidateQueries({ queryKey: queryKeys.system.healths() }),
  });
}

/** POST /system/health/unacknowledge: brings a set-aside item back. */
export function useUnacknowledgeHealth() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: HealthUnacknowledgeBody) =>
      api("/system/health/unacknowledge", { method: "POST", body, schema: HealthListResponse }),
    onSuccess: (list) => showAnswer(queryClient, list),
    onError: () => queryClient.invalidateQueries({ queryKey: queryKeys.system.healths() }),
  });
}

/** GET /system/overview: the build, when the server started, and every setting. */
export function useSystemOverview() {
  return useQuery({
    queryKey: queryKeys.system.overview,
    queryFn: ({ signal }) => api("/system/overview", { schema: SystemOverviewDto, signal }),
    // Settings change only with a restart.
    staleTime: 5 * 60_000,
  });
}

/** GET /system/queues (Admin): the work queues and the timed jobs. */
export function useSystemQueues({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.system.queues,
    queryFn: ({ signal }) => api("/system/queues", { schema: QueueReportDto, signal }),
    enabled,
  });
}

/** GET /system/events (Admin): starts, server errors and failed jobs, newest first. */
export function useSystemEvents({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.system.events(SYSTEM_EVENTS_SHOWN),
    queryFn: ({ signal }) =>
      api("/system/events", {
        query: { limit: SYSTEM_EVENTS_SHOWN },
        schema: SystemEventListResponse,
        signal,
      }),
    select: (data) => data.items,
    enabled,
  });
}
