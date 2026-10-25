import {
  ApplyBrandKitRequest,
  BrandKitListResponse,
  BrandKitProposalDto,
  BrandKitProposalParams,
  ClientSkillDto,
  ClientSkillResponse,
  ClientSkillVersionParams,
  CreateBrandKitRequest,
  IdParams,
  RestoreClientSkillRequest,
  SaveClientSkillRequest,
} from "@enmo/shared";
import { requireCap } from "../plugins/rbac";
import {
  applyBrandKit,
  dismissBrandKit,
  listBrandKitProposals,
  requestBrandKit,
} from "../services/brand-kit";
import {
  getClientSkill,
  getClientSkillVersion,
  restoreClientSkill,
  saveClientSkill,
} from "../services/client-skill";
import type { RouteModule } from "../types";
import { actorOf } from "./clients";

/*
 * A client's profile (Phase 2, unit D): the skill file every agent reads, and the brand-kit
 * proposals made from the client's website.
 *   GET  /clients/:id/skill                      clients.read          current version and history
 *   GET  /clients/:id/skill/versions/:version    clients.read          one older version, with its text
 *   PUT  /clients/:id/skill                      clientProfile.write   saves a new version
 *   POST /clients/:id/skill/restore              clientProfile.write   an older version becomes the newest
 *   GET  /clients/:id/brand-kit                  clients.read          the latest proposals
 *   POST /clients/:id/brand-kit                  clientProfile.write   queues a scan of the site (202)
 *   POST /clients/:id/brand-kit/:proposalId/apply    clientProfile.write   applies what the person chose
 *   POST /clients/:id/brand-kit/:proposalId/dismiss  clientProfile.write   sets a proposal aside
 */
export const clientProfileRoutes: RouteModule = (app) => {
  const { prisma } = app.deps;

  app.get(
    "/clients/:id/skill",
    {
      onRequest: requireCap("clients.read"),
      schema: { params: IdParams, response: { 200: ClientSkillResponse } },
    },
    (request) => getClientSkill(prisma, request.params.id),
  );

  app.get(
    "/clients/:id/skill/versions/:version",
    {
      onRequest: requireCap("clients.read"),
      schema: { params: ClientSkillVersionParams, response: { 200: ClientSkillDto } },
    },
    (request) => getClientSkillVersion(prisma, request.params.id, request.params.version),
  );

  app.put(
    "/clients/:id/skill",
    {
      onRequest: requireCap("clientProfile.write"),
      schema: { params: IdParams, body: SaveClientSkillRequest, response: { 200: ClientSkillDto } },
    },
    (request) => saveClientSkill(prisma, request.params.id, request.body, actorOf(request)),
  );

  app.post(
    "/clients/:id/skill/restore",
    {
      onRequest: requireCap("clientProfile.write"),
      schema: {
        params: IdParams,
        body: RestoreClientSkillRequest,
        response: { 200: ClientSkillDto },
      },
    },
    (request) =>
      restoreClientSkill(prisma, request.params.id, request.body.version, actorOf(request)),
  );

  app.get(
    "/clients/:id/brand-kit",
    {
      onRequest: requireCap("clients.read"),
      schema: { params: IdParams, response: { 200: BrandKitListResponse } },
    },
    async (request) => ({ items: await listBrandKitProposals(prisma, request.params.id) }),
  );

  app.post(
    "/clients/:id/brand-kit",
    {
      onRequest: requireCap("clientProfile.write"),
      schema: {
        params: IdParams,
        body: CreateBrandKitRequest,
        response: { 202: BrandKitProposalDto },
      },
    },
    async (request, reply) => {
      const proposal = await requestBrandKit(
        app.deps,
        request.params.id,
        request.body.url,
        actorOf(request),
      );
      return reply.status(202).send(proposal);
    },
  );

  app.post(
    "/clients/:id/brand-kit/:proposalId/apply",
    {
      onRequest: requireCap("clientProfile.write"),
      schema: {
        params: BrandKitProposalParams,
        body: ApplyBrandKitRequest,
        response: { 200: BrandKitProposalDto },
      },
    },
    (request) =>
      applyBrandKit(
        app.deps,
        request.params.id,
        request.params.proposalId,
        request.body,
        actorOf(request),
      ),
  );

  app.post(
    "/clients/:id/brand-kit/:proposalId/dismiss",
    {
      onRequest: requireCap("clientProfile.write"),
      schema: { params: BrandKitProposalParams, response: { 200: BrandKitProposalDto } },
    },
    (request) => dismissBrandKit(app.deps, request.params.id, request.params.proposalId),
  );
};
