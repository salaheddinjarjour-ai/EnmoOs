import {
  OnboardingListResponse,
  OnboardingProposalDto,
  type AcceptOnboardingInput,
  type AnswerOnboardingRequest,
} from "@enmo/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiPath } from "@/lib/api";
import { PHASE2_ROOT, queryKeys } from "./query-keys";

/*
 * Client onboarding (roadmap item 2): the proposals the Manager made from a client's website and
 * files, the questions, and what a person does with them. Every key sits under
 * PHASE2_ROOT.clientProfile, so the realtime `entity.updated` for "clientProfile" refetches
 * whatever is open; while a run is queued or running the list is also polled.
 */

const onboardingKey = (clientId: string) =>
  [...PHASE2_ROOT.clientProfile, "onboarding", clientId] as const;

const RUN_POLL_MS = 4000;

export function useOnboarding(clientId: string) {
  return useQuery({
    queryKey: onboardingKey(clientId),
    queryFn: ({ signal }) =>
      api(apiPath("clients", clientId, "onboarding"), { schema: OnboardingListResponse, signal }),
    select: (data) => data.items,
    refetchInterval: (query) =>
      query.state.data?.items.some((p) => p.status === "QUEUED" || p.status === "RUNNING")
        ? RUN_POLL_MS
        : false,
  });
}

export function useRequestOnboarding(clientId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api(apiPath("clients", clientId, "onboarding"), {
        method: "POST",
        schema: OnboardingProposalDto,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: onboardingKey(clientId) }),
  });
}

export function useAnswerOnboarding(clientId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ proposalId, body }: { proposalId: string; body: AnswerOnboardingRequest }) =>
      api(apiPath("clients", clientId, "onboarding", proposalId, "answers"), {
        method: "POST",
        body,
        schema: OnboardingProposalDto,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: onboardingKey(clientId) }),
  });
}

export function useAcceptOnboarding(clientId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ proposalId, body }: { proposalId: string; body: AcceptOnboardingInput }) =>
      api(apiPath("clients", clientId, "onboarding", proposalId, "accept"), {
        method: "POST",
        body,
        schema: OnboardingProposalDto,
      }),
    onSuccess: async () => {
      // The client itself (voice, words, style, platforms, logo, answers) and its skill file changed.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: PHASE2_ROOT.clientProfile }),
        queryClient.invalidateQueries({ queryKey: queryKeys.clients.detail(clientId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.clients.lists() }),
      ]);
    },
  });
}

export function useDismissOnboarding(clientId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (proposalId: string) =>
      api(apiPath("clients", clientId, "onboarding", proposalId, "dismiss"), {
        method: "POST",
        schema: OnboardingProposalDto,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: onboardingKey(clientId) }),
  });
}
