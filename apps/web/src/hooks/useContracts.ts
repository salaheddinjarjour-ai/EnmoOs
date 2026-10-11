import {
  ContractDto,
  ContractListResponse,
  PublicContractResponse,
  type AcceptContractRequest,
  type ContractListQuery,
  type CreateContractInput,
  type DeclineContractRequest,
  type UpdateContractInput,
} from "@enmo/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiPath, ApiError } from "@/lib/api";
import { PHASE2_ROOT } from "./query-keys";

/*
 * Contracts (Phase 2, unit F). The team's side: the list, and drafting, editing, sending,
 * withdrawing and voiding; `entity.updated` for contract refetches every list. The client's side:
 * the public page's one query and the two answers sent from it. That page has no session and no
 * realtime, so it refetches when the client comes back to the tab.
 */

const keys = {
  all: PHASE2_ROOT.contract,
  list: (query: ContractListQuery) => [...PHASE2_ROOT.contract, "list", query] as const,
  // Not under PHASE2_ROOT: the public page is not the team's data.
  publicPage: (token: string) => ["public-contract", token] as const,
};

export function useContracts(
  query: ContractListQuery,
  { enabled = true }: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: keys.list(query),
    queryFn: ({ signal }) =>
      api("/contracts", { query: { ...query }, schema: ContractListResponse, signal }),
    select: (data) => data.items,
    enabled,
  });
}

export function useCreateContract() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateContractInput) =>
      api("/contracts", { method: "POST", body, schema: ContractDto }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.all }),
  });
}

export function useUpdateContract() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: UpdateContractInput & { id: string }) =>
      api(apiPath("contracts", id), { method: "PATCH", body, schema: ContractDto }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.all }),
  });
}

export type ContractTransition = "refill" | "send" | "withdraw" | "void";

/** Refill, send, withdraw and void: each a POST that returns the contract as it is now. */
export function useContractTransition() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: ContractTransition }) =>
      api(apiPath("contracts", id, action), { method: "POST", schema: ContractDto }),
    // Even a refusal (409: it changed under the screen) means the list is out of date.
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.all }),
  });
}

export function usePublicContract(token: string) {
  return useQuery({
    queryKey: keys.publicPage(token),
    queryFn: ({ signal }) =>
      api(apiPath("public", "contract", token), {
        schema: PublicContractResponse,
        signal,
        allowUnauthenticated: true,
      }),
    // An invalid link stays invalid; anything else may be a bad moment.
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
    refetchOnWindowFocus: true,
  });
}

/** Accept or decline: the page then shows what was recorded. */
export function usePublicContractAnswer(token: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (
      answer:
        | { action: "accept"; body: AcceptContractRequest }
        | { action: "decline"; body: DeclineContractRequest },
    ) =>
      api(apiPath("public", "contract", token, answer.action), {
        method: "POST",
        body: answer.body,
        schema: PublicContractResponse,
        allowUnauthenticated: true,
      }),
    onSuccess: (page) => queryClient.setQueryData(keys.publicPage(token), page),
    // The text changed under the page (409) or the link ended: show what is there now.
    onError: () => queryClient.invalidateQueries({ queryKey: keys.publicPage(token) }),
  });
}
