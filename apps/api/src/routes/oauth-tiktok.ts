import { OAuthCallbackQuery, OAuthStartQuery, OAuthStartResponse } from "@enmo/shared";
import type { FastifyRequest } from "fastify";
import { currentUser, resolveSessionUser, type AuthUser } from "../plugins/auth";
import { requireCap } from "../plugins/rbac";
import { toServiceUser } from "../services/actor";
import type { OAuthSessionUser } from "../services/oauth";
import { completeTikTokOAuth, startTikTokOAuth } from "../services/oauth-tiktok";
import type { RouteModule } from "../types";

/*
 * Connecting a TikTok account (DESIGN §E "OAuth", §F "TikTok"):
 *   GET /oauth/tiktok/start?clientId   socialAccounts.manage  {authorizeUrl}: the web app sends the
 *                                                             admin to TikTok's consent screen
 *   GET /oauth/tiktok/callback         public                 TikTok redirects the browser here;
 *                                                             the state (bound to the admin's
 *                                                             session) is checked, the account is
 *                                                             connected, then a redirect back to
 *                                                             the client's accounts tab
 */

function oauthUserOf(request: FastifyRequest, user: AuthUser): OAuthSessionUser {
  return { ...toServiceUser(user, request.clientIp || null), sessionId: user.sessionId };
}

export const oauthTikTokRoutes: RouteModule = (app) => {
  const { deps } = app;

  app.get(
    "/oauth/tiktok/start",
    {
      onRequest: requireCap("socialAccounts.manage"),
      schema: { querystring: OAuthStartQuery, response: { 200: OAuthStartResponse } },
    },
    (request) =>
      startTikTokOAuth(deps, oauthUserOf(request, currentUser(request)), request.query.clientId),
  );

  app.get(
    "/oauth/tiktok/callback",
    // Public: TikTok's redirect carries no guarantee of a session, so the state does the checking.
    // The query is parsed here rather than by a schema: a malformed one still ends in a redirect
    // the person can read, never a JSON 400 in their browser tab.
    { config: { public: true } },
    async (request, reply) => {
      const parsed = OAuthCallbackQuery.safeParse(request.query);
      const user = await resolveSessionUser(request);
      const { redirectTo } = await completeTikTokOAuth(
        deps,
        parsed.success ? parsed.data : {},
        user ? oauthUserOf(request, user) : null,
      );
      return reply.redirect(redirectTo);
    },
  );
};
