import {
  CreatePasswordResetResponse,
  PasswordResetListResponse,
  PasswordResetPreviewResponse,
  type CreatePasswordResetRequest,
  type ForgotPasswordRequest,
  type ResetPasswordRequest,
} from "@enmo/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiPath } from "@/lib/api";
import { queryKeys } from "./query-keys";

/*
 * Forgotten passwords. The public half: ask for a link, look at one, use one. The admins' half: who
 * is waiting, make a link, cancel it. A link's secret is only ever in a request body here, never in
 * a query key or an address.
 */

export function useForgotPassword() {
  return useMutation({
    mutationFn: (body: ForgotPasswordRequest) =>
      api("/auth/password/forgot", { method: "POST", body, allowUnauthenticated: true }),
  });
}

/** Whose account a link is for. A mutation, so the secret is never kept in the query cache. */
export function usePasswordResetPreview() {
  return useMutation({
    mutationFn: (token: string) =>
      api("/auth/password/reset/preview", {
        method: "POST",
        body: { token },
        schema: PasswordResetPreviewResponse,
        allowUnauthenticated: true,
      }),
  });
}

export function useResetPassword() {
  return useMutation({
    mutationFn: (body: ResetPasswordRequest) =>
      api("/auth/password/reset", { method: "POST", body, allowUnauthenticated: true }),
  });
}

/** How often an admin's open page looks for new requests (they don't travel over realtime). */
const REFRESH_MS = 60_000;

/** Who asked for a reset link and whose link still works. Admins only: pass `enabled`. */
export function usePasswordResets({ enabled }: { enabled: boolean }) {
  return useQuery({
    queryKey: queryKeys.passwordResets,
    queryFn: ({ signal }) =>
      api("/users/password-resets", { schema: PasswordResetListResponse, signal }),
    select: (data) => data.items,
    enabled,
    refetchInterval: REFRESH_MS,
    refetchOnWindowFocus: true,
  });
}

export function useCreatePasswordReset(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreatePasswordResetRequest) =>
      api(apiPath("users", userId, "password-reset"), {
        method: "POST",
        body,
        schema: CreatePasswordResetResponse,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.passwordResets }),
  });
}

export function useCancelPasswordReset(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api(apiPath("users", userId, "password-reset"), { method: "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.passwordResets }),
  });
}
