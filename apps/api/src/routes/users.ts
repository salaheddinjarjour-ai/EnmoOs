import {
  AuditListQuery,
  AuditListResponse,
  CreatePasswordResetRequest,
  CreatePasswordResetResponse,
  IdParams,
  PasswordResetListResponse,
  SetClientAccessRequest,
  SetWhatsAppRequest,
  TeamDirectoryResponse,
  UpdateUserRequest,
  UserDto,
  UserListResponse,
} from "@enmo/shared";
import { currentUser } from "../plugins/auth";
import { requireCap } from "../plugins/rbac";
import { rateLimitGuard } from "../plugins/security";
import { listAuditLogs } from "../services/audit";
import {
  cancelPasswordReset,
  createPasswordReset,
  listPasswordResets,
} from "../services/password-resets";
import {
  listTeamDirectory,
  listUsers,
  setClientAccess,
  setWhatsAppNumber,
  updateUser,
} from "../services/users";
import { MINUTE_MS } from "../lib/clock";
import type { RouteModule } from "../types";

/*
 * ADMIN user management and the audit log (DESIGN §E):
 *   GET /users · PATCH /users/:id {role?, isActive?} · GET /audit
 * plus the read-only team directory approval-chain editors pick named approvers from:
 *   GET /users/directory (clients.read)
 * and a person's WhatsApp number, set by them or by an admin (the service checks which):
 *   PUT /users/:id/whatsapp (teamTasks.read)
 * and, for someone who forgot their password, the one-time link an admin makes them:
 *   GET /users/password-resets · POST and DELETE /users/:id/password-reset (users.manage)
 * and which client projects an Editor sees:
 *   PUT /users/:id/clients (users.manage)
 */

/** The admin's own password is asked for each link; guessing it is throttled per admin. */
const RESET_LINK_RATE_LIMIT = { max: 5, timeWindowMs: MINUTE_MS } as const;

export const usersRoutes: RouteModule = (app) => {
  const resetLinkRateLimit = rateLimitGuard(
    app,
    [
      {
        ...RESET_LINK_RATE_LIMIT,
        keyGenerator: (request) => `user:${request.user?.id ?? ""}`,
      },
    ],
    (seconds) => `Too many attempts. Try again in ${seconds}s.`,
  );

  app.get(
    "/users",
    { onRequest: requireCap("users.manage"), schema: { response: { 200: UserListResponse } } },
    async () => ({ items: await listUsers(app.deps.prisma) }),
  );

  app.get(
    "/users/directory",
    {
      config: { clients: "none" },
      onRequest: requireCap("clients.read"),
      schema: { response: { 200: TeamDirectoryResponse } },
    },
    async () => ({ items: await listTeamDirectory(app.deps.prisma) }),
  );

  app.patch(
    "/users/:id",
    {
      onRequest: requireCap("users.manage"),
      schema: { params: IdParams, body: UpdateUserRequest, response: { 200: UserDto } },
    },
    (request) =>
      updateUser(app.deps.prisma, request.params.id, request.body, {
        actorId: currentUser(request).id,
        ip: request.clientIp,
        now: app.deps.clock.now(),
      }),
  );

  app.put(
    "/users/:id/clients",
    {
      onRequest: requireCap("users.manage"),
      schema: { params: IdParams, body: SetClientAccessRequest, response: { 200: UserDto } },
    },
    (request) =>
      setClientAccess(app.deps.prisma, request.params.id, request.body, {
        actorId: currentUser(request).id,
        ip: request.clientIp,
      }),
  );

  app.put(
    "/users/:id/whatsapp",
    {
      config: { clients: "none" },
      onRequest: requireCap("teamTasks.read"),
      schema: { params: IdParams, body: SetWhatsAppRequest, response: { 200: UserDto } },
    },
    (request) =>
      setWhatsAppNumber(
        app.deps.prisma,
        currentUser(request),
        request.params.id,
        request.body,
        request.clientIp,
      ),
  );

  app.get(
    "/users/password-resets",
    {
      onRequest: requireCap("users.manage"),
      schema: { response: { 200: PasswordResetListResponse } },
    },
    async () => ({ items: await listPasswordResets(app.deps) }),
  );

  app.post(
    "/users/:id/password-reset",
    {
      onRequest: requireCap("users.manage"),
      preHandler: resetLinkRateLimit,
      schema: {
        params: IdParams,
        body: CreatePasswordResetRequest,
        response: { 201: CreatePasswordResetResponse },
      },
    },
    async (request, reply) =>
      reply.status(201).send(
        await createPasswordReset(app.deps, request.params.id, request.body, {
          actorId: currentUser(request).id,
          ip: request.clientIp,
        }),
      ),
  );

  app.delete(
    "/users/:id/password-reset",
    { onRequest: requireCap("users.manage"), schema: { params: IdParams } },
    async (request, reply) => {
      await cancelPasswordReset(app.deps, request.params.id, {
        actorId: currentUser(request).id,
        ip: request.clientIp,
      });
      return reply.status(204).send();
    },
  );

  app.get(
    "/audit",
    {
      onRequest: requireCap("audit.read"),
      schema: { querystring: AuditListQuery, response: { 200: AuditListResponse } },
    },
    (request) => listAuditLogs(app.deps.prisma, request.query),
  );
};
