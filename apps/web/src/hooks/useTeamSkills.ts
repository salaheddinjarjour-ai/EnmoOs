import {
  TeamSkillsResponse,
  TeamUploadDto,
  type ApplyTeachRequest,
  type TeachRequestInput,
} from "@enmo/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiPath } from "@/lib/api";
import { queryKeys } from "./query-keys";

/*
 * Teach the team (roadmap item 6): the notes the agents carry now (house and taught) with the
 * uploads that taught them, and the three writes: teach from material, apply the choices of a
 * manual upload, undo an upload. Every write refetches the catalogue, so the roster and the
 * map's expertise panel show the new notes at once.
 */

export function useTeamSkills() {
  return useQuery({
    queryKey: queryKeys.team.skills,
    queryFn: ({ signal }) => api("/team/skills", { schema: TeamSkillsResponse, signal }),
  });
}

function useTeamWrite<V>(write: (variables: V) => Promise<TeamUploadDto>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: write,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.team.skills }),
  });
}

/** POST /team/uploads: with auto-assign the proposals apply at once. */
export function useTeach() {
  return useTeamWrite((body: TeachRequestInput) =>
    api("/team/uploads", { method: "POST", body, schema: TeamUploadDto }),
  );
}

/** POST /team/uploads/:id/apply: the person's choices on a manual upload. */
export function useApplyUpload() {
  return useTeamWrite(({ uploadId, choices }: { uploadId: string } & ApplyTeachRequest) =>
    api(apiPath("team", "uploads", uploadId, "apply"), {
      method: "POST",
      body: { choices },
      schema: TeamUploadDto,
    }),
  );
}

/** POST /team/uploads/:id/undo: the whole upload back. */
export function useUndoUpload() {
  return useTeamWrite((uploadId: string) =>
    api(apiPath("team", "uploads", uploadId, "undo"), { method: "POST", schema: TeamUploadDto }),
  );
}
