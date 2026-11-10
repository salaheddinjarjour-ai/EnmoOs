import {
  ApplyDesignResponse,
  DesignArtifactDto,
  DesignArtifactListResponse,
  DesignFileListResponse,
  type ApplyDesignBody,
  type BringInDesignBody,
} from "@enmo/shared";
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import { api, apiPath } from "@/lib/api";
import { queryKeys } from "./query-keys";

/*
 * Designs brought back from a client's OpenDesign project (full experience plan, milestone 6).
 * The project's files are read from the daemon each time the list is shown (never cached for
 * long: they change while someone designs); what was brought in is ENMO's own record. Using a
 * draft changes an asset lineage, and with it the post's approval and the campaign's record, so
 * those reads are refreshed after it.
 */

/** GET /clients/:id/design/files: what the project holds now, newest first. */
export function useDesignFiles(clientId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.design.files(clientId ?? ""),
    queryFn: ({ signal }) =>
      api(apiPath("clients", clientId ?? "", "design", "files"), {
        schema: DesignFileListResponse,
        signal,
      }),
    enabled: enabled && clientId !== null,
    staleTime: 0,
    refetchOnMount: "always",
  });
}

/** GET /clients/:id/design/artifacts: what was brought in for the client, newest first. */
export function useDesignArtifacts(clientId: string | null) {
  return useQuery({
    queryKey: queryKeys.design.artifacts(clientId ?? ""),
    queryFn: ({ signal }) =>
      api(apiPath("clients", clientId ?? "", "design", "artifacts"), {
        schema: DesignArtifactListResponse,
        signal,
      }),
    enabled: clientId !== null,
  });
}

/** The client's list with `artifact` in it (replacing its old self), newest first. */
function withArtifact(
  list: DesignArtifactListResponse | undefined,
  artifact: DesignArtifactDto,
): DesignArtifactListResponse | undefined {
  if (!list) return list;
  const others = list.items.filter((item) => item.id !== artifact.id);
  if (artifact.status === "DISCARDED") return { items: others };
  const known = list.items.some((item) => item.id === artifact.id);
  return {
    items: known
      ? list.items.map((item) => (item.id === artifact.id ? artifact : item))
      : [artifact, ...others],
  };
}

function remember(queryClient: QueryClient, artifact: DesignArtifactDto): void {
  queryClient.setQueryData<DesignArtifactListResponse>(
    queryKeys.design.artifacts(artifact.clientId),
    (list) => withArtifact(list, artifact),
  );
}

function refreshDesign(queryClient: QueryClient, clientId: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.design.artifacts(clientId) }),
    queryClient.invalidateQueries({ queryKey: queryKeys.design.files(clientId) }),
  ]);
}

/** A campaign's record (GET /campaigns/:id/results and /activity), whichever campaign it is. */
function isCampaignRecord(queryKey: QueryKey): boolean {
  return queryKey[0] === "campaigns" && queryKey[1] === "detail" && queryKey[3] === "record";
}

export interface BringInVariables extends BringInDesignBody {
  clientId: string;
}

/**
 * POST /clients/:id/design/artifacts: the file at `path`, copied exactly as it is now, as a private
 * draft (201), or the copy already held of the same bytes (200). Either way the answer is the draft.
 */
export function useBringInDesign() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ clientId, path }: BringInVariables) =>
      api(apiPath("clients", clientId, "design", "artifacts"), {
        method: "POST",
        body: { path } satisfies BringInDesignBody,
        schema: DesignArtifactDto,
      }),
    onSuccess: (artifact) => remember(queryClient, artifact),
    onSettled: (_data, _error, { clientId }) => refreshDesign(queryClient, clientId),
  });
}

export interface ApplyVariables {
  artifact: Pick<DesignArtifactDto, "id" | "clientId">;
  body: ApplyDesignBody;
}

/**
 * POST /design/artifacts/:id/apply: a picture or video draft becomes an asset version. A refusal
 * (409) comes with the server's reason; the lists are refreshed either way, since the reason is
 * often that something else changed meanwhile.
 */
export function useApplyDesign() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ artifact, body }: ApplyVariables) =>
      api(apiPath("design", "artifacts", artifact.id, "apply"), {
        method: "POST",
        body: body satisfies ApplyDesignBody,
        schema: ApplyDesignResponse,
      }),
    onSuccess: (response) => remember(queryClient, response.artifact),
    onSettled: (_data, _error, { artifact }) =>
      Promise.all([
        refreshDesign(queryClient, artifact.clientId),
        queryClient.invalidateQueries({ queryKey: queryKeys.assets.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.posts.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.approvals.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.taskGraphs.all }),
        queryClient.invalidateQueries({ predicate: (query) => isCampaignRecord(query.queryKey) }),
        // A scheduled publish may have been called off.
        queryClient.invalidateQueries({ queryKey: queryKeys.calendar.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all }),
      ]),
  });
}

/** POST /design/artifacts/:id/discard: ENMO's draft copy goes; the file in OpenDesign stays. */
export function useDiscardDesign() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (artifact: Pick<DesignArtifactDto, "id" | "clientId">) =>
      api(apiPath("design", "artifacts", artifact.id, "discard"), {
        method: "POST",
        schema: DesignArtifactDto,
      }),
    onSuccess: (artifact) => remember(queryClient, artifact),
    onSettled: (_data, _error, artifact) => refreshDesign(queryClient, artifact.clientId),
  });
}
