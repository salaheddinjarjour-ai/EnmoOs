import {
  CreateTeamTaskCommentRequest,
  CreateTeamTaskRequest,
  IdParams,
  MoveTeamTaskRequest,
  TeamTaskActivityDto,
  TeamTaskActivityResponse,
  TeamTaskCardDto,
  TeamTaskListQuery,
  TeamTaskListResponse,
  UpdateTeamTaskRequest,
} from "@enmo/shared";
import { requireCap } from "../plugins/rbac";
import {
  commentOnTeamTask,
  createTeamTask,
  listTeamTaskActivity,
  listTeamTasks,
  moveTeamTask,
  updateTeamTask,
} from "../services/team-tasks";
import type { RouteModule } from "../types";
import { serviceUserOf } from "./context";
import { viewer } from "../plugins/client-access";

/*
 * Team tasks: the team's own board.
 *   GET   /team-tasks                 teamTasks.read   the board; ?doneDays (finished tasks shown)
 *   POST  /team-tasks                 teamTasks.write  201: to the top of its column
 *   PATCH /team-tasks/:id             teamTasks.write  title, description, priority, due date,
 *                                                      assignee, client; archived (author or manager)
 *   POST  /team-tasks/:id/move        teamTasks.write  into a column, above a card or at the bottom
 *   GET   /team-tasks/:id/activity    teamTasks.read   comments and changes, oldest first
 *   POST  /team-tasks/:id/comments    teamTasks.write  201
 */
export const teamTaskRoutes: RouteModule = (app) => {
  const { deps } = app;

  app.get(
    "/team-tasks",
    {
      config: { clients: "scoped" },
      onRequest: requireCap("teamTasks.read"),
      schema: { querystring: TeamTaskListQuery, response: { 200: TeamTaskListResponse } },
    },
    async (request) => listTeamTasks(deps, request.query, await viewer(request)),
  );

  app.post(
    "/team-tasks",
    {
      config: { clients: "fields" },
      onRequest: requireCap("teamTasks.write"),
      schema: { body: CreateTeamTaskRequest, response: { 201: TeamTaskCardDto } },
    },
    async (request, reply) => {
      const task = await createTeamTask(deps, serviceUserOf(request), request.body);
      return reply.status(201).send(task);
    },
  );

  app.patch(
    "/team-tasks/:id",
    {
      onRequest: requireCap("teamTasks.write"),
      schema: { params: IdParams, body: UpdateTeamTaskRequest, response: { 200: TeamTaskCardDto } },
    },
    (request) => updateTeamTask(deps, serviceUserOf(request), request.params.id, request.body),
  );

  app.post(
    "/team-tasks/:id/move",
    {
      onRequest: requireCap("teamTasks.write"),
      schema: { params: IdParams, body: MoveTeamTaskRequest, response: { 200: TeamTaskCardDto } },
    },
    (request) => moveTeamTask(deps, serviceUserOf(request), request.params.id, request.body),
  );

  app.get(
    "/team-tasks/:id/activity",
    {
      onRequest: requireCap("teamTasks.read"),
      schema: { params: IdParams, response: { 200: TeamTaskActivityResponse } },
    },
    (request) => listTeamTaskActivity(deps, request.params.id),
  );

  app.post(
    "/team-tasks/:id/comments",
    {
      onRequest: requireCap("teamTasks.write"),
      schema: {
        params: IdParams,
        body: CreateTeamTaskCommentRequest,
        response: { 201: TeamTaskActivityDto },
      },
    },
    async (request, reply) => {
      const comment = await commentOnTeamTask(
        deps,
        serviceUserOf(request),
        request.params.id,
        request.body,
      );
      return reply.status(201).send(comment);
    },
  );
};
