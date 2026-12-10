import {
  ApplyTeachRequest,
  IdParams,
  TEACH_LIMITS,
  TeachRequest,
  TeamActivityQuery,
  TeamActivityResponse,
  TeamSkillsResponse,
  TeamUploadDto,
} from "@enmo/shared";
import { requireCap } from "../plugins/rbac";
import { teamActivity } from "../services/team-activity";
import { applyUpload, listTeamSkills, teach, undoUpload } from "../services/team-skills";
import type { RouteModule } from "../types";
import { serviceUserOf } from "./context";
import { viewer } from "../plugins/client-access";

/*
 * The Team tab (roadmap items 5 and 6).
 *   GET  /team/skills                clients.read         the notes the agents carry now, and the uploads
 *   GET  /team/activity              campaigns.read       live tasks, recent handoffs, the last run (the map)
 *   POST /team/uploads               clientProfile.write  teach from a file or pasted text (auto applies)
 *   POST /team/uploads/:id/apply     clientProfile.write  apply the person's choices (manual mode)
 *   POST /team/uploads/:id/undo      clientProfile.write  take the whole upload back
 * Teaching changes how every agent works, so it takes the same capability as changing how the
 * agents see a client (manager and up).
 */
export const teamRoutes: RouteModule = (app) => {
  const { deps } = app;

  app.get(
    "/team/skills",
    {
      config: { clients: "scoped" },
      onRequest: requireCap("clients.read"),
      schema: { response: { 200: TeamSkillsResponse } },
    },
    async (request) => listTeamSkills(deps.prisma, await viewer(request)),
  );

  app.get(
    "/team/activity",
    {
      config: { clients: "scoped" },
      onRequest: requireCap("campaigns.read"),
      schema: { querystring: TeamActivityQuery, response: { 200: TeamActivityResponse } },
    },
    async (request) => teamActivity(deps, request.query, await viewer(request)),
  );

  app.post(
    "/team/uploads",
    {
      onRequest: requireCap("clientProfile.write"),
      // A 10 MB file is 13.4 MB of base64 inside the JSON body.
      bodyLimit: Math.ceil((TEACH_LIMITS.fileMaxBytes * 4) / 3) + 64 * 1024,
      schema: { body: TeachRequest, response: { 200: TeamUploadDto } },
    },
    (request) => teach(deps, serviceUserOf(request), request.body),
  );

  app.post(
    "/team/uploads/:id/apply",
    {
      onRequest: requireCap("clientProfile.write"),
      schema: { params: IdParams, body: ApplyTeachRequest, response: { 200: TeamUploadDto } },
    },
    (request) => applyUpload(deps, serviceUserOf(request), request.params.id, request.body.choices),
  );

  app.post(
    "/team/uploads/:id/undo",
    {
      onRequest: requireCap("clientProfile.write"),
      schema: { params: IdParams, response: { 200: TeamUploadDto } },
    },
    (request) => undoUpload(deps, serviceUserOf(request), request.params.id),
  );
};
