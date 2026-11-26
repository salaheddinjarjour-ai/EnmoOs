import {
  ProjectDto,
  ProjectListResponse,
  ProjectNoteDto,
  ProjectNoteListResponse,
  TeamTaskCardDto,
  type CreateProjectInput,
  type UpdateProjectRequest,
} from "@enmo/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiPath } from "@/lib/api";
import { PHASE2_ROOT } from "./query-keys";

/*
 * Projects: the list, a project's notes and history, and the changes. Every key sits under the
 * `projects` root, so an `entity.updated` for a project (a teammate moved it or wrote a note)
 * refreshes the boards and any open project without a reload. A project's tasks are the team
 * board's, under its own root.
 */

const keys = {
  all: PHASE2_ROOT.project,
  list: [...PHASE2_ROOT.project, "list"] as const,
  notes: (id: string) => [...PHASE2_ROOT.project, "notes", id] as const,
};

export function useProjects({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: keys.list,
    queryFn: ({ signal }) => api("/projects", { schema: ProjectListResponse, signal }),
    select: (data) => data.items,
    enabled,
  });
}

export function useCreateProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateProjectInput) =>
      api("/projects", { method: "POST", body, schema: ProjectDto }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.all }),
  });
}

export function useUpdateProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: UpdateProjectRequest & { id: string }) =>
      api(apiPath("projects", id), { method: "PATCH", body, schema: ProjectDto }),
    onSuccess: (project) => {
      // Show the saved project at once, then let the list catch up.
      queryClient.setQueryData<ProjectListResponse>(keys.list, (data) =>
        data
          ? {
              items: project.archivedAt
                ? data.items.filter((item) => item.id !== project.id)
                : data.items.some((item) => item.id === project.id)
                  ? data.items.map((item) => (item.id === project.id ? project : item))
                  : [project, ...data.items],
            }
          : data,
      );
      return queryClient.invalidateQueries({ queryKey: keys.all });
    },
  });
}

export function useProjectNotes(id: string | null) {
  return useQuery({
    queryKey: keys.notes(id ?? ""),
    queryFn: ({ signal }) =>
      api(apiPath("projects", id!, "notes"), { schema: ProjectNoteListResponse, signal }),
    select: (data) => data.items,
    enabled: id !== null,
  });
}

export function useAddProjectNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, text }: { id: string; text: string }) =>
      api(apiPath("projects", id, "notes"), {
        method: "POST",
        body: { text },
        schema: ProjectNoteDto,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.all }),
  });
}

/** A task added from a project's panel: a team task linked to it. */
export function useAddProjectTask() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { projectId: string; title: string; assigneeId: string | null }) =>
      api("/team-tasks", { method: "POST", body, schema: TeamTaskCardDto }),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: PHASE2_ROOT.teamTask }),
        queryClient.invalidateQueries({ queryKey: keys.all }),
      ]),
  });
}
