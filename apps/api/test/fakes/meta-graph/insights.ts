import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  authenticate,
  checkVersion,
  invalidParameter,
  routeParams,
  unknownObject,
  type FakeGraphState,
} from "./world";

/*
 * GET /{v}/{id}/insights?metric=a,b,…: Instagram media insights and Facebook post and video
 * insights (DESIGN §F "Metrics"), in Graph's shape: one entry per requested metric with a
 * lifetime value, taken from `state.insights` (0 where a test scripted nothing) for any media,
 * post or video the fake holds.
 *
 * Phase 6 Step A skeleton for the metrics contract tests: Phase 6 unit U1 completes it (which
 * metrics each media type accepts, story metrics, the Facebook fields reads).
 */

function knows(state: FakeGraphState, id: string): boolean {
  return (
    state.media.has(id) || state.posts.has(id) || state.videos.has(id) || state.insights.has(id)
  );
}

function insights(state: FakeGraphState, request: FastifyRequest, reply: FastifyReply) {
  if (!authenticate(state, request, reply)) return reply;
  const { id } = routeParams(request);
  if (!knows(state, id)) return unknownObject(reply, id);
  const { metric } = request.query as { metric?: string };
  const names = (metric ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
  if (names.length === 0) {
    return invalidParameter(reply, "The value must be a valid insights metric");
  }
  const scripted = state.insights.get(id) ?? {};
  return {
    data: names.map((name) => ({
      name,
      period: "lifetime",
      values: [{ value: scripted[name] ?? 0 }],
      id: `${id}/insights/${name}/lifetime`,
    })),
  };
}

export function registerInsights(app: FastifyInstance, state: FakeGraphState): void {
  app.get("/:version/:id/insights", (request, reply) =>
    checkVersion(request, reply) ? insights(state, request, reply) : reply,
  );
}
