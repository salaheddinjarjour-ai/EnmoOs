import { AgentLiveAttemptListResponse, AgentRunDto, AgentRunListResponse } from "@enmo/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { fromDto, mergeRead, type LiveAttempt } from "@/lib/agent-stream";
import { api, apiPath } from "@/lib/api";
import { queryKeys } from "./query-keys";

/*
 * The activity drawer's reads (DESIGN §G): a campaign's stored attempts, the attempts being
 * written now, and one attempt in full. The live list is kept current by agent.stream frames
 * (lib/realtime.tsx folds them in), so it is only read again after a gap or a reconnect.
 */

export function useAgentRuns(campaignId: string, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.agentActivity.runs(campaignId),
    queryFn: ({ signal }) =>
      api(apiPath("campaigns", campaignId, "agent-runs"), { schema: AgentRunListResponse, signal }),
    select: (data) => data.items,
    enabled,
  });
}

export function useLiveAttempts(
  campaignId: string,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const queryClient = useQueryClient();
  const queryKey = queryKeys.agentActivity.live(campaignId);
  return useQuery({
    queryKey,
    queryFn: async ({ signal }): Promise<LiveAttempt[]> => {
      const read = await api(apiPath("campaigns", campaignId, "agent-streams"), {
        schema: AgentLiveAttemptListResponse,
        signal,
      });
      // Frames folded while this read was in flight must survive it.
      return mergeRead(queryClient.getQueryData<LiveAttempt[]>(queryKey), read.items.map(fromDto));
    },
    staleTime: Infinity,
    enabled,
  });
}

export function useAgentRun(runId: string | null) {
  return useQuery({
    queryKey: queryKeys.agentActivity.run(runId ?? ""),
    queryFn: ({ signal }) =>
      api(apiPath("agent-runs", runId ?? ""), { schema: AgentRunDto, signal }),
    // A stored attempt never changes.
    staleTime: Infinity,
    enabled: runId !== null,
  });
}
