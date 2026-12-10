import {
  ContractDto,
  ContractListQuery,
  ContractListResponse,
  CreateContractRequest,
  IdParams,
  UpdateContractRequest,
} from "@enmo/shared";
import { requireCap } from "../plugins/rbac";
import {
  createContract,
  getContract,
  listContracts,
  refillContract,
  sendContract,
  updateContract,
  voidContract,
  withdrawContract,
} from "../services/contracts";
import type { RouteModule } from "../types";
import { serviceUserOf } from "./context";
import { viewer } from "../plugins/client-access";

/*
 * Contracts, the team's side (Phase 2, unit F):
 *   GET   /contracts               contracts.read    newest first, filtered
 *   GET   /contracts/:id           contracts.read
 *   POST  /contracts               contracts.manage  drafts one from the template (and a campaign's approved plan)
 *   PATCH /contracts/:id           contracts.manage  edits a draft; anything sent is final
 *   POST  /contracts/:id/refill    contracts.manage  writes a draft's text again from the template
 *   POST  /contracts/:id/send      contracts.manage  freezes the text
 *   POST  /contracts/:id/withdraw  contracts.manage  a sent or declined one back to a draft; its links end
 *   POST  /contracts/:id/void      contracts.manage  ends one that is not accepted; its links end
 * An accepted contract has no route that changes it, and no contract can be deleted. The link a
 * client opens is made with POST /share-links (kind CONTRACT); its public side is
 * routes/public-contract.ts.
 */
export const contractsRoutes: RouteModule = (app) => {
  app.get(
    "/contracts",
    {
      config: { clients: "scoped" },
      onRequest: requireCap("contracts.read"),
      schema: { querystring: ContractListQuery, response: { 200: ContractListResponse } },
    },
    async (request) => ({
      items: await listContracts(app.deps, request.query, await viewer(request)),
    }),
  );

  app.get(
    "/contracts/:id",
    {
      onRequest: requireCap("contracts.read"),
      schema: { params: IdParams, response: { 200: ContractDto } },
    },
    (request) => getContract(app.deps, request.params.id),
  );

  app.post(
    "/contracts",
    {
      onRequest: requireCap("contracts.manage"),
      schema: { body: CreateContractRequest, response: { 201: ContractDto } },
    },
    async (request, reply) =>
      reply.status(201).send(await createContract(app.deps, serviceUserOf(request), request.body)),
  );

  app.patch(
    "/contracts/:id",
    {
      onRequest: requireCap("contracts.manage"),
      schema: { params: IdParams, body: UpdateContractRequest, response: { 200: ContractDto } },
    },
    (request) => updateContract(app.deps, request.params.id, request.body),
  );

  app.post(
    "/contracts/:id/refill",
    {
      onRequest: requireCap("contracts.manage"),
      schema: { params: IdParams, response: { 200: ContractDto } },
    },
    (request) => refillContract(app.deps, request.params.id),
  );

  app.post(
    "/contracts/:id/send",
    {
      onRequest: requireCap("contracts.manage"),
      schema: { params: IdParams, response: { 200: ContractDto } },
    },
    (request) => sendContract(app.deps, serviceUserOf(request), request.params.id),
  );

  app.post(
    "/contracts/:id/withdraw",
    {
      onRequest: requireCap("contracts.manage"),
      schema: { params: IdParams, response: { 200: ContractDto } },
    },
    (request) => withdrawContract(app.deps, serviceUserOf(request), request.params.id),
  );

  app.post(
    "/contracts/:id/void",
    {
      onRequest: requireCap("contracts.manage"),
      schema: { params: IdParams, response: { 200: ContractDto } },
    },
    (request) => voidContract(app.deps, serviceUserOf(request), request.params.id),
  );
};
