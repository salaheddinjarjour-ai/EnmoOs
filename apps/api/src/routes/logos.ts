import { CreateLogoSetRequest, LogoSetDto, LogoSetListResponse } from "@enmo/shared";
import { requireCap } from "../plugins/rbac";
import { createLogoSet, listLogoSets } from "../services/logos";
import type { RouteModule } from "../types";
import { serviceUserOf } from "./context";

/*
 * Logo ideas.
 *   GET  /logos   assets.read       the agency's recent logo ideas, newest first
 *   POST /logos   campaigns.create  make three more
 * Making them spends the agents' budget and render credit, so it takes the capability that starts
 * a brief.
 */
export const logoRoutes: RouteModule = (app) => {
  const { deps } = app;

  app.get(
    "/logos",
    {
      config: { clients: "none" },
      onRequest: requireCap("assets.read"),
      schema: { response: { 200: LogoSetListResponse } },
    },
    () => listLogoSets(deps),
  );

  app.post(
    "/logos",
    {
      config: { clients: "none" },
      onRequest: requireCap("campaigns.create"),
      schema: { body: CreateLogoSetRequest, response: { 201: LogoSetDto } },
    },
    async (request, reply) => {
      const created = await createLogoSet(deps, serviceUserOf(request), request.body);
      return reply.code(201).send(created);
    },
  );
};
