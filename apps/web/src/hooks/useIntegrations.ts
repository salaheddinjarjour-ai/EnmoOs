import {
  ClientConnections,
  IntegrationsResponse,
  type UpdateClientConnectionsRequest,
} from "@enmo/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiPath } from "@/lib/api";

/*
 * The Integrations hub (Phase 2, unit J): GET /integrations for the workspace screen, and a
 * client's own ids at reserved services. Keys are inline because the shared registry is not ours
 * to extend; the connections key sits under the client's detail key so a client refetch covers it.
 */

const INTEGRATIONS_KEY = ["integrations"] as const;
const connectionsKey = (clientId: string) =>
  ["clients", "detail", clientId, "connections"] as const;

export function useIntegrations(enabled = true) {
  return useQuery({
    queryKey: INTEGRATIONS_KEY,
    queryFn: ({ signal }) => api("/integrations", { schema: IntegrationsResponse, signal }),
    enabled,
    // Settings change with a deploy, not while someone watches.
    staleTime: 30_000,
  });
}

export function useClientConnections(clientId: string) {
  return useQuery({
    queryKey: connectionsKey(clientId),
    queryFn: ({ signal }) =>
      api(apiPath("clients", clientId, "connections"), { schema: ClientConnections, signal }),
  });
}

export function useSaveClientConnections(clientId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateClientConnectionsRequest) =>
      api(apiPath("clients", clientId, "connections"), {
        method: "PUT",
        body,
        schema: ClientConnections,
      }),
    onSuccess: async (connections) => {
      queryClient.setQueryData(connectionsKey(clientId), connections);
      // The hub counts how many clients have filled each id.
      await queryClient.invalidateQueries({ queryKey: INTEGRATIONS_KEY });
    },
  });
}
