import { ClientDto, SessionResponse, type SetupWebsiteRequest } from "@enmo/shared";
import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { api, apiPath } from "@/lib/api";
import { SESSION_QUERY_KEY } from "@/lib/session";
import { queryKeys } from "./query-keys";

/*
 * Client setup (full experience plan, milestone 2): the two things the person who created a client
 * does before its project opens, besides adding material and accepting the proposed profile
 * (hooks/useClientOnboarding), and the first sign-in prompt's "I have seen this".
 */

function storeClient(queryClient: QueryClient, client: ClientDto): void {
  queryClient.setQueryData(queryKeys.clients.detail(client.id), client);
  void queryClient.invalidateQueries({ queryKey: queryKeys.clients.lists() });
}

/** PUT /clients/:id/setup/website: the site the onboarding agent reads; null clears it. */
export function useSetSetupWebsite(clientId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: SetupWebsiteRequest) =>
      api(apiPath("clients", clientId, "setup", "website"), {
        method: "PUT",
        body,
        schema: ClientDto,
      }),
    onSuccess: (client) => storeClient(queryClient, client),
  });
}

/** POST /clients/:id/setup/complete: the project opens and creative work can start for it. */
export function useCompleteSetup(clientId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api(apiPath("clients", clientId, "setup", "complete"), { method: "POST", schema: ClientDto }),
    onSuccess: (client) => storeClient(queryClient, client),
  });
}

/** POST /auth/welcomed: the first sign-in prompt was handled; it is not shown again. */
export function useMarkWelcomed() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api("/auth/welcomed", { method: "POST", schema: SessionResponse }),
    onSuccess: (session) => queryClient.setQueryData(SESSION_QUERY_KEY, session),
  });
}
