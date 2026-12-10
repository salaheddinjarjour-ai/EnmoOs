import {
  CreateProjectNoteRequest,
  CreateProjectRequest,
  IdParams,
  ProjectDto,
  ProjectListResponse,
  ProjectNoteDto,
  ProjectNoteListResponse,
  UpdateProjectRequest,
} from "@enmo/shared";
import { requireCap } from "../plugins/rbac";
import {
  addProjectNote,
  createProject,
  listProjectNotes,
  listProjects,
  updateProject,
} from "../services/projects";
import type { RouteModule } from "../types";
import { serviceUserOf } from "./context";
import { viewer } from "../plugins/client-access";

/*
 * Projects: what ENMO is doing for a client, stage by stage.
 *   GET   /projects             teamTasks.read   every project that isn't deleted
 *   POST  /projects             teamTasks.write  201
 *   PATCH /projects/:id         teamTasks.write  any field, the stage included; archived (author
 *                                                or manager)
 *   GET   /projects/:id/notes   teamTasks.read   notes and history, newest first
 *   POST  /projects/:id/notes   teamTasks.write  201
 * They take the team board's capabilities: a new capability would sign an older web app out for
 * as long as its API runs ahead of it during a deploy.
 */
export const projectRoutes: RouteModule = (app) => {
  const { deps } = app;

  app.get(
    "/projects",
    {
      config: { clients: "scoped" },
      onRequest: requireCap("teamTasks.read"),
      schema: { response: { 200: ProjectListResponse } },
    },
    async (request) => listProjects(deps, await viewer(request)),
  );

  app.post(
    "/projects",
    {
      config: { clients: "fields" },
      onRequest: requireCap("teamTasks.write"),
      schema: { body: CreateProjectRequest, response: { 201: ProjectDto } },
    },
    async (request, reply) => {
      const project = await createProject(deps, serviceUserOf(request), request.body);
      return reply.status(201).send(project);
    },
  );

  app.patch(
    "/projects/:id",
    {
      onRequest: requireCap("teamTasks.write"),
      schema: { params: IdParams, body: UpdateProjectRequest, response: { 200: ProjectDto } },
    },
    (request) => updateProject(deps, serviceUserOf(request), request.params.id, request.body),
  );

  app.get(
    "/projects/:id/notes",
    {
      onRequest: requireCap("teamTasks.read"),
      schema: { params: IdParams, response: { 200: ProjectNoteListResponse } },
    },
    (request) => listProjectNotes(deps, request.params.id),
  );

  app.post(
    "/projects/:id/notes",
    {
      onRequest: requireCap("teamTasks.write"),
      schema: {
        params: IdParams,
        body: CreateProjectNoteRequest,
        response: { 201: ProjectNoteDto },
      },
    },
    async (request, reply) => {
      const note = await addProjectNote(
        deps,
        serviceUserOf(request),
        request.params.id,
        request.body,
      );
      return reply.status(201).send(note);
    },
  );
};
