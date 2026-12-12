import {
  ChangePasswordRequest,
  DeleteAccountRequest,
  ForgotPasswordRequest,
  LoginRequest,
  PasswordResetPreviewRequest,
  PasswordResetPreviewResponse,
  ResetPasswordRequest,
  SessionResponse,
  SetLanguageRequest,
} from "@enmo/shared";
import { markWelcomed } from "../services/client-setup";
import type { FastifyRequest } from "fastify";
import { MINUTE_MS } from "../lib/clock";
import {
  authenticate,
  clearSessionCookie,
  currentUser,
  requestMeta,
  sessionToken,
  setSessionCookie,
} from "../plugins/auth";
import { rateLimitGuard } from "../plugins/security";
import { changePassword, currentSession, login, logout, setLanguage } from "../services/auth";
import {
  previewPasswordReset,
  requestPasswordReset,
  resetPassword,
} from "../services/password-resets";
import { deleteOwnAccount } from "../services/users";
import type { RouteModule } from "../types";

/*
 * POST /auth/login · POST /auth/logout · GET /auth/me · POST /auth/password (DESIGN §E), POST
 * /auth/delete-account for a person deleting their own account, and the public half of a forgotten
 * password (services/password-resets.ts): POST /auth/password/forgot asks the admins for a link,
 * /auth/password/reset/preview and /auth/password/reset use one. The link's secret travels in the
 * body, never in the URL, so no log ever holds it.
 */

/** Login throttles: per client IP and per target account, each over one minute. */
const LOGIN_RATE_LIMITS = {
  perIp: { max: 10, timeWindowMs: MINUTE_MS },
  perEmail: { max: 5, timeWindowMs: MINUTE_MS },
} as const;

/**
 * Guessing the current password from a hijacked session is throttled per user, on both routes that
 * ask for it (change password, delete account) together.
 */
const PASSWORD_CHANGE_RATE_LIMIT = { max: 5, timeWindowMs: MINUTE_MS } as const;

/** Asking for a link: a few times an hour per place and per account is plenty. */
const FORGOT_RATE_LIMITS = {
  perIp: { max: 10, timeWindowMs: 15 * MINUTE_MS },
  perEmail: { max: 3, timeWindowMs: 15 * MINUTE_MS },
} as const;

/** Opening and using links, per client IP. Guessing 256 random bits is hopeless at any rate. */
const RESET_RATE_LIMIT = { max: 20, timeWindowMs: MINUTE_MS } as const;

// Both run as preHandlers, i.e. after validation: the body is a LoginRequest (email normalised)
// and the onRequest `authenticate` guard has set request.user.
const loginEmail = (request: FastifyRequest) =>
  `email:${(request.body as { email?: string } | undefined)?.email ?? ""}`;
const sessionUserId = (request: FastifyRequest) => `user:${request.user?.id ?? ""}`;

export const authRoutes: RouteModule = (app) => {
  const loginRateLimit = rateLimitGuard(
    app,
    [LOGIN_RATE_LIMITS.perIp, { ...LOGIN_RATE_LIMITS.perEmail, keyGenerator: loginEmail }],
    (seconds) => `Too many sign-in attempts. Try again in ${seconds}s.`,
  );
  const passwordRateLimit = rateLimitGuard(
    app,
    [{ ...PASSWORD_CHANGE_RATE_LIMIT, keyGenerator: sessionUserId }],
    (seconds) => `Too many attempts. Try again in ${seconds}s.`,
  );

  const forgotRateLimit = rateLimitGuard(
    app,
    [FORGOT_RATE_LIMITS.perIp, { ...FORGOT_RATE_LIMITS.perEmail, keyGenerator: loginEmail }],
    () => "Too many requests. Try again in a little while, or ask an admin directly.",
  );
  const resetRateLimit = rateLimitGuard(
    app,
    [RESET_RATE_LIMIT],
    (seconds) => `Too many attempts. Try again in ${seconds}s.`,
  );

  app.post(
    "/auth/login",
    {
      config: { public: true },
      preHandler: loginRateLimit,
      schema: { body: LoginRequest, response: { 200: SessionResponse } },
    },
    async (request, reply) => {
      const result = await login(
        app.deps,
        request.body,
        requestMeta(request),
        sessionToken(request),
      );
      setSessionCookie(reply, result.token);
      return result.session;
    },
  );

  // Public and idempotent, so a client whose session already expired can still clear its cookie.
  app.post("/auth/logout", { config: { public: true } }, async (request, reply) => {
    const token = sessionToken(request);
    if (token) await logout(app.deps.prisma, token, requestMeta(request));
    clearSessionCookie(reply);
    return reply.status(204).send();
  });

  app.get(
    "/auth/me",
    {
      config: { clients: "none" },
      onRequest: authenticate,
      schema: { response: { 200: SessionResponse } },
    },
    (request) => currentSession(app.deps.prisma, currentUser(request).id),
  );

  // The person has been through the first sign-in prompt; it is not shown again.
  app.post(
    "/auth/welcomed",
    {
      config: { clients: "none" },
      onRequest: authenticate,
      schema: { response: { 200: SessionResponse } },
    },
    (request) => markWelcomed(app.deps.prisma, currentUser(request).id, app.deps.clock.now()),
  );

  app.put(
    "/auth/language",
    {
      config: { clients: "none" },
      onRequest: authenticate,
      schema: { body: SetLanguageRequest, response: { 200: SessionResponse } },
    },
    (request) => setLanguage(app.deps.prisma, currentUser(request).id, request.body.language),
  );

  app.post(
    "/auth/password",
    {
      config: { clients: "none" },
      onRequest: authenticate,
      preHandler: passwordRateLimit,
      schema: { body: ChangePasswordRequest },
    },
    async (request, reply) => {
      await changePassword(
        app.deps.prisma,
        currentUser(request),
        request.body,
        requestMeta(request),
        app.deps.clock.now(),
      );
      return reply.status(204).send();
    },
  );

  // The account is gone, and with it every session; this browser's cookie goes as on sign-out.
  app.post(
    "/auth/delete-account",
    {
      config: { clients: "none" },
      onRequest: authenticate,
      preHandler: passwordRateLimit,
      schema: { body: DeleteAccountRequest },
    },
    async (request, reply) => {
      await deleteOwnAccount(app.deps.prisma, currentUser(request).id, request.body, {
        now: app.deps.clock.now(),
      });
      clearSessionCookie(reply);
      return reply.status(204).send();
    },
  );

  app.post(
    "/auth/password/forgot",
    {
      config: { public: true },
      preHandler: forgotRateLimit,
      schema: { body: ForgotPasswordRequest },
    },
    async (request, reply) => {
      await requestPasswordReset(app.deps, request.body, requestMeta(request));
      return reply.status(204).send();
    },
  );

  app.post(
    "/auth/password/reset/preview",
    {
      config: { public: true },
      preHandler: resetRateLimit,
      schema: {
        body: PasswordResetPreviewRequest,
        response: { 200: PasswordResetPreviewResponse },
      },
    },
    (request) => previewPasswordReset(app.deps, request.body.token),
  );

  app.post(
    "/auth/password/reset",
    {
      config: { public: true },
      preHandler: resetRateLimit,
      schema: { body: ResetPasswordRequest },
    },
    async (request, reply) => {
      await resetPassword(app.deps, request.body, requestMeta(request));
      return reply.status(204).send();
    },
  );
};
