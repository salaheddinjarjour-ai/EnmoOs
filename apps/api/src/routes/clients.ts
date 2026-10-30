import {
  ClientDto,
  ClientListQuery,
  ClientListResponse,
  CreateClientRequest,
  IdParams,
  UpdateApprovalChainRequest,
  UpdateClientRequest,
  UpdateClientResponse,
} from "@enmo/shared";
import type { FastifyRequest } from "fastify";
import { afterCommit } from "../orchestrator/after-commit";
import { currentUser } from "../plugins/auth";
import { requireCap } from "../plugins/rbac";
import { requestBrandKit } from "../services/brand-kit";
import { queueOnboardingRun } from "../services/onboarding";
import { releaseHeldPosts } from "../services/client-reviews";
import {
  archiveClient,
  createClient,
  getClient,
  listClients,
  replaceApprovalChain,
  updateClient,
  type Actor,
} from "../services/clients";
import type { RouteModule } from "../types";

/*
 * Clients (DESIGN §E):
 *   GET /clients · GET /clients/:id · POST /clients · PATCH /clients/:id
 *   PUT /clients/:id/approval-chain · POST /clients/:id/archive
 */

/** The signed-in user behind a guarded request, as recorded on AuditLog rows. */
export function actorOf(request: FastifyRequest): Actor {
  return { id: currentUser(request).id, ip: request.clientIp };
}

export const clientsRoutes: RouteModule = (app) => {
  const { prisma, clock } = app.deps;

  app.get(
    "/clients",
    {
      onRequest: requireCap("clients.read"),
      schema: { querystring: ClientListQuery, response: { 200: ClientListResponse } },
    },
    async (request) => ({ items: await listClients(prisma, request.query) }),
  );

  app.get(
    "/clients/:id",
    {
      onRequest: requireCap("clients.read"),
      schema: { params: IdParams, response: { 200: ClientDto } },
    },
    (request) => getClient(prisma, request.params.id),
  );

  app.post(
    "/clients",
    {
      onRequest: requireCap("clients.write"),
      schema: { body: CreateClientRequest, response: { 201: ClientDto } },
    },
    async (request, reply) => {
      const client = await createClient(prisma, request.body, actorOf(request));
      // The onboarding agent reads the website and whatever files land on the shelf next
      // (roadmap item 2); the client stands even if the run can't be queued.
      await afterCommit(app.deps, "queueing the new client's onboarding", () =>
        queueOnboardingRun(app.deps, client.id, "create", { actor: actorOf(request) }),
      );
      if (client.website) {
        // A client created with its website gets a brand-kit proposal started; the client stands
        // even if the scan can't be queued (the Profile tab can ask again).
        const website = client.website;
        await afterCommit(app.deps, "queueing the new client's brand kit", () =>
          requestBrandKit(app.deps, client.id, website, actorOf(request)),
        );
      }
      return reply.status(201).send(client);
    },
  );

  app.patch(
    "/clients/:id",
    {
      onRequest: requireCap("clients.write"),
      schema: {
        params: IdParams,
        body: UpdateClientRequest,
        response: { 200: UpdateClientResponse },
      },
    },
    async (request) => {
      const client = await updateClient(
        app.deps,
        request.params.id,
        request.body,
        actorOf(request),
      );
      if (request.body.requireClientApproval === false) {
        // Posts the switch was holding for the client's approval go ahead.
        await afterCommit(app.deps, "releasing the posts held for the client", () =>
          releaseHeldPosts(app.deps, client.id),
        );
      }
      return client;
    },
  );

  app.put(
    "/clients/:id/approval-chain",
    {
      onRequest: requireCap("clients.write"),
      schema: { params: IdParams, body: UpdateApprovalChainRequest, response: { 200: ClientDto } },
    },
    (request) => replaceApprovalChain(prisma, request.params.id, request.body, actorOf(request)),
  );

  app.post(
    "/clients/:id/archive",
    {
      onRequest: requireCap("clients.archive"),
      schema: { params: IdParams, response: { 200: ClientDto } },
    },
    (request) => archiveClient(app.deps, request.params.id, actorOf(request), clock.now()),
  );
};
