import {
  ApplyDesignBody,
  ApplyDesignResponse,
  BringInDesignBody,
  DesignArtifactDto,
  DesignArtifactFileQuery,
  DesignArtifactListResponse,
  DesignFileListResponse,
  DesignSessionResponse,
  IdParams,
} from "@enmo/shared";
import { sendStoredFile } from "../lib/stored-file";
import { currentUser } from "../plugins/auth";
import { requireCap } from "../plugins/rbac";
import { rateLimitGuard } from "../plugins/security";
import { openDesignSession } from "../services/design";
import {
  applyDesignArtifact,
  bringInDesignFile,
  discardDesignArtifact,
  getDesignArtifactFile,
  listDesignArtifacts,
  listDesignFiles,
} from "../services/design-artifacts";
import type { RouteModule } from "../types";
import { serviceUserOf } from "./context";

/*
 * The Design workspace (services/design.ts):
 *   POST /clients/:id/design/session   design.use   the client's project (made on first use, the
 *                                                   brand written in) and a one-time way into it
 *   GET  /clients/:id/design/files     design.use   the project's files a person may bring in
 *   GET  /clients/:id/design/artifacts design.use   what was brought in, newest first
 *   POST /clients/:id/design/artifacts design.use   brings a file in as a private draft (201; 200
 *                                                   with the copy already held of the same bytes)
 *   GET  /design/artifacts/:id/file    design.use   a draft's private bytes (?download=1 saves them)
 *   POST /design/artifacts/:id/apply   design.use   a picture or video draft becomes an asset version
 *                                                   (replacing a post's shot also needs
 *                                                   assets.regenerate, checked in the service)
 *   POST /design/artifacts/:id/discard design.use   sets a draft aside and removes its bytes
 * Whether the workspace exists on this server is in GET /capabilities (design.available).
 * Each opening is a row and a call to the design server, so one person may open it
 * DESIGN_OPENS_PER_HOUR times an hour: far more than reloading a page ever needs.
 */

export const DESIGN_OPENS_PER_HOUR = 120;
/** Each bring-in copies a file of up to 100 MB: plenty for a person, little for a runaway loop. */
export const DESIGN_BRING_INS_PER_HOUR = 60;

/** A draft served to a person is shown, never run: no scripts, nothing fetched from elsewhere. */
const DRAFT_POLICY = "sandbox; default-src 'none'; img-src 'self'; media-src 'self'";

export const designRoutes: RouteModule = (app) => {
  const { deps } = app;
  const openRateLimit = rateLimitGuard(
    app,
    [
      {
        max: DESIGN_OPENS_PER_HOUR,
        timeWindowMs: 60 * 60_000,
        keyGenerator: (request) => `design:${request.user?.id ?? ""}`,
      },
    ],
    (seconds) => `The workspace was opened too often. Try again in ${seconds}s.`,
  );

  app.post(
    "/clients/:id/design/session",
    {
      onRequest: requireCap("design.use"),
      preHandler: openRateLimit,
      schema: { params: IdParams, response: { 201: DesignSessionResponse } },
    },
    async (request, reply) => {
      const session = await openDesignSession(
        deps,
        serviceUserOf(request),
        currentUser(request).sessionId,
        request.params.id,
      );
      return reply.status(201).send(session);
    },
  );

  const bringInRateLimit = rateLimitGuard(
    app,
    [
      {
        max: DESIGN_BRING_INS_PER_HOUR,
        timeWindowMs: 60 * 60_000,
        keyGenerator: (request) => `design-bring-in:${request.user?.id ?? ""}`,
      },
    ],
    (seconds) => `Too many files were brought in. Try again in ${seconds}s.`,
  );

  app.get(
    "/clients/:id/design/files",
    {
      onRequest: requireCap("design.use"),
      schema: { params: IdParams, response: { 200: DesignFileListResponse } },
    },
    (request) => listDesignFiles(deps, request.params.id),
  );

  app.get(
    "/clients/:id/design/artifacts",
    {
      onRequest: requireCap("design.use"),
      schema: { params: IdParams, response: { 200: DesignArtifactListResponse } },
    },
    (request) => listDesignArtifacts(deps, request.params.id),
  );

  app.post(
    "/clients/:id/design/artifacts",
    {
      onRequest: requireCap("design.use"),
      preHandler: bringInRateLimit,
      schema: {
        params: IdParams,
        body: BringInDesignBody,
        response: { 200: DesignArtifactDto, 201: DesignArtifactDto },
      },
    },
    async (request, reply) => {
      const { artifact, created } = await bringInDesignFile(
        deps,
        serviceUserOf(request),
        request.params.id,
        request.body.path,
      );
      return reply.status(created ? 201 : 200).send(artifact);
    },
  );

  app.get(
    "/design/artifacts/:id/file",
    {
      onRequest: requireCap("design.use"),
      schema: { params: IdParams, querystring: DesignArtifactFileQuery },
    },
    async (request, reply) => {
      const file = await getDesignArtifactFile(deps, request.params.id);
      void reply.header("content-security-policy", DRAFT_POLICY);
      return sendStoredFile(deps.storage, request, reply, {
        key: file.key,
        fileName: file.fileName,
        fallbackName: "design",
        // Anything but a checked picture or video is saved, never opened in the browser.
        download: request.query.download || file.kind === "FILE",
      });
    },
  );

  app.post(
    "/design/artifacts/:id/apply",
    {
      onRequest: requireCap("design.use"),
      schema: {
        params: IdParams,
        body: ApplyDesignBody,
        response: { 200: ApplyDesignResponse },
      },
    },
    (request) => applyDesignArtifact(deps, serviceUserOf(request), request.params.id, request.body),
  );

  app.post(
    "/design/artifacts/:id/discard",
    {
      onRequest: requireCap("design.use"),
      schema: { params: IdParams, response: { 200: DesignArtifactDto } },
    },
    (request) => discardDesignArtifact(deps, request.params.id),
  );
};
