import {
  BrandKitListResponse,
  BrandKitProposalDto,
  ClientSkillDto,
  ClientSkillResponse,
  SKILL_HISTORY_MAX,
  type ApplyBrandKitInput,
  type SaveClientSkillInput,
} from "@enmo/shared";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { api, apiPath } from "@/lib/api";
import { PHASE2_ROOT, queryKeys } from "./query-keys";

/*
 * A client's profile (Phase 2, unit D): the skill file and its versions, and the brand-kit
 * proposals made from the client's website. Every key sits under PHASE2_ROOT.clientProfile, so the
 * realtime `entity.updated` for "clientProfile" refetches whatever is open.
 */

const skillKey = (clientId: string) => [...PHASE2_ROOT.clientProfile, "skill", clientId] as const;
const versionKey = (clientId: string, version: number) =>
  [...skillKey(clientId), "version", version] as const;
const brandKitKey = (clientId: string) =>
  [...PHASE2_ROOT.clientProfile, "brand-kit", clientId] as const;

/** While a scan is queued or running the list is also polled, in case the live update is missed. */
const SCAN_POLL_MS = 4000;

/**
 * Puts a version the person just saved at the head of the cached skill file, so the screen shows
 * it at once instead of the version before it while the refetch is on its way.
 */
function storeVersion(queryClient: QueryClient, clientId: string, next: ClientSkillDto) {
  queryClient.setQueryData<ClientSkillResponse>(skillKey(clientId), (old) => {
    if (!old) return old;
    const entry = {
      id: next.id,
      clientId: next.clientId,
      version: next.version,
      source: next.source,
      note: next.note,
      createdBy: next.createdBy,
      createdAt: next.createdAt,
    };
    const rest = old.history.filter((version) => version.version !== next.version);
    return { current: next, history: [entry, ...rest].slice(0, SKILL_HISTORY_MAX) };
  });
  return queryClient.invalidateQueries({ queryKey: skillKey(clientId) });
}

export function useClientSkill(clientId: string) {
  return useQuery({
    queryKey: skillKey(clientId),
    queryFn: ({ signal }) =>
      api(apiPath("clients", clientId, "skill"), { schema: ClientSkillResponse, signal }),
  });
}

/** One saved version with its text; fetched only while `version` is set. */
export function useSkillVersion(clientId: string, version: number | null) {
  return useQuery({
    queryKey: versionKey(clientId, version ?? 0),
    queryFn: ({ signal }) =>
      api(apiPath("clients", clientId, "skill", "versions", String(version)), {
        schema: ClientSkillDto,
        signal,
      }),
    enabled: version !== null,
    // A saved version never changes.
    staleTime: Infinity,
  });
}

export function useSaveSkill(clientId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveClientSkillInput) =>
      api(apiPath("clients", clientId, "skill"), {
        method: "PUT",
        body,
        schema: ClientSkillDto,
      }),
    onSuccess: (next) => storeVersion(queryClient, clientId, next),
    // A refused save (someone saved first) is a reason to look at what is there now.
    onError: () => queryClient.invalidateQueries({ queryKey: skillKey(clientId) }),
  });
}

export function useRestoreSkill(clientId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (version: number) =>
      api(apiPath("clients", clientId, "skill", "restore"), {
        method: "POST",
        body: { version },
        schema: ClientSkillDto,
      }),
    onSuccess: (next) => storeVersion(queryClient, clientId, next),
  });
}

export function useBrandKits(clientId: string) {
  return useQuery({
    queryKey: brandKitKey(clientId),
    queryFn: ({ signal }) =>
      api(apiPath("clients", clientId, "brand-kit"), { schema: BrandKitListResponse, signal }),
    select: (data) => data.items,
    refetchInterval: (query) =>
      query.state.data?.items.some((p) => p.status === "QUEUED" || p.status === "RUNNING")
        ? SCAN_POLL_MS
        : false,
  });
}

export function useRequestBrandKit(clientId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (url: string) =>
      api(apiPath("clients", clientId, "brand-kit"), {
        method: "POST",
        body: { url },
        schema: BrandKitProposalDto,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: brandKitKey(clientId) }),
  });
}

export function useApplyBrandKit(clientId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ proposalId, body }: { proposalId: string; body: ApplyBrandKitInput }) =>
      api(apiPath("clients", clientId, "brand-kit", proposalId, "apply"), {
        method: "POST",
        body,
        schema: BrandKitProposalDto,
      }),
    onSuccess: async () => {
      // The client itself (site, logo, voice, style) and its skill file may have changed.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: brandKitKey(clientId) }),
        queryClient.invalidateQueries({ queryKey: skillKey(clientId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.clients.detail(clientId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.clients.lists() }),
      ]);
    },
  });
}

export function useDismissBrandKit(clientId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (proposalId: string) =>
      api(apiPath("clients", clientId, "brand-kit", proposalId, "dismiss"), {
        method: "POST",
        schema: BrandKitProposalDto,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: brandKitKey(clientId) }),
  });
}
