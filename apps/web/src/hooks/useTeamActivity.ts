import { TeamActivityResponse, type TeamActivityQuery } from "@enmo/shared";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { queryKeys } from "./query-keys";

/*
 * What the agents are doing right now, for the map (roadmap item 5): GET /team/activity, read
 * again every TEAM_ACTIVITY_POLL_MS while the map is on screen and the tab is in front. Tasks
 * belong to every campaign, so no thread channel covers them; a short poll keeps a task's start
 * on the map inside the two seconds the acceptance asks for, and costs one indexed read. A view
 * that doesn't need it that fresh (the Team's Current work) asks for a slower poll.
 */

export const TEAM_ACTIVITY_POLL_MS = 1_500;

export function useTeamActivity(
  query: TeamActivityQuery,
  { enabled = true, pollMs = TEAM_ACTIVITY_POLL_MS }: { enabled?: boolean; pollMs?: number } = {},
) {
  return useQuery({
    queryKey: queryKeys.team.activity(query),
    queryFn: ({ signal }) =>
      api("/team/activity", { query: { ...query }, schema: TeamActivityResponse, signal }),
    refetchInterval: pollMs,
    refetchIntervalInBackground: false,
    // The previous read stays on screen while the next lands, so nodes never blink.
    placeholderData: (previous) => previous,
    enabled,
  });
}
