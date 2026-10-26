import {
  AcceptContractRequest,
  DeclineContractRequest,
  PublicContractParams,
  PublicContractResponse,
} from "@enmo/shared";
import {
  acceptPublicContract,
  declinePublicContract,
  getPublicContract,
} from "../services/contracts";
import type { RouteModule } from "../types";
import { PUBLIC_ROUTE, publicLinkGuard } from "./public-links";

/*
 * A contract as the client reads and accepts it (Phase 2, unit F). No session: the token in the
 * path is the whole credential, and an unknown, expired, revoked or wrong-kind one gets the same
 * 404 (resolveShareLink), as does a contract that is still a draft or was voided.
 *   GET  /public/contract/:token          the agreement as it was sent, and what became of it
 *   POST /public/contract/:token/accept   the typed name and the version read; once, and for good
 *   POST /public/contract/:token/decline  with a reason
 */
export const publicContractRoutes: RouteModule = (app) => {
  const guard = publicLinkGuard(app);

  app.get(
    "/public/contract/:token",
    {
      config: PUBLIC_ROUTE,
      preHandler: guard,
      schema: { params: PublicContractParams, response: { 200: PublicContractResponse } },
    },
    (request) => getPublicContract(app.deps, request.params.token, request.clientIp || null),
  );

  app.post(
    "/public/contract/:token/accept",
    {
      config: PUBLIC_ROUTE,
      preHandler: guard,
      schema: {
        params: PublicContractParams,
        body: AcceptContractRequest,
        response: { 200: PublicContractResponse },
      },
    },
    (request) =>
      acceptPublicContract(app.deps, request.params.token, request.body, request.clientIp || null),
  );

  app.post(
    "/public/contract/:token/decline",
    {
      config: PUBLIC_ROUTE,
      preHandler: guard,
      schema: {
        params: PublicContractParams,
        body: DeclineContractRequest,
        response: { 200: PublicContractResponse },
      },
    },
    (request) =>
      declinePublicContract(app.deps, request.params.token, request.body, request.clientIp || null),
  );
};
