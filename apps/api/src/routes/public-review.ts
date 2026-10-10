import {
  PublicReviewParams,
  PublicReviewPostParams,
  PublicReviewResponse,
  SubmitClientReviewRequest,
  SubmitClientReviewResponse,
} from "@enmo/shared";
import { getPublicReview, submitPublicReview } from "../services/client-reviews";
import type { RouteModule } from "../types";
import { PUBLIC_ROUTE, publicLinkGuard } from "./public-links";

/*
 * What a client sees and does through a review link (Phase 2, unit A). No session: the token in
 * the path is the whole credential, and an unknown, expired, revoked or wrong-kind one gets the
 * same 404 (resolveShareLink).
 *   GET  /public/review/:token                 the campaign's posts that are ready, with the client's answers
 *   POST /public/review/:token/posts/:postId   the client's answer about one post
 */
export const publicReviewRoutes: RouteModule = (app) => {
  const guard = publicLinkGuard(app);

  app.get(
    "/public/review/:token",
    {
      config: PUBLIC_ROUTE,
      preHandler: guard,
      schema: { params: PublicReviewParams, response: { 200: PublicReviewResponse } },
    },
    (request) => getPublicReview(app.deps, request.params.token),
  );

  app.post(
    "/public/review/:token/posts/:postId",
    {
      config: PUBLIC_ROUTE,
      preHandler: guard,
      schema: {
        params: PublicReviewPostParams,
        body: SubmitClientReviewRequest,
        response: { 200: SubmitClientReviewResponse },
      },
    },
    (request) =>
      submitPublicReview(
        app.deps,
        request.params.token,
        request.params.postId,
        request.body,
        request.clientIp || null,
      ),
  );
};
