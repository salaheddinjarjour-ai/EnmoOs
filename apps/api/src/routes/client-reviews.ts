import {
  ClientReviewDto,
  ClientReviewListQuery,
  ClientReviewListResponse,
  HandleClientReviewRequest,
  IdParams,
} from "@enmo/shared";
import { requireCap } from "../plugins/rbac";
import { handleClientReview, listClientReviews } from "../services/client-reviews";
import type { RouteModule } from "../types";
import { serviceUserOf } from "./context";

/*
 * What clients answered through their review links, the team's side (Phase 2, unit A):
 *   GET  /client-reviews              clientReviews.handle   newest first, filtered
 *   POST /client-reviews/:id/handle   clientReviews.handle   sends a change request on, or sets it aside
 * The client's side is routes/public-review.ts.
 */
export const clientReviewsRoutes: RouteModule = (app) => {
  app.get(
    "/client-reviews",
    {
      onRequest: requireCap("clientReviews.handle"),
      schema: { querystring: ClientReviewListQuery, response: { 200: ClientReviewListResponse } },
    },
    async (request) => ({ items: await listClientReviews(app.deps, request.query) }),
  );

  app.post(
    "/client-reviews/:id/handle",
    {
      onRequest: requireCap("clientReviews.handle"),
      schema: {
        params: IdParams,
        body: HandleClientReviewRequest,
        response: { 200: ClientReviewDto },
      },
    },
    (request) =>
      handleClientReview(app.deps, serviceUserOf(request), request.params.id, request.body),
  );
};
