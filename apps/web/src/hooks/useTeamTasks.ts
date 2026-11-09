import {
  TeamTaskActivityDto,
  TeamTaskActivityResponse,
  TeamTaskCardDto,
  TeamTaskListResponse,
  type CreateTeamTaskInput,
  type MoveTeamTaskInput,
  type TeamTaskStatus,
  type UpdateTeamTaskRequest,
} from "@enmo/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { applyMove } from "@/components/tasks/tasks-model";
import { api, apiPath } from "@/lib/api";
import { PHASE2_ROOT } from "./query-keys";

/*
 * Team tasks: the board, a task's history, and the changes. Every key sits under the `team-tasks`
 * root, so an `entity.updated` for a task (a teammate added, moved or commented) refreshes the
 * board and any open task without a reload. A move shows at once and goes back if the API refuses.
 */

const keys = {
  all: PHASE2_ROOT.teamTask,
  board: (doneDays: number) => [...PHASE2_ROOT.teamTask, "board", doneDays] as const,
  activity: (id: string) => [...PHASE2_ROOT.teamTask, "activity", id] as const,
};

export function useTeamTasks(doneDays: number) {
  return useQuery({
    queryKey: keys.board(doneDays),
    queryFn: ({ signal }) =>
      api("/team-tasks", { query: { doneDays }, schema: TeamTaskListResponse, signal }),
  });
}

export function useCreateTeamTask() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateTeamTaskInput) =>
      api("/team-tasks", { method: "POST", body, schema: TeamTaskCardDto }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.all }),
  });
}

export function useUpdateTeamTask() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: UpdateTeamTaskRequest & { id: string }) =>
      api(apiPath("team-tasks", id), { method: "PATCH", body, schema: TeamTaskCardDto }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.all }),
  });
}

export function useMoveTeamTask(doneDays: number) {
  const queryClient = useQueryClient();
  const board = keys.board(doneDays);
  return useMutation({
    mutationFn: ({ id, ...body }: MoveTeamTaskInput & { id: string; status: TeamTaskStatus }) =>
      api(apiPath("team-tasks", id, "move"), { method: "POST", body, schema: TeamTaskCardDto }),
    onMutate: async ({ id, status, beforeId = null }) => {
      await queryClient.cancelQueries({ queryKey: board });
      const before = queryClient.getQueryData<TeamTaskListResponse>(board);
      if (before) {
        queryClient.setQueryData<TeamTaskListResponse>(board, {
          ...before,
          items: applyMove(before.items, id, status, beforeId),
        });
      }
      return { before };
    },
    onError: (_error, _variables, context) => {
      if (context?.before) queryClient.setQueryData(board, context.before);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.all }),
  });
}

export function useTeamTaskActivity(id: string | null) {
  return useQuery({
    queryKey: keys.activity(id ?? ""),
    queryFn: ({ signal }) =>
      api(apiPath("team-tasks", id!, "activity"), { schema: TeamTaskActivityResponse, signal }),
    select: (data) => data.items,
    enabled: id !== null,
  });
}

export function useCommentOnTeamTask() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, text }: { id: string; text: string }) =>
      api(apiPath("team-tasks", id, "comments"), {
        method: "POST",
        body: { text },
        schema: TeamTaskActivityDto,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.all }),
  });
}
