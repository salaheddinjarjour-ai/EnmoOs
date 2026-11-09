import {
  ApproveScheduleResponse,
  ScheduleProposalDto,
  SchedulePlanResponse,
  type ApproveScheduleBody,
  type ChangeScheduleBody,
  type SchedulePlanQuery,
} from "@enmo/shared";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { api, apiPath } from "@/lib/api";
import { PHASE2_ROOT, queryKeys } from "./query-keys";

/*
 * The publishing plan (full experience plan, milestone 7): the times the Publisher suggested for
 * one client's approved posts (or one campaign's), what is already approved, and what stands
 * between the plan and real posts. Approving a time schedules the post, and changing one makes a
 * new version of it, so both refresh the calendar and the posts as well as the plan. Realtime
 * `entity.updated` (scheduleProposal) refreshes the same reads.
 */

export const schedulePlanKeys = {
  all: PHASE2_ROOT.scheduleProposal,
  plan: (query: SchedulePlanQuery) => [...PHASE2_ROOT.scheduleProposal, "plan", query] as const,
};

/** GET /schedule-proposals?clientId&campaignId; null asks for nothing (no client yet). */
export function useSchedulePlan(query: SchedulePlanQuery | null) {
  return useQuery({
    queryKey: schedulePlanKeys.plan(query ?? { clientId: "" }),
    queryFn: ({ signal }) =>
      api("/schedule-proposals", {
        query: query ?? undefined,
        schema: SchedulePlanResponse,
        signal,
      }),
    enabled: query !== null,
  });
}

function refreshAfterDecision(queryClient: QueryClient) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: schedulePlanKeys.all }),
    queryClient.invalidateQueries({ queryKey: queryKeys.calendar.all }),
    queryClient.invalidateQueries({ queryKey: queryKeys.posts.all }),
    queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all }),
  ]);
}

/**
 * POST /schedule-proposals/approve {ids}: each suggestion stands or falls alone. The answer says,
 * per id, whether it was approved now, was already approved, or was refused (with the server's
 * sentence): the page shows each one's outcome, never one verdict for the lot.
 */
export function useApproveSchedule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: readonly string[]) =>
      api("/schedule-proposals/approve", {
        method: "POST",
        body: { ids: [...ids] } satisfies ApproveScheduleBody,
        schema: ApproveScheduleResponse,
      }),
    onSettled: () => refreshAfterDecision(queryClient),
  });
}

export interface ChangeScheduleVariables extends ChangeScheduleBody {
  id: string;
}

/**
 * POST /schedule-proposals/:id/change: another time, in the client's zone, as a new version. The
 * screen holding the list owns it, not the form: a row can leave the list while its save is on the
 * way (someone else's change, read live), and the answer still has to reach the screen.
 */
export function useChangeSchedule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: ChangeScheduleVariables) =>
      api(apiPath("schedule-proposals", id, "change"), {
        method: "POST",
        body: body satisfies ChangeScheduleBody,
        schema: ScheduleProposalDto,
      }),
    onSettled: () => refreshAfterDecision(queryClient),
  });
}

export type ChangeScheduleMutation = ReturnType<typeof useChangeSchedule>;
